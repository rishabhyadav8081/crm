import { z } from 'zod'
import { itemClients } from '../../shared/content-calendar.js'
import { isDriveLink } from '../../shared/drive-links.js'
import { management, must } from './access.js'
import { createCalendarDatabase } from './content-calendar-database.js'
import { CalendarItem, MonthlyTarget } from './content-calendar-model.js'
import { mountContentCalendarRoutes } from './content-calendar-routes.js'
import { Task, User, records } from './db.js'
import { changePost, connectionsFor, followCalendar, postsFor, schedulePosts, videoUses } from './social-posts.js'
import { beginDriveUpload, continueDriveUpload, driveChunk, driveFile, driveUploadName } from './drive-uploads.js'
import { downloadFile, showThumbnail, viewFile } from './drive-files.js'
import { reviewContent } from './content-review.js'
import { countTaskFiles, taskFilesSent } from './tasks.js'
import { assignsWork, isOpen, newReview, suitsTask } from '../../shared/work.js'

const version = z.number().int().nonnegative()
const claimInput = z.object({ version, claimed: z.boolean() }).strict()
const scheduleInput = z.object({ version, data: z.unknown() }).strict()
const position = z.coerce.number().int().min(0).max(49)
const versioned = z.object({ version }).strict()
const linkInput = z.object({ name: z.string().trim().min(1).max(200),
  url: z.string().trim().max(1000).refine(isDriveLink, 'Enter a Google Drive file or folder link.') }).strict()

// Leave out who did the work and where it came from.
const forClient = ({ id, title, date, kind, ready, isSet, description, attachments, destinations }) => ({ id, title, date, kind, ready, isSet, description, attachments,
  destinations: destinations.map(({ clientId, platform, status, postedAt }) => ({ clientId, platform, status, postedAt })) })

