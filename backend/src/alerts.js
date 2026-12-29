import { z } from 'zod'
import { Alert, User } from './db.js'
import { administrator, management, must } from './access.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const createInput = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(1).max(2000),
  assignee: id
})
const commentInput = z.object({ text: z.string().trim().min(1).max(2000) })
const subscribers = new Set()

function broadcast() {
  for (const response of subscribers) response.write('event: alerts\ndata: changed\n\n')
}

export function closeAlertStreams() {
  for (const response of subscribers) response.end()
}

export function mountAlerts(app) {
  app.get('/api/alerts/events', (_req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    res.write('event: alerts\ndata: connected\n\n')
    subscribers.add(res)
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 20000)
    res.once('close', () => {
      clearInterval(heartbeat)
      subscribers.delete(res)
    })
  })

  app.get('/api/alerts', async (_req, res) => {
    res.json(await Alert.find().select('-comments').sort({ createdAt: -1 }).lean())
  })

  app.post('/api/alerts', async (req, res) => {
    const input = createInput.parse(req.body)
    must(input.assignee !== req.user.id, 422, 'Select the teammate you need help from.')
    const assignee = await User.findOne({ _id: input.assignee, active: true, deletedAt: null, role: { $ne: 'client' } }).select('name')
    must(assignee, 422, 'The selected teammate is no longer active.')
    const alert = await Alert.create({
      ...input, assigneeName: assignee.name, author: req.user.id, authorName: req.user.name
    })
    broadcast()
    res.status(201).json(alert)
  })

  app.get('/api/alerts/:id', async (req, res) => {
    const alert = await Alert.findById(id.parse(req.params.id)).lean()
    must(alert, 404, 'Red Alert not found.')
    res.json(alert)
  })

  app.post('/api/alerts/:id/comments', async (req, res) => {
    const { text } = commentInput.parse(req.body)
    const alert = await Alert.findByIdAndUpdate(id.parse(req.params.id), {
      $push: { comments: { text, author: req.user.id, authorName: req.user.name, at: new Date() } },
      $inc: { commentCount: 1 }
    }, { new: true })
    must(alert, 404, 'Red Alert not found.')
    broadcast()
    res.status(201).json(alert)
  })

  app.delete('/api/alerts/:id/comments/:commentId', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const commentId = id.parse(req.params.commentId)
    const alert = await Alert.findOneAndUpdate(
      { _id: id.parse(req.params.id), 'comments._id': commentId },
      { $pull: { comments: { _id: commentId } }, $inc: { commentCount: -1 } }
    )
    must(alert, 404, 'Comment not found.')
    broadcast()
    res.json({ deleted: true })
  })
  app.delete('/api/alerts/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const { version } = z.object({ version: z.iso.datetime() }).parse(req.body)
    const result = await Alert.deleteOne({ _id: id.parse(req.params.id), updatedAt: version })
    must(result.deletedCount, 409, 'This record changed or was already deleted. Refresh and try again.')
    broadcast()
    res.json({ deleted: true })
  })
  app.patch('/api/alerts/:id', async (req, res) => {
    const alertId = id.parse(req.params.id)
    const { action } = z.object({ action: z.enum(['acknowledge', 'resolve', 'reopen']) }).parse(req.body)
    const filter = { _id: alertId }
    let update
    if (action === 'acknowledge') {
      filter.assignee = req.user.id
      filter.acknowledgedAt = null
      update = { $set: { acknowledgedAt: new Date() } }
    } else {
      if (!management(req.user)) filter.$or = [{ author: req.user.id }, { assignee: req.user.id }]
      filter.status = action === 'resolve' ? 'open' : 'resolved'
      update = action === 'resolve'
        ? { $set: { status: 'resolved', resolvedAt: new Date(), resolvedBy: req.user.name } }
        : { $set: { status: 'open', acknowledgedAt: null }, $unset: { resolvedAt: '', resolvedBy: '' } }
    }
    const alert = await Alert.findOneAndUpdate(filter, update, { new: true })
    must(alert, 409, 'This action is unavailable. The alert may have changed or you may not have access to update it.')
    broadcast()
    res.json(alert)
  })
}
