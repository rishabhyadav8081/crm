import { z } from 'zod'
import { Task, User, records } from './db.js'
import { administrator, management, must } from './access.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const statuses = ['Assigned', 'In progress', 'Blocked', 'Complete']
export const taskDetails = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000),
  deadline: z.iso.date(),
  client: id.or(z.literal('')).default(''),
  assignees: z.array(id).min(1).max(50).transform(values => [...new Set(values)])
})
const revision = z.number().int().nonnegative()
const taskChange = z.discriminatedUnion('action', [
  z.object({ action: z.literal('edit'), revision, details: taskDetails }),
  z.object({ action: z.literal('status'), revision, status: z.enum(statuses) }),
  z.object({ action: z.literal('message'), kind: z.enum(['Comment', 'Flag']), text: z.string().trim().min(1).max(2000) })
])
const scope = user => management(user) ? {} : { assignees: user.id }
export const activity = (user, kind, text) => ({
  kind, text, actor: user.id, actorName: user.name, at: new Date()
})

export async function validateAssignees(ids) {
  must(await User.countDocuments({ _id: { $in: ids }, active: true, deletedAt: null, role: { $ne: 'client' } }) === ids.length,
    422, 'Select active employees for this task.')
}

async function validateClient(client) {
  must(!client || await records.clients.exists({ _id: client }), 422, 'Select a valid client.')
}

export function mountTasks(app) {
  app.get('/api/tasks', async (req, res) => {
    res.json(await Task.find(scope(req.user)).sort({ createdAt: -1, _id: -1 }).lean())
  })
  app.post('/api/tasks', async (req, res) => {
    must(management(req.user), 403, 'Manager access is required.')
    const details = taskDetails.parse(req.body)
    await Promise.all([validateAssignees(details.assignees), validateClient(details.client)])
    res.status(201).json(await Task.create({
      ...details, owner: req.user.id, status: statuses[0],
      activity: [activity(req.user, 'Assigned', 'Task created')]
    }))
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
    let update
    if (change.action === 'edit') {
      must(management(req.user), 403, 'Manager access is required.')
      await Promise.all([validateAssignees(change.details.assignees), validateClient(change.details.client)])
      update = { $set: change.details, $push: { activity: activity(req.user, 'Edited', 'Task details updated') } }
    } else if (change.action === 'status') {
      if (!management(req.user)) filter.status = { $nin: ['Complete', change.status] }
      else filter.status = { $ne: change.status }
      update = { $set: { status: change.status }, $push: { activity: activity(req.user, 'Status', change.status) } }
    } else {
      update = { $push: { activity: activity(req.user, change.kind, change.text) } }
    }
    if (change.action !== 'message') {
      filter.revision = change.revision
      update.$inc = { revision: 1 }
    }
    const saved = await Task.findOneAndUpdate(filter, update, { new: true })
    must(saved, 409, 'The task changed or is no longer available. Refresh and try again.')
    res.json(saved)
  })
}
