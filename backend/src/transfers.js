import { z } from 'zod'
import { assignments, contributorSubmitted, projectOwner, stages, substageKey } from '../../shared/workspace.js'
import { onlyCamera } from '../../shared/work.js'
import { management, must } from './access.js'
import { Task, User, records } from './db.js'
import { activity, stopTimers, validateAssignees } from './tasks.js'
import { Transfer } from './work-models.js'
import { validateWorkflow } from './workspace.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const askInput = z.object({ type: z.enum(['task', 'project']), id, to: id, part: z.string().max(60).default(''), note: z.string().trim().min(3, 'Write why this should move.').max(1000) }).strict()
const gone = 'This work changed since the request was made. Nothing was moved.'

// Finds what the person holds: a task, the current stage of a project, or one substage of it.
async function held(type, ref, person, part) {
  if (type === 'task') {
    const task = await Task.findById(ref).lean()
    return task?.assignees.includes(person) && !['Complete', 'In review'].includes(task.status) ? { doc: task, title: task.title, client: task.client, stage: '' } : null
  }
  const project = await records.projects.findById(ref).lean()
  if (!project || project.status === 'Complete') return null
  const active = project.workflow?.[project.step], found = { doc: project, title: project.title, client: project.client, step: project.workflow?.length ? project.step : stages.indexOf(project.status) }
  if (!part) return projectOwner(project) === person ? { ...found, stage: project.status } : null
  const index = (active?.contributors || []).findIndex(entry => entry.assignee === person && substageKey(entry) === part && !contributorSubmitted(project, entry))
  return index < 0 ? null : { ...found, index, stage: active.contributors[index].title || project.status }
}

async function move(request, user) {
  const found = await held(request.type, request.ref, request.from, request.part)
  must(found && (request.type === 'task' || found.step === request.step), 409, gone)
  const { doc } = found, text = request.fromName + ' → ' + request.toName
  if (request.type === 'task') {
    await validateAssignees([request.to])
    const saved = await Task.updateOne({ _id: doc._id, revision: doc.revision }, { $set: { assignees: [...new Set(doc.assignees.map(person => person === request.from ? request.to : person))], timers: stopTimers(doc, request.from), rank: null,
      ...(doc.status === 'In progress' && !doc.sent ? { status: 'Assigned' } : {}) }, $push: { activity: activity(user, 'Transferred', text + ': ' + request.note) }, $inc: { revision: 1 } })
    must(saved.modifiedCount, 409, gone)
    return
  }
  await validateWorkflow([{ assignee: request.to }])
  const filter = { _id: doc._id, updatedAt: doc.updatedAt, status: doc.status }
  const fields = {}
  if (request.part) {
    must(!doc.workflow[doc.step].contributors.some(entry => entry.assignee === request.to && !entry.substageId), 409, request.toName + ' already works on this stage.')
    fields['workflow.' + doc.step + '.contributors.' + found.index + '.assignee'] = request.to
  } else {
    fields[doc.workflow?.length ? 'workflow.' + doc.step + '.assignee' : assignments[stages.indexOf(doc.status)]] = request.to
    fields.stepStartedAt = null
  }
  const saved = await records.projects.updateOne(filter, { $set: fields, $push: { history: { status: doc.status, action: 'Transferred ' + (request.part ? found.stage + ' ' : '') + 'from ' + request.fromName + ' to ' + request.toName, note: request.note, recipient: request.to, transferred: !request.part, actor: user.name, actorId: user.id, at: new Date() } } })
  must(saved.modifiedCount, 409, gone)
}

