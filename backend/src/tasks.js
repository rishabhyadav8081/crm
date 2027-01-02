import { z } from 'zod'
import { assignsWork, filesNeeded, isCombined, isRunning, needsFiles, onlyCamera, runningTime, taskKinds, taskStatuses } from '../../shared/work.js'
import { Task, User, records } from './db.js'
import { administrator, management, must } from './access.js'
import { CalendarItem } from './content-calendar-model.js'
import { MediaFolder } from './work-models.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const optionalId = id.or(z.literal('')).default('')
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time.')
export const taskDetails = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000),
  deadline: z.iso.date(), time: clock.default('18:00'),
  client: optionalId, project: optionalId,
  kind: z.enum(Object.keys(taskKinds)).default('other'), priority: z.boolean().default(false),
  // How many creatives or videos this one task stands for.
  quantity: z.number().int().min(1).max(100).optional(),
  // Work without a person waits in the Unassigned box.
  assignees: z.array(id).max(50).transform(values => [...new Set(values)])
})
const revision = z.number().int().nonnegative()
const taskChange = z.discriminatedUnion('action', [
  z.object({ action: z.literal('edit'), revision, details: taskDetails }),
  z.object({ action: z.literal('status'), revision, status: z.enum(taskStatuses) }),
  z.object({ action: z.literal('priority'), revision, priority: z.boolean() }),
  z.object({ action: z.literal('timer'), revision, running: z.boolean() }),
  // From one person's line to another's, to another day, or to a new place in the line. An empty `to` is the Unassigned box.
  z.object({ action: z.literal('move'), revision, from: optionalId, to: optionalId, deadline: z.iso.date().optional(), rank: z.number().finite().nullable().optional() }),
  z.object({ action: z.literal('message'), kind: z.enum(['Comment', 'Flag']), text: z.string().trim().min(1).max(2000) })
])
const scope = user => assignsWork(user) ? {} : { assignees: user.id }
export const activity = (user, kind, text) => ({
  kind, text, actor: user.id, actorName: user.name, at: new Date()
})

export async function validateAssignees(ids) {
  const people = await User.find({ _id: { $in: ids }, active: true, deletedAt: null, role: { $ne: 'client' } }).select('role access duties specialty name').lean()
  must(people.length === ids.length, 422, 'Select active employees for this task.')
  const camera = people.find(onlyCamera)
  must(!camera, 422, camera?.name + ' only sees shoots. Plan a shoot for camera work instead.')
}
async function validateLinks({ client, project }) {
  must(!client || await records.clients.exists({ _id: client }), 422, 'Select a valid client.')
  must(!project || await records.projects.exists({ _id: project }), 422, 'Select a valid project.')
}

// ---- Time and status. These return the fields to change.
export const stopTimers = (task, only) => (task.timers || []).map(timer => timer.startedAt && (!only || timer.user === only)
  ? { user: timer.user, ms: (timer.ms || 0) + runningTime(timer), startedAt: null } : { user: timer.user, ms: timer.ms || 0, startedAt: timer.startedAt })
function startTimer(task, user) {
  const timers = stopTimers(task, user).filter(timer => timer.user !== user)
  return [...timers, { user, ms: (task.timers || []).find(timer => timer.user === user)?.ms || 0, startedAt: new Date() }]
}
export function statusFields(task, status) {
  const now = new Date()
  const fields = { status, ...(status === 'In progress' ? {} : { timers: stopTimers(task) }) }
  if (status === 'Complete') return { ...fields, completedAt: now, submittedAt: task.submittedAt || now, rework: false }
  if (status === 'In review') return { ...fields, submittedAt: task.submittedAt || now, rework: false }
  // Work that is opened again counts from its next hand-in, unless it was sent back for changes.
  return task.status === 'Complete' ? { ...fields, completedAt: null, submittedAt: null } : fields
}
// People work on one thing at a time, so starting a task pauses their others.
async function pauseOthers(user, except) {
  for (const task of await Task.find({ _id: { $ne: except }, timers: { $elemMatch: { user, startedAt: { $ne: null } } } }).select('timers revision').lean()) {
    await Task.updateOne({ _id: task._id, revision: task.revision }, { $set: { timers: stopTimers(task, user) }, $inc: { revision: 1 } })
  }
}

