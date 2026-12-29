import { z } from 'zod'
import { requestStage } from '../../shared/client-portal.js'
import { billBalance, billPaid, paymentMethods } from '../../shared/workspace.js'
import { accountsAccess, administrator, management, must } from './access.js'
import { smtp } from './auth.js'
import { ClientInvoice, ClientRequest, Task, User, records } from './db.js'
import { streamClientInvoice } from './invoice.js'
import { activity, taskDetails, validateAssignees } from './tasks.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const paise = z.number().int().min(1).max(100_000_000_000)
const versioned = z.object({ version: z.iso.datetime() })
const requestInput = z.object({ title: z.string().trim().min(3).max(160), description: z.string().trim().max(4000).default(''),
  neededBy: z.iso.date().or(z.literal('')).default('') }).strict()
const invoiceInput = z.object({
  client: id, number: z.string().trim().min(1).max(60), title: z.string().trim().min(1).max(200), amount: paise,
  invoiceDate: z.iso.date(), date: z.iso.date(), notes: z.string().trim().max(2000).default('')
}).refine(value => value.date >= value.invoiceDate, 'The due date must be on or after the bill date.')
const paymentInput = z.object({ amount: paise, date: z.iso.date(), method: z.enum(paymentMethods), reference: z.string().trim().max(160).default('') })
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const reminderGap = 10 * 60_000

const completedAt = task => task?.status === 'Complete'
  ? task.activity.findLast(entry => entry.kind === 'Status' && entry.text === 'Complete')?.at : undefined
async function tasksFor(requests) {
  const tasks = await Task.find({ _id: { $in: requests.map(request => request.task).filter(Boolean) } }).select('status deadline activity').lean()
  return new Map(tasks.map(task => [String(task._id), task]))
}
function duplicateNumber(error) {
  if (error.code !== 11000) throw error
  must(false, 409, 'Another bill already uses this number.')
}
// Email is an extra. The reminder is always saved in the client's portal first.
async function emailReminder(invoice, message) {
  if (!smtp) return false
  const people = await User.find({ client: invoice.client, role: 'client', active: true, deletedAt: null }).select('email').lean()
  if (!people.length) return false
  try {
    await smtp.sendMail({ from: process.env.MAIL_FROM, to: people.map(person => person.email), subject: 'Payment reminder: bill ' + invoice.number.replace(/[\r\n]+/g, ' '),
      text: message + '\n\nYou can see and download this bill in your Brands in House portal.' })
    return true
  } catch (error) { console.error('Reminder email failed', error.code || error.name); return false }
}