export function mountTransfers(app) {
  app.use('/api/transfers', (req, _res, next) => { must(['admin', 'manager', 'staff'].includes(req.user.role), 403, 'This is not available to your account.'); next() })
  // Managers see what is waiting. Everyone sees their own requests from the last month.
  app.get('/api/transfers', async (req, res) => {
    const own = { from: req.user.id, createdAt: { $gt: new Date(Date.now() - 30 * 86_400_000) } }
    const rows = await Transfer.find(management(req.user) ? { $or: [{ status: 'Pending' }, own] } : own).sort({ createdAt: -1 }).limit(300).lean()
    const clients = new Map((await records.clients.find({ _id: { $in: rows.map(row => row.client).filter(Boolean) } }).select('title').lean()).map(client => [String(client._id), client.title]))
    res.json(rows.map(row => ({ ...row, clientName: clients.get(row.client) || '' })))
  })
  // People who can take work over. HR, accounts and camera-only people are left out.
  app.get('/api/transfers/people', async (req, res) => {
    const people = await User.find({ active: true, deletedAt: null, role: { $in: ['staff', 'manager', 'admin'] }, _id: { $ne: req.user.id } }).select('name specialty role access duties').sort({ name: 1 }).lean()
    res.json(people.filter(person => !onlyCamera(person)).map(({ _id, name, specialty }) => ({ _id, name, specialty })))
  })
  app.post('/api/transfers', async (req, res) => {
    const data = askInput.parse(req.body)
    must(data.to !== req.user.id, 422, 'Choose someone else.')
    const found = await held(data.type, data.id, req.user.id, data.part)
    must(found, 409, 'This work is no longer with you. Refresh the page.')
    const to = await User.findOne({ _id: data.to, active: true, deletedAt: null, role: { $in: ['staff', 'manager', 'admin'] } }).select('name role access duties specialty').lean()
    must(to && !onlyCamera(to), 422, 'Choose an active team member. Camera work is planned in Shoots.')
    const request = { type: data.type, ref: data.id, title: found.title, client: found.client || '', step: found.step, part: data.part, stage: found.stage, from: req.user.id, fromName: req.user.name, to: data.to, toName: to.name, note: data.note }
    // A manager or an admin is the one who approves, so their own work moves at once.
    if (management(req.user)) {
      await move(request, req.user)
      return res.status(201).json(await Transfer.create({ ...request, status: 'Approved', decidedBy: req.user.id, decidedByName: req.user.name, decidedAt: new Date() }))
    }
    try { res.status(201).json(await Transfer.create(request)) }
    catch (error) { must(error.code !== 11000, 409, 'You already asked to transfer this. It is waiting for approval.'); throw error }
  })
  app.post('/api/transfers/:id/:decision', async (req, res) => {
    const decision = z.enum(['approve', 'decline', 'cancel']).parse(req.params.decision)
    const { comment } = z.object({ comment: z.string().trim().max(1000).default('') }).strict().parse(req.body || {})
    const filter = { _id: id.parse(req.params.id), status: 'Pending' }
    const request = await Transfer.findOne(filter).lean()
    must(request, 409, 'This request was already decided.')
    if (decision === 'cancel') must(request.from === req.user.id, 403, 'Only the person who asked can cancel this.')
    else must(management(req.user), 403, 'Only a manager or an admin can decide this.')
    must(decision !== 'decline' || comment.length >= 3, 422, 'Write why this stays with ' + request.fromName + '.')
    // Claim the request first, so two people cannot decide it at the same moment.
    const decided = await Transfer.findOneAndUpdate(filter, { $set: { status: { approve: 'Approved', decline: 'Declined', cancel: 'Cancelled' }[decision], comment, decidedBy: req.user.id, decidedByName: req.user.name, decidedAt: new Date() } }, { new: true }).lean()
    must(decided, 409, 'This request was already decided.')
    if (decision === 'approve') {
      try { await move(request, req.user) } catch (error) {
        // Work that is no longer theirs cannot move. Any other problem leaves the request open, to try again.
        const stale = !await held(request.type, request.ref, request.from, request.part)
        await Transfer.updateOne({ _id: request._id }, { $set: stale ? { status: 'Cancelled', comment: 'The work had already moved or finished.' } : { status: 'Pending', decidedBy: '', decidedByName: '', decidedAt: null } })
        throw error
      }
    }
    res.json(decided)
  })
}