// ---- Called when content is sent, approved or sent back.
async function changeStatus(taskId, status, entries, extra = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const task = await Task.findById(taskId).lean()
    if (!task) return
    const saved = await Task.updateOne({ _id: taskId, revision: task.revision }, { $set: { ...statusFields(task, status), ...extra }, $push: { activity: { $each: entries } }, $inc: { revision: 1 } })
    if (saved.modifiedCount) return
  }
}
// Files that were sent from a combined task. Only files that are ready count, so sent-back work has to be sent again.
export async function countTaskFiles(taskId) {
  const task = await Task.findById(taskId).lean()
  if (!task || !isCombined(task)) return task
  const items = await CalendarItem.find({ 'source.type': 'task', 'source.id': String(taskId), ready: true }).select('attachments review').lean()
  const count = list => list.reduce((total, item) => total + item.attachments.length, 0)
  const sent = count(items), approved = count(items.filter(item => !item.review || item.review.state === 'approved'))
  const short = task.status === 'In review' && sent < filesNeeded(task)
  await Task.updateOne({ _id: taskId }, { $set: { sent, approved, ...(short ? { status: 'In progress', submittedAt: null } : {}) } })
  return { ...task, sent, approved, ...(short ? { status: 'In progress' } : {}) }
}
const note = (taskId, entry) => Task.updateOne({ _id: taskId }, { $push: { activity: entry }, $inc: { revision: 1 } })
// A combined task goes to review once all of its files are there. Until then it stays in the person's line.
export async function taskFilesSent(taskId, user, text) {
  const task = await countTaskFiles(taskId)
  if (!task) return
  if (!isCombined(task) || task.sent >= filesNeeded(task)) return changeStatus(taskId, 'In review', [activity(user, 'Files', text)])
  const again = await CalendarItem.exists({ 'source.type': 'task', 'source.id': String(taskId), 'review.state': 'rejected' })
  await Task.updateOne({ _id: taskId }, { $set: { rework: Boolean(again), ...(task.status === 'Assigned' ? { status: 'In progress' } : {}) } })
  await note(taskId, activity(user, 'Files', text))
}
export async function taskApproved(taskId, user) {
  const task = await countTaskFiles(taskId)
  if (!task || task.status === 'Complete' || (isCombined(task) && task.approved < filesNeeded(task))) return
  await changeStatus(taskId, 'Complete', [activity(user, 'Status', 'Complete')])
}
export async function taskSentBack(taskId, user, title, comment) {
  await changeStatus(taskId, 'Assigned', [activity(user, 'Changes needed', title + ': ' + comment)], { rework: true })
  await Task.updateOne({ _id: taskId }, { $inc: { sentBack: 1 } })
  await countTaskFiles(taskId)
}