export function mountContentCalendar(app) {
  const { store: calendar, targets, readMonth, readBox, readSource, readGallery, readDropped, readSaved } = createCalendarDatabase({
    Item: CalendarItem, Task, Target: MonthlyTarget, User, Project: records.projects, Client: records.clients
  })
  // Scheduled posts follow every change that is made in the calendar.
  const following = name => async (user, itemId, ...rest) => { const result = await calendar[name](user, itemId, ...rest); await followCalendar(itemId); return result }
  const followed = { ...calendar, ...Object.fromEntries(['schedule', 'edit', 'ready', 'post', 'remove', 'detach'].map(name => [name, following(name)])) }
  // Files that are sent again go back to review, and so does their task.
  const sent = async (user, item) => {
    if (item?.source?.type !== 'task') return
    const count = item.attachments.length
    await taskFilesSent(item.source.id, user, item.title + (count > 1 ? ' (set of ' + count + ')' : '') + ' was sent for approval.')
  }
  const store = { ...followed, ready: async (user, itemId, version, value) => {
    const before = await CalendarItem.findById(itemId).lean()
    const result = await followed.ready(user, itemId, version, value)
    if (value === true && !before.ready) await sent(user, before)
    else if (before.source?.type === 'task') await countTaskFiles(before.source.id)
    return result
  }, remove: async (user, itemId, version) => {
    const before = await CalendarItem.findById(z.string().regex(/^[a-f\d]{24}$/).parse(itemId)).select('source').lean()
    await followed.remove(user, itemId, version)
    if (before?.source?.type === 'task') await countTaskFiles(before.source.id)
  } }
  // Names are included because an assigned social manager may not have the project in their workspace.
  async function monthWithNames(user, month) {
    const [items, box] = await Promise.all([readMonth(user, month), readBox(user)])
    const all = [...items, ...box]
    const titles = async (model, ids) => Object.fromEntries((await model.find({ _id: { $in: [...new Set(ids)] } })
      .select('title').lean()).map(({ _id, title }) => [String(_id), title]))
    const [clients, projects, clientOptions] = await Promise.all([
      titles(records.clients, all.flatMap(itemClients)),
      titles(records.projects, all.flatMap(item => item.projectId || [])),
      ['admin', 'manager', 'staff'].includes(user.role) ? records.clients.find().select('title').sort({ title: 1 }).lean() : []
    ])
    if (user.role === 'client') {
      return { items: items.map(forClient), clients }
    }
    const [posts, connections, uses] = await Promise.all([postsFor(items.map(item => item.id)), connectionsFor([...new Set(all.flatMap(itemClients))]), videoUses(box.map(item => item.id))])
    return { items: items.map(item => ({ ...item, posts: posts[item.id] || [] })), box: box.map(item => ({ ...item, usedIn: uses[item.id] || [] })), clients, projects, clientOptions, connections }
  }
  mountContentCalendarRoutes(app, { store, targets, readMonth: monthWithNames })

  app.post('/api/content-calendar/box', async (req, res) => {
    res.status(201).json(await store.createInBox(req.user, req.body))
  })

  // The drop box: what each person made, with its approval.
  app.get('/api/drop-box', async (req, res) => {
    const query = z.object({ person: z.string().regex(/^[a-f\d]{24}$/).optional(), state: z.enum(['waiting', 'saved', 'rejected', 'approved', 'all']).default('all') }).parse(req.query)
    const items = await readDropped(req.user, query)
    const [names, people] = await Promise.all([records.clients.find().select('title').sort({ title: 1 }).lean(),
      User.find(assignsWork(req.user) ? { role: { $in: ['staff', 'manager', 'admin'] }, deletedAt: null } : { _id: req.user.id }).select('name').sort({ name: 1 }).lean()])
    res.json({ items, clients: names, people })
  })

  app.get('/api/client-portal/media', async (req, res) => {
    const page = z.coerce.number().int().min(0).max(1000).default(0).parse(req.query.page)
    const { items, more } = await readGallery(req.user, page, 24)
    res.json({ items: items.map(forClient), more })
  })

  // Everything that was sent from one task, with the client list needed to send more.
  app.get('/api/content-calendar/source/task/:id', async (req, res) => {
    const taskId = z.string().regex(/^[a-f\d]{24}$/).parse(req.params.id)
    const [task, items, clients] = await Promise.all([Task.findById(taskId).select('client kind status assignees').lean(), readSource(req.user, 'task', taskId),
      ['admin', 'manager', 'staff'].includes(req.user.role) ? records.clients.find().select('title').sort({ title: 1 }).lean() : []])
    const mine = task?.client && isOpen(task) && (management(req.user) || task.assignees.includes(req.user.id))
    res.json({ items, clients, saved: mine ? (await readSaved(req.user, task.client)).filter(item => suitsTask(item, task)) : [] })
  })
  // How much extra work each person has waiting, for the hints in their line.
  app.get('/api/saved-work', async (req, res) => {
    const items = (await readSaved(req.user)).filter(item => item.createdBy === req.user.id)
    res.json(items.map(item => ({ client: item.clientId, kind: item.kind, files: item.attachments.length })))
  })
  // Uses extra work for a task. It counts there and goes for approval like any other upload.
  app.put('/api/content-calendar/source/task/:id/saved', async (req, res) => {
    const taskId = z.string().regex(/^[a-f\d]{24}$/).parse(req.params.id)
    const { items } = z.object({ items: z.array(z.string().regex(/^[a-f\d]{24}$/)).min(1, 'Select at least one file.').max(200) }).strict().parse(req.body)
    const task = await Task.findById(taskId).lean()
    must(task?.client && (management(req.user) || task.assignees.includes(req.user.id)), 403, 'This task is not with you.')
    must(isOpen(task), 409, 'This task is already handed in.')
    let used = 0
    for (const itemId of new Set(items)) {
      const result = await CalendarItem.updateOne({ _id: itemId, saved: true, ready: false, clientId: task.client, ...(management(req.user) ? {} : { createdBy: req.user.id }) },
        { $set: { ready: true, review: newReview(), source: { type: 'task', id: taskId, title: task.title } }, $unset: { saved: 1 }, $inc: { __v: 1 } })
      used += result.modifiedCount
    }
    must(used, 409, 'This work was already used. Refresh the page.')
    await taskFilesSent(taskId, req.user, used + (used === 1 ? ' saved post was' : ' saved posts were') + ' sent for approval.')
    res.json({ used })
  })

  const path = '/api/content-calendar/:id'
  app.put(path + '/schedule', async (req, res) => {
    const { version, data } = scheduleInput.parse(req.body)
    res.json(await store.schedule(req.user, req.params.id, version, data))
  })
  app.put(path + '/publish', async (req, res) => { res.json(await schedulePosts(req.user, req.params.id, req.body, calendar)) })
  app.put(path + '/review', async (req, res) => {
    const result = await reviewContent(req.user, req.params.id, req.body)
    await followCalendar(req.params.id)
    res.json(result)
  })
  app.post(path + '/posts/:post/:action', async (req, res) => {
    const action = z.enum(['retry', 'posted']).parse(req.params.action)
    res.json(await changePost(req.user, req.params.id, req.params.post, action))
  })
  const attach = (req, saved) => store.attach(req.user, req.params.id,
    { ...saved, uploadedBy: req.user.id, uploadedAt: new Date() })

  app.post(path + '/drive-uploads', async (req, res) => {
    const file = driveFile.parse(req.body)
    const item = await store.checkUpload(req.user, req.params.id)
    const started = await beginDriveUpload({ file, target: 'calendar:' + req.params.id, owner: req.user.id,
      nameFor: key => driveUploadName({ title: item.title, status: item.date || 'Content box' }, file.name, key) })
    if (!started.saved) return res.status(201).json(started)
    await attach(req, started.saved)
    res.status(201).json({ attached: true })
  })
  app.put(path + '/drive-uploads/:key', driveChunk, async (req, res) => {
    res.json(await continueDriveUpload(req, { target: 'calendar:' + req.params.id,
      authorize: async (_file, session) => { if (!session.result) await store.checkUpload(req.user, req.params.id) },
      finish: async saved => { await attach(req, saved); return { attached: true } } }))
  })
  app.put(path + '/claim', async (req, res) => {
    const { version, claimed } = claimInput.parse(req.body)
    res.json(await store.claim(req.user, req.params.id, version, claimed))
  })
  // Keeps finished extra work for a later task, without asking for approval.
  app.put(path + '/box-save', async (req, res) => {
    const item = await store.checkUpload(req.user, req.params.id)
    must(!item.date && !item.source && !item.projectId && item.attachments.length, 409, 'This cannot be saved for later.')
    await CalendarItem.updateOne({ _id: item._id, ready: false }, { $set: { saved: true }, $inc: { __v: 1 } })
    res.json({ saved: true })
  })
  app.put(path + '/box-ready', async (req, res) => {
    const { finished, ...receipt } = await store.finishBoxUpload(req.user, req.params.id)
    await sent(req.user, finished)
    res.json(receipt)
  })
  // Pasted links open with the viewer's own Drive access. They are never fetched with the team's credentials.
  app.post(path + '/links', async (req, res) => {
    res.status(201).json(await attach(req, linkInput.parse(req.body)))
  })
  const fileOf = req => store.file(req.user, req.params.id, position.parse(req.params.index))
  app.get(path + '/files/:index', async (req, res) => { await downloadFile(req, res, await fileOf(req)) })
  app.get(path + '/files/:index/view', async (req, res) => { await viewFile(req, res, await fileOf(req)) })
  app.get(path + '/files/:index/thumbnail', async (req, res) => { await showThumbnail(req, res, await fileOf(req)) })
  app.delete(path + '/files/:index', async (req, res) => {
    const { version } = versioned.parse(req.body)
    res.json(await store.detach(req.user, req.params.id, version, position.parse(req.params.index)))
  })
  app.delete(path, async (req, res) => {
    const { version } = versioned.parse(req.body)
    await store.remove(req.user, req.params.id, version)
    res.json({ deleted: true })
  })
}
