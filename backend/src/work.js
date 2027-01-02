import { z } from 'zod'
import { approvalModes, assignsWork, isApproved, monthDue, onlyCamera, personReport, planLabel, planPlural, spreadDates, taskKinds } from '../../shared/work.js'
import { assignments } from '../../shared/workspace.js'
import { administrator, management, must } from './access.js'
import { CalendarItem } from './content-calendar-model.js'
import { Task, User, records } from './db.js'
import { clock, countTaskFiles, validateAssignees } from './tasks.js'
import { runAutoBilling } from './client-billing.js'
import { FixedWork, Payout, Transfer, WorkSettings } from './work-models.js'
import { finishApproval } from './content-review.js'
import { todayIndia, workSettings } from './work-settings.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const monthInput = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const planInput = z.object({ client: id, kind: z.enum(Object.keys(taskKinds)), name: z.string().trim().max(60).default(''), quantity: z.number().int().min(1).max(100), setOf: z.number().int().min(1).max(20).default(1),
  assignee: id.or(z.literal('')).default(''), time: clock.default('18:00'), active: z.boolean().default(true), together: z.boolean().default(false), dueDay: z.number().int().min(1).max(31).default(10), startMonth: monthInput }).strict()

const monthName = month => new Date(month + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })
const combinedFields = (plan, month, quantity, today) => ({ title: planPlural(plan) + ', ' + monthName(month), description: plan.setOf > 1 ? quantity + ' sets of ' + plan.setOf + ' posts each.' : '',
  deadline: monthDue(month, plan.dueDay, today), time: plan.time, kind: plan.kind, client: plan.client, owner: plan.owner, status: 'Assigned', quantity, setOf: plan.setOf || 1, sent: 0, approved: 0 })
// More work in the same month is added to the open task. If that one is finished or was deleted, the extra work gets its own.
async function makeCombined(plan, month, made, assignees, today) {
  const key = plan._id + ':' + month + ':all', quantity = plan.quantity - made
  const done = { $set: { month, made: plan.quantity } }
  if (made) {
    // Only one server adds the extra work.
    const claimed = await FixedWork.updateOne({ _id: plan._id, month, made }, done)
    if (!claimed.modifiedCount) return
    const open = await Task.findOne({ fixedKey: new RegExp('^' + key), status: { $ne: 'Complete' } }).select('quantity setOf').lean()
    if (open) {
      const total = open.quantity + quantity
      await Task.updateOne({ _id: open._id }, { $set: { quantity: total, ...(open.setOf > 1 ? { description: total + ' sets of ' + open.setOf + ' posts each.' } : {}) }, $inc: { revision: 1 } })
      await countTaskFiles(open._id)
      return
    }
  }
  await Task.create({ ...combinedFields(plan, month, quantity, today), assignees, fixedKey: key + (made ? ':' + plan.quantity : ''), activity: [{ kind: 'Assigned', text: 'Created from fixed monthly work', actor: plan.owner, actorName: 'CRM', at: new Date() }] })
    .catch(error => { if (error.code !== 11000) throw error })
  await FixedWork.updateOne({ _id: plan._id }, done)
}
// Puts this month's separate tasks that nobody has touched yet into one task for each person. Work that was started stays as it is.
async function combineTasks(plan, user, today) {
  const month = today.slice(0, 7)
  const tasks = await Task.find({ fixedKey: new RegExp('^' + plan._id + ':' + month + ':\\d+$'), status: 'Assigned', rework: { $ne: true }, 'timers.0': { $exists: false }, media: { $exists: false }, 'activity.kind': { $nin: ['Comment', 'Flag', 'Files'] } }).select('assignees revision priority').lean()
  const sent = new Set((await CalendarItem.find({ 'source.type': 'task', 'source.id': { $in: tasks.map(task => String(task._id)) } }).select('source').lean()).map(item => item.source.id))
  const groups = Map.groupBy(tasks.filter(task => !sent.has(String(task._id))), task => [...task.assignees].sort().join())
  let combined = 0
  for (const [people, group] of groups) {
    if (group.length < 2) continue
    const made = await Task.create({ ...combinedFields(plan, month, group.length, today), assignees: group[0].assignees, priority: group.some(task => task.priority), fixedKey: plan._id + ':' + month + ':all' + (people ? ':' + people : ''),
      activity: [{ kind: 'Assigned', text: 'Combined from ' + group.length + ' separate tasks', actor: user.id, actorName: user.name, at: new Date() }] }).catch(error => { if (error.code !== 11000) throw error })
    if (!made) continue
    // A task that someone starts at this very moment is kept, and counted out of the combined one.
    let removed = 0
    for (const task of group) removed += (await Task.deleteOne({ _id: task._id, revision: task.revision, status: 'Assigned' })).deletedCount
    if (!removed) await Task.deleteOne({ _id: made._id })
    else if (removed !== group.length) await Task.updateOne({ _id: made._id }, { $set: { quantity: removed }, $inc: { revision: 1 } })
    combined += removed
  }
  return combined
}

