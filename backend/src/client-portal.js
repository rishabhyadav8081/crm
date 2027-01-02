import { z } from 'zod'
import { requestStage } from '../../shared/client-portal.js'
import { management, must } from './access.js'
import { BillingProject, ClientInvoice, ClientRequest, Task, records } from './db.js'
import { billedTogether, sendInvoice } from './client-billing.js'
import { contractFor, mountClientContract } from './clients.js'
import { activity, taskDetails, validateAssignees } from './tasks.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const requestInput = z.object({ title: z.string().trim().min(3).max(160), description: z.string().trim().max(4000).default(''),
  neededBy: z.iso.date().or(z.literal('')).default('') }).strict()
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())

const completedAt = task => task?.status === 'Complete'
  ? task.activity.findLast(entry => entry.kind === 'Status' && entry.text === 'Complete')?.at : undefined
async function tasksFor(requests) {
  const tasks = await Task.find({ _id: { $in: requests.map(request => request.task).filter(Boolean) } }).select('status deadline activity').lean()
  return new Map(tasks.map(task => [String(task._id), task]))
}
export function mountClientPortal(app) {
  // ---- What a client account can use. Every query is limited to the client on the signed-in account.
  app.use('/api/client-portal', (req, _res, next) => {
    must(req.user.role === 'client' && req.user.client, 403, 'This page is for client accounts.')
    next()
  })
  app.get('/api/client-portal', async (req, res) => {
    const client = req.user.client
    const group = await billedTogether(client)
    const [company, requests, invoices, projects, contract] = await Promise.all([
      records.clients.findById(client).select('title').lean(),
      ClientRequest.find({ client }).sort({ createdAt: -1 }).limit(300).lean(),
      ClientInvoice.find({ client: { $in: group } }).sort({ date: -1, _id: -1 }).limit(300).lean(),
      BillingProject.find({ client: { $in: group } }).select('title date').sort({ createdAt: -1 }).limit(300).lean(),
      contractFor(client)
    ])
    const tasks = await tasksFor(requests)
    res.json({
      title: company?.title || 'Your company',
      contract: contract && { start: contract.start, end: contract.end, name: contract.name, at: contract.at },
      requests: requests.map(request => {
        const task = tasks.get(request.task)
        return { _id: request._id, title: request.title, description: request.description, neededBy: request.neededBy, requestedBy: request.createdByName,
          createdAt: request.createdAt, stage: requestStage(request, task), reason: request.status === 'Declined' ? request.reason : undefined,
          plannedFor: task?.deadline, completedAt: completedAt(task) }
      }),
      projects: projects.map(({ _id, title, date }) => ({ _id, title, date })),
      invoices: invoices.map(({ _id, project, number, title, amount, invoiceDate, date, notes, payments, reminders }) => ({ _id, project, number, title, amount, invoiceDate, date, notes,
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
    const invoice = await ClientInvoice.findOne({ _id: id.parse(req.params.id), client: { $in: await billedTogether(req.user.client) } }).lean()
    must(invoice, 404, 'Bill not found.')
    await sendInvoice(res, invoice)
  })

  mountClientContract(app)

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
}