export function mountTasks(app) {
  const requireAssigner = user => must(assignsWork(user), 403, 'Only a manager, admin or social media manager can assign work.')
  app.get('/api/tasks', async (req, res) => {
    const project = id.optional().parse(req.query.project)
    res.json(await Task.find({ ...scope(req.user), ...(project ? { project } : {}) }).sort({ createdAt: -1, _id: -1 }).lean())
  })
  app.post('/api/tasks', async (req, res) => {
    requireAssigner(req.user)
    const { media, ...details } = taskDetails.extend({ media: z.array(id).max(20).default([]) }).parse(req.body)
    await Promise.all([validateAssignees(details.assignees), validateLinks(details)])
    must(!media.length || await MediaFolder.countDocuments({ _id: { $in: media } }) === new Set(media).size, 422, 'This camera folder is no longer available.')
    res.status(201).json(await Task.create({
      ...details, ...(media.length ? { media } : {}), owner: req.user.id, status: taskStatuses[0],
      activity: [activity(req.user, 'Assigned', 'Task created')]
    }))
  })
  // The same work for someone else, with the same camera files.
  app.post('/api/tasks/:id/duplicate', async (req, res) => {
    requireAssigner(req.user)
    const changes = taskDetails.pick({ title: true, assignees: true, deadline: true, time: true }).parse(req.body)
    await validateAssignees(changes.assignees)
    const source = await Task.findById(id.parse(req.params.id)).lean()
    must(source, 404, 'Task not found.')
    const { description, client, project, kind, priority, media, quantity, setOf } = source
    res.status(201).json(await Task.create({ description, client, project, kind, priority, quantity, setOf, ...(media?.length ? { media } : {}), ...changes, owner: req.user.id, status: taskStatuses[0],
      activity: [activity(req.user, 'Assigned', 'Copied from “' + source.title + '”')] }))
  })
  app.delete('/api/tasks/:id/messages/:messageId', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const messageId = id.parse(req.params.messageId)
    const filter = { _id: messageId, kind: { $in: ['Comment', 'Flag'] } }
    const task = await Task.findOneAndUpdate(
      { _id: id.parse(req.params.id), activity: { $elemMatch: filter } },
      { $pull: { activity: filter } }
    )
    must(task, 404, 'Task message not found.')
    res.json({ deleted: true })
  })
  app.delete('/api/tasks/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const { version } = z.object({ version: z.iso.datetime() }).parse(req.body)
    const result = await Task.deleteOne({ _id: id.parse(req.params.id), updatedAt: version })
    must(result.deletedCount, 409, 'This record changed or was already deleted. Refresh and try again.')
    res.json({ deleted: true })
  })
  app.patch('/api/tasks/:id', async (req, res) => {
    const change = taskChange.parse(req.body)
    const filter = { _id: id.parse(req.params.id), ...scope(req.user) }
    const gone = 'The task changed or is no longer available. Refresh and try again.'
    if (change.action === 'message') {
      const saved = await Task.findOneAndUpdate(filter, { $push: { activity: activity(req.user, change.kind, change.text) } }, { new: true })
      must(saved, 409, gone)
      return res.json(saved)
    }
    filter.revision = change.revision
    const task = await Task.findOne(filter).lean()
    must(task, 409, gone)
    const mine = task.assignees.includes(req.user.id)
    let fields, entry
    if (change.action === 'edit') {
      requireAssigner(req.user)
      await Promise.all([validateAssignees(change.details.assignees), validateLinks(change.details)])
      const moved = change.details.deadline !== task.deadline || change.details.time !== task.time
      fields = { ...change.details, ...(moved ? { rank: null } : {}), timers: stopTimers(task).map(timer => change.details.assignees.includes(timer.user) ? task.timers.find(old => old.user === timer.user) : timer) }
      entry = activity(req.user, 'Edited', 'Task details updated')
    } else if (change.action === 'priority') {
      requireAssigner(req.user)
      fields = { priority: change.priority }
      entry = activity(req.user, 'Priority', change.priority ? 'Marked important' : 'No longer important')
    } else if (change.action === 'move') {
      requireAssigner(req.user)
      must(change.from ? task.assignees.includes(change.from) : !task.assignees.length, 409, gone)
      const assignees = [...new Set([...task.assignees.map(person => person === change.from ? change.to : person), ...(change.from ? [] : [change.to])])].filter(Boolean)
      if (change.to && change.to !== change.from) await validateAssignees([change.to])
      const newDay = change.deadline && change.deadline !== task.deadline
      fields = { assignees, ...(newDay ? { deadline: change.deadline } : {}), rank: change.rank === undefined ? newDay ? null : task.rank ?? null : change.rank,
        ...(change.to !== change.from && change.from ? { timers: stopTimers(task, change.from) } : {}) }
      // Unfinished work starts fresh with its new person.
      if (change.to !== change.from && task.status === 'In progress') fields.status = 'Assigned'
      const names = new Map((await User.find({ _id: { $in: [change.from, change.to].filter(Boolean) } }).select('name').lean()).map(person => [String(person._id), person.name]))
      const parts = [change.to !== change.from && (change.to ? 'Given to ' + names.get(change.to) : 'Moved to Unassigned'), newDay && 'Deadline ' + task.deadline + ' → ' + change.deadline].filter(Boolean)
      if (parts.length) entry = activity(req.user, 'Moved', parts.join(' · '))
    } else if (change.action === 'timer') {
      must(mine, 403, 'Only the person doing this task can start its timer.')
      must(!['Complete', 'In review'].includes(task.status), 409, 'This task is already handed in.')
      if (change.running) {
        fields = { status: 'In progress', timers: startTimer(task, req.user.id) }
        if (task.status !== 'In progress') entry = activity(req.user, 'Status', 'In progress')
      } else fields = { timers: stopTimers(task, req.user.id) }
    } else {
      must(change.status !== task.status, 409, gone)
      if (!assignsWork(req.user)) {
        must(!['Complete', 'In review'].includes(task.status), 409, 'This task is already handed in.')
        must(change.status !== 'In review' && (change.status !== 'Complete' || !needsFiles(task)), 403, 'Send the finished files. The task completes when they are approved.')
      }
      fields = { ...statusFields(task, change.status), ...(change.status === 'In progress' && mine ? { timers: startTimer(task, req.user.id) } : {}) }
      entry = activity(req.user, 'Status', change.status)
    }
    const saved = await Task.findOneAndUpdate(filter, { $set: fields, ...(entry ? { $push: { activity: entry } } : {}), $inc: { revision: 1 } }, { new: true })
    must(saved, 409, gone)
    if (isRunning(saved, req.user.id) && !isRunning(task, req.user.id)) await pauseOthers(req.user.id, saved._id)
    if (change.action === 'edit' && isCombined(saved)) { await countTaskFiles(saved._id); return res.json(await Task.findById(saved._id).lean()) }
    res.json(saved)
  })
}