// Creates this month's fixed work. Safe to run at any time: a task that exists, or that someone deleted, is not created again.
export async function makeFixedWork(today = todayIndia()) {
  const month = today.slice(0, 7)
  for (const plan of await FixedWork.find({ active: true, startMonth: { $lte: month } }).lean()) {
    const made = plan.month === month ? plan.made || 0 : 0
    if (made >= plan.quantity) continue
    const client = await records.clients.findById(plan.client).select('title').lean()
    if (!client) continue
    const person = plan.assignee && await User.findOne({ _id: plan.assignee, active: true, deletedAt: null }).select('name role access duties specialty').lean()
    const assignees = person && !onlyCamera(person) ? [plan.assignee] : []
    if (plan.together) {
      await makeCombined(plan, month, made, assignees, today)
      continue
    }
    const dates = made ? spreadDates(month, plan.quantity - made, today) : spreadDates(month, plan.quantity, today)
    const label = planLabel(plan)
    const at = new Date()
    const tasks = dates.map((deadline, index) => ({ title: (label + ' ' + (made + index + 1) + ' of ' + plan.quantity), description: plan.kind === 'graphic' && plan.setOf > 1 ? 'A set of ' + plan.setOf + ' posts.' : '', deadline, time: plan.time, kind: plan.kind,
      client: plan.client, owner: plan.owner, assignees, status: 'Assigned', fixedKey: plan._id + ':' + month + ':' + (made + index + 1),
      activity: [{ kind: 'Assigned', text: 'Created from fixed monthly work', actor: plan.owner, actorName: 'CRM', at }] }))
    await Task.insertMany(tasks, { ordered: false }).catch(error => { if (error.code !== 11000) throw error })
    await FixedWork.updateOne({ _id: plan._id }, { $set: { month, made: plan.quantity } })
  }
}

let timer
export function startWork() {
  const run = () => { makeFixedWork().catch(error => console.error('Fixed monthly work could not be created', error.code || error.name)); runAutoBilling().catch(error => console.error('Automatic bills could not be created', error.code || error.name)) }
  timer ??= setInterval(run, 30 * 60_000)
  timer.unref()
  run()
}
export const stopWork = () => { clearInterval(timer); timer = undefined }