export function mountClientPortal(app) {
  // ---- What a client account can use. Every query is limited to the client on the signed-in account.
  app.use('/api/client-portal', (req, _res, next) => {
    must(req.user.role === 'client' && req.user.client, 403, 'This page is for client accounts.')
    next()
  })
  app.get('/api/client-portal', async (req, res) => {
    const client = req.user.client
    const [company, requests, invoices] = await Promise.all([
      records.clients.findById(client).select('title').lean(),
      ClientRequest.find({ client }).sort({ createdAt: -1 }).limit(300).lean(),
      ClientInvoice.find({ client }).sort({ date: -1, _id: -1 }).limit(300).lean()
    ])
    const tasks = await tasksFor(requests)
    res.json({
      title: company?.title || 'Your company',
      requests: requests.map(request => {
        const task = tasks.get(request.task)
        return { _id: request._id, title: request.title, description: request.description, neededBy: request.neededBy, requestedBy: request.createdByName,
          createdAt: request.createdAt, stage: requestStage(request, task), reason: request.status === 'Declined' ? request.reason : undefined,
          plannedFor: task?.deadline, completedAt: completedAt(task) }
      }),
      invoices: invoices.map(({ _id, number, title, amount, invoiceDate, date, notes, payments, reminders }) => ({ _id, number, title, amount, invoiceDate, date, notes,
        payments: payments.map(payment => ({ _id: payment._id, amount: payment.amount, date: payment.date, method: payment.method, reference: payment.reference })),
        reminder: reminders.length ? { message: reminders.at(-1).message, at: reminders.at(-1).at } : undefined }))
    })
  })
  app.post('/api/client-portal/requests', async (req, res) => {
    const data = requestInput.parse(req.body)
    must(!data.neededBy || data.neededBy >= today(), 422, 'Choose today or a later date.')
    must(await ClientRequest.countDocuments({ client: req.user.client, status: 'Pending' }) < 50, 429, 'Many tasks are already waiting for approval. Please wait for a reply first.')
    const saved = await ClientRequest.create({ ...data, client: req.user.client, createdBy: req.user.id, createdByName: req.user.name })
    res.status(201).json({ _id: saved._id })
  })
  app.delete('/api/client-portal/requests/:id', async (req, res) => {
    const result = await ClientRequest.deleteOne({ _id: id.parse(req.params.id), client: req.user.client, status: 'Pending' })
    must(result.deletedCount, 409, 'This task was already reviewed, so it can no longer be withdrawn.')
    res.json({ deleted: true })
  })
  app.get('/api/client-portal/invoices/:id/pdf', async (req, res) => {
    const invoice = await ClientInvoice.findOne({ _id: id.parse(req.params.id), client: req.user.client }).lean()
    must(invoice, 404, 'Bill not found.')
    streamClientInvoice(res, invoice, await records.clients.findById(invoice.client).lean())
  })

  // ---- Managers review what clients asked for.
  app.use('/api/client-requests', (req, _res, next) => { must(management(req.user), 403, 'Manager access is required.'); next() })
  app.get('/api/client-requests', async (req, res) => {
    const pending = req.query.status === 'Pending'
    const requests = await ClientRequest.find(pending ? { status: 'Pending' } : {}).sort({ createdAt: -1 }).limit(300).lean()
    const [tasks, clients] = await Promise.all([tasksFor(requests), records.clients.find({ _id: { $in: requests.map(request => request.client) } }).select('title').lean()])
    const names = new Map(clients.map(client => [String(client._id), client.title]))
    res.json(requests.map(request => ({ ...request, clientName: names.get(request.client) || 'Deleted client', stage: requestStage(request, tasks.get(request.task)) })))
  })
  app.post('/api/client-requests/:id/approve', async (req, res) => {
    const requestId = id.parse(req.params.id)
    const { client: _client, ...details } = taskDetails.parse(req.body)
    await validateAssignees(details.assignees)
    let task
    await Task.db.transaction(async session => {
      // Only a pending request matches, so two managers cannot create the task twice.
      const request = await ClientRequest.findOneAndUpdate({ _id: requestId, status: 'Pending' },
        { status: 'Approved', decidedBy: req.user.id, decidedAt: new Date() }, { new: true, session })
      must(request, 409, 'This request was already reviewed. Refresh the page.')
      ;[task] = await Task.create([{ ...details, client: request.client, request: requestId, owner: req.user.id, status: 'Assigned',
        activity: [activity(req.user, 'Assigned', 'Task created from a client request by ' + request.createdByName)] }], { session })
      request.task = task.id
      await request.save({ session })
    })
    res.status(201).json(task)
  })
  app.post('/api/client-requests/:id/decline', async (req, res) => {
    const { reason } = z.object({ reason: z.string().trim().min(3).max(1000) }).parse(req.body)
    const saved = await ClientRequest.findOneAndUpdate({ _id: id.parse(req.params.id), status: 'Pending' },
      { status: 'Declined', reason, decidedBy: req.user.id, decidedAt: new Date() }, { new: true })
    must(saved, 409, 'This request was already reviewed. Refresh the page.')
    res.json({ declined: true })
  })

  // ---- Admin and Accounts manage what clients owe.
  const path = '/api/client-invoices'
  app.use(path, (req, _res, next) => { must(accountsAccess(req.user), 403, 'Accounts access is required.'); next() })
  async function change(req, build) {
    const { version } = versioned.parse(req.body)
    const current = await ClientInvoice.findById(id.parse(req.params.id)).lean()
    must(current, 404, 'Bill not found.')
    const saved = await ClientInvoice.findOneAndUpdate({ _id: current._id, updatedAt: version }, await build(current), { new: true }).catch(duplicateNumber)
    must(saved, 409, 'This bill changed. Refresh and try again.')
    return saved
  }
  const clientExists = async client => must(await records.clients.exists({ _id: client }), 422, 'Select a valid client.')
  app.get(path, async (_req, res) => {
    const [invoices, clients, logins] = await Promise.all([ClientInvoice.find().sort({ date: -1, _id: -1 }).lean(),
      records.clients.find().select('title phone').sort({ title: 1 }).lean(), User.distinct('client', { role: 'client', active: true, deletedAt: null })])
    res.json({ invoices, clients: clients.map(client => ({ ...client, hasLogin: logins.includes(String(client._id)) })) })
  })
  app.post(path, async (req, res) => {
    const data = invoiceInput.parse(req.body)
    await clientExists(data.client)
    res.status(201).json(await ClientInvoice.create({ ...data, owner: req.user.id }).catch(duplicateNumber))
  })
  app.patch(path + '/:id', async (req, res) => {
    const data = invoiceInput.parse(req.body)
    await clientExists(data.client)
    res.json(await change(req, current => {
      must(data.amount >= billPaid(current), 422, 'The total cannot be less than the payments already recorded.')
      must(data.client === current.client || (!current.payments.length && !current.reminders.length), 409, 'This bill has payments or reminders, so its client cannot change.')
      must(current.payments.every(payment => payment.date >= data.invoiceDate), 422, 'The bill date must be on or before recorded payments.')
      return { $set: data }
    }))
  })
  app.post(path + '/:id/payments', async (req, res) => {
    const payment = paymentInput.parse(req.body.payment)
    res.json(await change(req, current => {
      must(payment.amount <= billBalance(current), 422, 'Payment exceeds the outstanding balance.')
      must(payment.date <= today() && payment.date >= current.invoiceDate, 422, 'Enter a payment date between the bill date and today.')
      return { $push: { payments: { ...payment, actor: req.user.name, actorId: req.user.id } } }
    }))
  })
  app.delete(path + '/:id/payments/:paymentId', async (req, res) => {
    const paymentId = id.parse(req.params.paymentId)
    res.json(await change(req, current => {
      must(current.payments.some(payment => String(payment._id) === paymentId), 404, 'Payment not found.')
      return { $pull: { payments: { _id: paymentId } } }
    }))
  })
  app.post(path + '/:id/reminders', async (req, res) => {
    const { message } = z.object({ message: z.string().trim().min(5).max(1000) }).parse(req.body)
    const at = new Date()
    const saved = await change(req, current => {
      must(billBalance(current) > 0, 409, 'This bill is already paid.')
      must(!current.reminders.some(reminder => at - reminder.at < reminderGap), 409, 'A reminder was sent in the last 10 minutes.')
      return { $push: { reminders: { message, at, actor: req.user.name, actorId: req.user.id, emailed: false } } }
    })
    const reminderId = saved.reminders.at(-1)._id
    if (!await emailReminder(saved, message)) return res.json(saved)
    res.json(await ClientInvoice.findOneAndUpdate({ _id: saved._id, 'reminders._id': reminderId }, { $set: { 'reminders.$.emailed': true } }, { new: true }))
  })
  app.get(path + '/:id/pdf', async (req, res) => {
    const invoice = await ClientInvoice.findById(id.parse(req.params.id)).lean()
    must(invoice, 404, 'Bill not found.')
    streamClientInvoice(res, invoice, await records.clients.findById(invoice.client).lean())
  })
  app.delete(path + '/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Only an administrator can delete bills.')
    const { version } = versioned.parse(req.body)
    const result = await ClientInvoice.deleteOne({ _id: id.parse(req.params.id), updatedAt: version })
    must(result.deletedCount, 409, 'This bill changed or was already deleted. Refresh and try again.')
    res.json({ deleted: true })
  })
}
