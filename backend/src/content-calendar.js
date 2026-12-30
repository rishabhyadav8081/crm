import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import { itemClients } from '../../shared/content-calendar.js'
import { isDriveLink } from '../../shared/drive-links.js'
import { must } from './access.js'
import { createCalendarDatabase } from './content-calendar-database.js'
import { CalendarItem, MonthlyTarget } from './content-calendar-model.js'
import { mountContentCalendarRoutes } from './content-calendar-routes.js'
import { Task, User, records } from './db.js'
import { changePost, connectionsFor, followCalendar, postsFor, schedulePosts } from './social-posts.js'
import { beginDriveUpload, continueDriveUpload, driveChunk, driveFile, driveUploadName, openDriveFile, openDriveThumbnail } from './drive-uploads.js'

const version = z.number().int().nonnegative()
const claimInput = z.object({ version, claimed: z.boolean() }).strict()
const scheduleInput = z.object({ version, data: z.unknown() }).strict()
const viewable = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/x-m4v', 'video/quicktime', 'video/webm',
  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'application/pdf']
const position = z.coerce.number().int().min(0).max(49)
const versioned = z.object({ version }).strict()
const linkInput = z.object({ name: z.string().trim().min(1).max(200),
  url: z.string().trim().max(1000).refine(isDriveLink, 'Enter a Google Drive file or folder link.') }).strict()

// Leave out who did the work and where it came from.
const forClient = ({ id, title, date, kind, ready, isSet, description, attachments, destinations }) => ({ id, title, date, kind, ready, isSet, description, attachments,
  destinations: destinations.map(({ clientId, platform, status, postedAt }) => ({ clientId, platform, status, postedAt })) })

export function mountContentCalendar(app) {
  const { store: calendar, targets, readMonth, readBox, readSource, readGallery } = createCalendarDatabase({
    Item: CalendarItem, Task, Target: MonthlyTarget, User, Project: records.projects, Client: records.clients
  })
  // Scheduled posts follow every change that is made in the calendar.
  const following = name => async (user, itemId, ...rest) => { const result = await calendar[name](user, itemId, ...rest); await followCalendar(itemId); return result }
  const store = { ...calendar, ...Object.fromEntries(['schedule', 'edit', 'ready', 'post', 'remove', 'detach'].map(name => [name, following(name)])) }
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
    const [posts, connections] = await Promise.all([postsFor(items.map(item => item.id)), connectionsFor([...new Set(all.flatMap(itemClients))])])
    return { items: items.map(item => ({ ...item, posts: posts[item.id] || [] })), box, clients, projects, clientOptions, connections }
  }
  mountContentCalendarRoutes(app, { store, targets, readMonth: monthWithNames })

  app.post('/api/content-calendar/box', async (req, res) => {
    res.status(201).json(await store.createInBox(req.user, req.body))
  })

  app.get('/api/client-portal/media', async (req, res) => {
    const page = z.coerce.number().int().min(0).max(1000).default(0).parse(req.query.page)
    const { items, more } = await readGallery(req.user, page, 24)
    res.json({ items: items.map(forClient), more })
  })

  // Everything that was sent from one task, with the client list needed to send more.
  app.get('/api/content-calendar/source/task/:id', async (req, res) => {
    const taskId = z.string().regex(/^[a-f\d]{24}$/).parse(req.params.id)
    const [items, clients] = await Promise.all([readSource(req.user, 'task', taskId),
      ['admin', 'manager', 'staff'].includes(req.user.role) ? records.clients.find().select('title').sort({ title: 1 }).lean() : []])
    res.json({ items, clients })
  })

  const path = '/api/content-calendar/:id'
  app.put(path + '/schedule', async (req, res) => {
    const { version, data } = scheduleInput.parse(req.body)
    res.json(await store.schedule(req.user, req.params.id, version, data))
  })
  app.put(path + '/publish', async (req, res) => { res.json(await schedulePosts(req.user, req.params.id, req.body, calendar)) })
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
  app.put(path + '/box-ready', async (req, res) => {
    const { finished, ...receipt } = await store.finishBoxUpload(req.user, req.params.id)
    if (finished?.source?.type === 'task') {
      const count = finished.attachments.length
      await Task.updateOne({ _id: finished.source.id }, { $push: { activity: { kind: 'Files', actor: req.user.id, actorName: req.user.name, at: new Date(),
        text: finished.title + (count > 1 ? ' (set of ' + count + ')' : '') + ' was sent to the content box.' } } })
    }
    res.json(receipt)
  })
  // Pasted links open with the viewer's own Drive access. They are never fetched with the team's credentials.
  app.post(path + '/links', async (req, res) => {
    res.status(201).json(await attach(req, linkInput.parse(req.body)))
  })
  // Streams from Drive after checking access. Ranges let videos start quickly and seek.
  async function sendFile(req, res, file, prepare) {
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const range = /^bytes=\d*-\d*$/.test(req.get('range') || '') ? req.get('range') : undefined
    const source = await openDriveFile(file.fileId, range, abort.signal)
    prepare(source)
    res.status(source.status === 206 ? 206 : 200)
    for (const header of ['content-length', 'content-range', 'accept-ranges']) {
      if (source.headers.get(header)) res.set(header, source.headers.get(header))
    }
    try { await pipeline(Readable.fromWeb(source.body), res) }
    catch (error) { if (!abort.signal.aborted) console.error('Calendar file interrupted', error.code || error.name) }
  }
  app.get(path + '/files/:index', async (req, res) => {
    const file = await store.file(req.user, req.params.id, position.parse(req.params.index))
    if (!file.fileId) return res.redirect(file.url)
    await sendFile(req, res, file, () => res.attachment(file.name).type('application/octet-stream'))
  })
  app.get(path + '/files/:index/view', async (req, res) => {
    const file = await store.file(req.user, req.params.id, position.parse(req.params.index))
    must(file.fileId, 404, 'Open this link in Google Drive.')
    await sendFile(req, res, file, source => {
      const type = source.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      // Never show types that can run code on the CRM's address, such as HTML or SVG.
      if (!viewable.includes(type)) { source.body.cancel().catch(() => {}); must(false, 415, 'This file cannot be previewed. Download it to open it.') }
      res.type(type).set({ 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=3600' })
    })
  })
  app.get(path + '/files/:index/thumbnail', async (req, res) => {
    const file = await store.file(req.user, req.params.id, position.parse(req.params.index))
    const image = file.fileId && await openDriveThumbnail(file.fileId, req.query.size === 'large' ? 1000 : 320)
    if (!image) return res.sendStatus(404)
    res.set('Cache-Control', 'private, max-age=3600').type(image.type).send(image.bytes)
  })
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