export function mountWork(app) {
  // Numbers for the menu.
  app.get('/api/work/counts', async (req, res) => {
    const { user } = req
    if (!management(user)) return res.json({ approvals: 0, payouts: 0, transfers: 0, sentBack: await CalendarItem.countDocuments({ createdBy: user.id, 'review.state': 'rejected' }) })
    // Only what still needs this person's own approval.
    const waiting = { $not: { $elemMatch: { role: user.role } } }
    const [approvals, payouts, transfers] = await Promise.all([CalendarItem.countDocuments({ ready: true, 'review.state': 'waiting', 'review.approvals': waiting }), Payout.countDocuments({ status: 'Pending', approvals: waiting }), Transfer.countDocuments({ status: 'Pending' })])
    res.json({ approvals, payouts, transfers, sentBack: 0 })
  })
  // Names for the forms. Staff can drop work for any client, but only under projects they work on. People who assign work can link any project.
  app.get('/api/work/options', async (req, res) => {
    must(['admin', 'manager', 'staff'].includes(req.user.role), 403, 'This is not available to your account.')
    const mine = assignsWork(req.user) ? {} : { $or: [...assignments.map(key => ({ [key]: req.user.id })), { 'workflow.assignee': req.user.id }, { 'workflow.contributors.assignee': req.user.id }] }
    const [clients, projects] = await Promise.all([records.clients.find().select('title').sort({ title: 1 }).lean(), records.projects.find({ status: { $ne: 'Complete' }, ...mine }).select('title client').sort({ createdAt: -1 }).lean()])
    res.json({ clients, projects })
  })
  app.get('/api/work/settings', async (req, res) => { must(assignsWork(req.user), 403, 'Manager access is required.'); res.json(await workSettings()) })
  app.put('/api/work/settings', async (req, res) => {
    must(administrator(req.user), 403, 'Only an administrator can change who approves.')
    const mode = z.enum(Object.keys(approvalModes))
    const data = z.object({ posts: mode, payouts: mode }).strict().parse(req.body)
    await WorkSettings.updateOne({ key: 'work' }, { $set: data }, { upsert: true })
    // Posts that already have enough approvals under the new rule go through.
    for (const item of await CalendarItem.find({ ready: true, 'review.state': 'waiting', 'review.approvals.0': { $exists: true } })) {
      if (!isApproved(item.review.approvals, data.posts)) continue
      item.set('review.state', 'approved')
      await item.save()
      await finishApproval(item.toObject(), req.user)
    }
    res.json(data)
  })

  // One line for each person: work due in the month, how much is done and the time it took.
  app.get('/api/work/report', async (req, res) => {
    must(management(req.user), 403, 'Manager access is required.')
    const month = monthInput.parse(req.query.month)
    const from = new Date(month + '-01T00:00:00+05:30'), to = new Date(from)
    to.setUTCDate(to.getUTCDate() + 32)
    const [people, tasks, projects] = await Promise.all([
      User.find({ active: true, deletedAt: null, role: { $in: ['staff', 'manager'] } }).select('name specialty role access duties avatarVersion').sort({ name: 1 }).lean(),
      Task.find({ deadline: { $gte: month + '-01', $lte: month + '-31' } }).lean(),
      records.projects.find({ 'history.at': { $gte: from, $lt: to } }).select('history').lean()
    ])
    const steps = {}
    for (const entry of projects.flatMap(project => project.history || [])) {
      if (entry.at && todayIndia(entry.at).startsWith(month) && (entry.fromStep || entry.contributionStep !== undefined)) steps[entry.actorId] = (steps[entry.actorId] || 0) + 1
    }
    res.json(people.filter(person => !onlyCamera(person)).map(person => ({ _id: person._id, name: person.name, specialty: person.specialty, avatarVersion: person.avatarVersion,
      ...personReport(tasks, String(person._id), month), steps: steps[person._id] || 0 })))
  })

  app.use('/api/fixed-work', (req, _res, next) => { must(management(req.user), 403, 'Manager access is required.'); next() })
  async function checked(body) {
    const data = planInput.parse(body)
    if (data.kind !== 'graphic') data.setOf = 1
    must(await records.clients.exists({ _id: data.client }), 422, 'Select a valid client.')
    if (data.assignee) await validateAssignees([data.assignee])
    return data
  }
  app.get('/api/fixed-work', async (_req, res) => { res.json(await FixedWork.find().sort({ client: 1, kind: 1 }).lean()) })
  app.post('/api/fixed-work', async (req, res) => {
    const data = await checked(req.body)
    must(data.startMonth >= todayIndia().slice(0, 7), 422, 'Start this month or later.')
    const saved = await FixedWork.create({ ...data, owner: req.user.id })
    await makeFixedWork()
    res.status(201).json(saved)
  })
  app.patch('/api/fixed-work/:id', async (req, res) => {
    const data = await checked(req.body)
    const current = await FixedWork.findById(id.parse(req.params.id)).lean()
    must(current, 404, 'This fixed work no longer exists.')
    must(!current.month || (data.client === current.client && data.kind === current.kind), 409, 'Tasks were already created from this. Add new fixed work to change the client or type.')
    await FixedWork.updateOne({ _id: current._id }, { $set: data })
    // A new person also gets this month's work that nobody has yet.
    if (data.assignee && data.assignee !== current.assignee) {
      await Task.updateMany({ fixedKey: new RegExp('^' + current._id + ':' + todayIndia().slice(0, 7) + ':'), assignees: { $size: 0 }, status: 'Assigned' }, { $set: { assignees: [data.assignee] }, $inc: { revision: 1 } })
    }
    await makeFixedWork()
    if (data.together && data.active) await combineTasks({ ...current, ...data }, req.user, todayIndia())
    res.json(await FixedWork.findById(current._id).lean())
  })
  // For clients that already have one task for each creative: one button puts all of them together.
  app.post('/api/fixed-work/combine', async (req, res) => {
    const { dueDay } = z.object({ dueDay: z.number().int().min(1).max(31) }).strict().parse(req.body)
    await makeFixedWork()
    let combined = 0
    const plans = await FixedWork.find({ together: { $ne: true }, quantity: { $gt: 1 }, kind: { $in: ['graphic', 'story'] } }).lean()
    for (const plan of plans) {
      await FixedWork.updateOne({ _id: plan._id }, { $set: { together: true, dueDay } })
      if (plan.active) combined += await combineTasks({ ...plan, together: true, dueDay }, req.user, todayIndia())
    }
    res.json({ plans: plans.length, combined })
  })
  app.delete('/api/fixed-work/:id', async (req, res) => {
    const result = await FixedWork.deleteOne({ _id: id.parse(req.params.id) })
    must(result.deletedCount, 404, 'This fixed work no longer exists.')
    res.json({ deleted: true })
  })
}
