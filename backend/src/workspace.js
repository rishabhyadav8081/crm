import { campaignResourceId, resourceAllocations } from '../../shared/campaigns.js'
import { isDriveLink } from '../../shared/drive-links.js'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { assignments, billBalance, billPaid, contributorSubmitted, currentHandoff, hasActiveProjectWork, initialStatus, paymentMethods, projectOwner, sections, stages, substageKey } from '../../shared/workspace.js'
import { BillingProfile, BillingProject, Budget, CampaignPlan, ClientInvoice, ClientRequest, User, WorkflowTemplate, records } from './db.js'
import { onlyCamera } from '../../shared/work.js'
import { ClientContract, FixedWork, Shoot } from './work-models.js'
import { accountsAccess, addsExpenses, administrator, management, must } from './access.js'
import { readSettings } from './billing-settings.js'
import { ClientSocial, SocialInvite } from './social-models.js'
import { streamInvoice } from './invoice.js'
import { handoffContent, releasesContent, saveWithContent } from './content-handoff.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const date = z.iso.date()
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const receiptTime = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/, 'Enter a delivery date with an optional time.')
  .refine(value => date.safeParse(value.slice(0, 10)).success, 'Enter a valid delivery date.')
const decisionVersion = z.iso.datetime().optional()
const purchaseDecision = z.discriminatedUnion('status', [
  z.object({ status: z.literal('Approved'), version: decisionVersion, expectedReceipt: receiptTime.or(z.literal('')).optional(), decisionNote: z.string().trim().max(1000).default('') }),
  z.object({ status: z.literal('Declined'), version: decisionVersion, decisionNote: z.string().trim().max(1000).default('') })
])
const money = z.number().int().positive().max(100_000_000_000)
const paymentDetails = z.object({
  amount: money, date, method: z.enum(paymentMethods),
  reference: z.string().trim().max(160).default('')
})
const accountSections = ['vendors', 'bills', 'expenses']
const canManage = (section, user) => accountSections.includes(section) ? accountsAccess(user) : management(user)
const canRead = (section, user) => canManage(section, user) || ['projects', 'purchases'].includes(section)
function scope(section, user) {
  if (management(user)) return {}
  if (section === 'purchases') return { owner: user.id }
  if (section === 'projects') return { $or: [...assignments.map(key => ({ [key]: user.id })), { 'workflow.assignee': user.id }, { 'workflow.contributors.assignee': user.id }] }
  return {}
}
const textField = type => z.string().trim().min(1).max(type === 'textarea' ? 4000 : 160)
const fieldTypes = { email: z.email().max(254), date, money, person: id, manager: id, client: id, vendor: id }
const schemas = Object.fromEntries(Object.entries(sections).map(([section, { fields }]) => [
  section, z.object(Object.fromEntries(fields.map(([key, , type, optional]) => {
    const field = fieldTypes[type] || textField(type)
    return [key, optional ? field.or(z.literal('')).default('') : field]
  })))
]))
const voiceTypes = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/x-m4a']
const submission = z.object({
  attachments: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    url: z.string().trim().max(1000).refine(isDriveLink, 'Enter a Google Drive file or folder link.')
  })).max(25).optional(),
  note: z.string().trim().min(1, 'Write a handoff update before passing this project.').max(4000),
  voice: z.object({
    type: z.enum(voiceTypes),
    data: z.string().min(1).max(699052).regex(/^[A-Za-z0-9+/]+={0,2}$/)
  }).optional()
})

function handoffHistory(req, filter, status, fromStep, recipient) {
  const { note, voice, attachments } = submission.parse(req.body)
  const history = { status, fromStep, recipient, note, actor: req.user.name, actorId: req.user.id, at: new Date() }
  if (attachments?.length) history.attachments = attachments
  if (!voice) return { history }
  const bytes = Buffer.from(voice.data, 'base64')
  must(bytes.length > 0 && bytes.length <= 512 * 1024 && bytes.toString('base64') === voice.data,
    422, 'Choose a voice message up to 512 KB.')
  const key = randomUUID()
  history.voiceKey = key
  filter['voiceMessages.19'] = { $exists: false }
  return { history, voiceMessages: { key, type: voice.type, bytes } }
}

const workflow = z.array(z.object({
  label: z.string().trim().min(1).max(80).refine(value => value.toLowerCase() !== 'complete', 'Complete is reserved for finished projects.'), assignee: id,
  instructions: z.string().trim().max(1000).default(''),
  contributors: z.array(z.object({
    assignee: id, instructions: z.string().trim().max(1000).default(''),
    substageId: z.uuid().optional(), title: z.string().trim().min(1).max(80).optional()
  }).refine(person => person.substageId ? Boolean(person.title) : Boolean(person.instructions),
    'Enter a substage title.')).max(10).default([])
}).refine(step => new Set(step.contributors.map(substageKey)).size === step.contributors.length,
  'Each substage must have its own identifier.')).min(1).max(15)
const projectDetails = schemas.projects.omit({ producer: true, editor: true, reviewer: true }).extend({ workflow })
const templateDetails = z.object({ title: z.string().trim().min(1).max(80), workflow })
const recentProjects = () => records.projects.find().sort({ createdAt: -1, _id: -1 }).limit(5).lean()

export async function validateWorkflow(steps) {
  if (!steps.length) return
  const ids = [...new Set(steps.flatMap(step => [step.assignee, ...(step.contributors || []).map(person => person.assignee)]))]
  must(await User.countDocuments({ _id: { $in: ids }, active: true, deletedAt: null, role: { $ne: 'client' } }) === ids.length,
    422, 'Select an active employee for each step.')
}

async function recordDetails(section, body, current) {
  if (section === 'projects' && Object.hasOwn(body || {}, 'workflow')) {
    const data = projectDetails.parse(body)
    must(await records.clients.exists({ _id: data.client }), 422, 'Select a valid client.')
    return data
  }
  const data = schemas[section].parse(body)
  await validateReferences(section, data)
  if (['expenses', 'bills'].includes(section) && Object.hasOwn(body, 'campaignId')) {
    const campaignId = id.or(z.literal('')).parse(body.campaignId)
    if (!campaignId) {
      Object.assign(data, { campaignId: '', campaignResourceId: '', campaignResource: '', campaignQuantity: null, campaignAllocations: [],
        campaign: current?.campaignId ? '' : current?.campaign || '' })
    } else {
      const schema = z.object({
        resourceId: z.string().min(1).max(40), quantity: z.number().int().min(1).max(999), amount: money.or(z.literal(0))
      })
      const requested = z.array(schema).min(1).max(40).parse(body.campaignAllocations ?? [{
        resourceId: body.campaignResourceId, quantity: body.campaignQuantity, amount: data.amount
      }])
      must(new Set(requested.map(item => item.resourceId)).size === requested.length, 422, 'Select each campaign resource only once.')
      must(requested.reduce((total, item) => total + item.amount, 0) === data.amount,
        422, 'Resource costs must add up to the record amount.')
      const plan = await CampaignPlan.findById(campaignId).lean()
      must(plan, 422, 'Select a saved campaign.')
      const existing = current?.campaignId === campaignId ? resourceAllocations(current) : []
      const campaignAllocations = requested.map(item => {
        const line = plan.lines.find((entry, index) => campaignResourceId(entry, index) === item.resourceId)
        const resource = line?.resource || existing.find(entry => entry.resourceId === item.resourceId)?.resource
        must(resource, 422, 'Select a resource from the saved campaign.')
        return { ...item, resource }
      })
      Object.assign(data, { campaignId, campaign: plan.title, campaignAllocations,
        campaignResourceId: '', campaignResource: '', campaignQuantity: null })
    }
  } else if (current?.campaignId && ['expenses', 'bills'].includes(section)) {
    if (section === 'expenses') data.campaign = current.campaign
    if (current.campaignAllocations?.length && data.amount !== current.amount) {
      must(current.campaignAllocations.length === 1, 422, 'Update the resource costs when changing this amount.')
      const { resourceId, resource, quantity } = current.campaignAllocations[0]
      data.campaignAllocations = [{ resourceId, resource, quantity, amount: data.amount }]
    }
  }
  return data
}

async function validateReferences(section, data) {
  if (section === 'projects') {
    const [client, producer, editor, reviewer] = await Promise.all([
      records.clients.exists({ _id: data.client }),
      User.exists({ _id: data.producer, active: true, role: { $ne: 'client' } }),
      data.editor ? User.exists({ _id: data.editor, active: true, role: { $ne: 'client' } }) : true,
      User.exists({ _id: data.reviewer, active: true, role: { $in: ['admin', 'manager'] } })
    ])
    must(client && producer && editor && reviewer, 422, 'Select a valid client and active team members for each stage.')
  }
  if (section === 'bills') {
    must(await records.vendors.exists({ _id: data.vendor }), 422, 'Select a valid vendor.')
    must(!data.invoiceDate || data.invoiceDate <= data.date, 422, 'The due date must be on or after the invoice date.')
  }
}
export function mountWorkspace(app) {
  app.get('/api/bills/:id/invoice.pdf', async (req, res) => {
    must(accountsAccess(req.user), 403, 'Accounts access is required.')
    const bill = await records.bills.findById(id.parse(req.params.id)).lean()
    must(bill, 404, 'Bill not found.')
    const vendor = await records.vendors.findById(bill.vendor).lean()
    const { company } = await readSettings()
    res.type('application/pdf')
    res.attachment('vendor-invoice-' + bill._id + '.pdf')
    streamInvoice(res, bill, vendor, company)
  })

  app.get('/api/workspace', async (req, res) => {
    if (onlyCamera(req.user)) {
      const projects = (await records.projects.find(scope('projects', req.user)).sort({ createdAt: -1 }).lean()).filter(project => hasActiveProjectWork(project, req.user.id))
      const clients = await records.clients.find({ _id: { $in: projects.map(project => project.client) } }).select('title')
      return res.json({ projects, clients, purchases: [], recentProjectIds: [], assignedProjectIds: projects.map(project => project._id) })
    }
    const recent = await recentProjects()
    const available = Object.keys(sections).filter(section => canRead(section, req.user))
    const entries = await Promise.all(available.map(async section => [
      section, await records[section].find(scope(section, req.user)).sort({ createdAt: -1, _id: -1 }).lean()
    ]))
    const data = Object.fromEntries(entries)
    // Only what this manager entered, and never a total.
    if (addsExpenses(req.user)) {
      data.myExpenses = await records.expenses.find({ owner: req.user.id }).select('title amount date category reference notes createdAt').sort({ date: -1, _id: -1 }).lean()
    }
    data.recentProjectIds = recent.map(project => project._id)
    if (!management(req.user)) {
      const assigned = data.projects
      const recentIds = new Set(recent.map(project => String(project._id)))
      data.assignedProjectIds = assigned.map(project => project._id)
      const assignedIds = new Set(assigned.map(project => String(project._id)))
      data.projects = [...recent.map(project => assignedIds.has(String(project._id)) ? project : {
        ...project,
        history: project.history?.map(({ status, action, actor, actorId, at }) => ({ status, action, actor, actorId, at }))
      }), ...assigned.filter(project => !recentIds.has(String(project._id)))]
      const clients = await records.clients.find({ _id: { $in: data.projects.map(project => project.client) } }).select('title')
      data.clients = clients
    }
    res.json(data)
  })
  app.get('/api/project-handoffs', async (req, res) => {
    const userId = req.user.id
    const projects = await records.projects.find({ status: { $ne: 'Complete' },
      $or: [...assignments.map(key => ({ [key]: userId })), { 'workflow.assignee': userId }, { 'workflow.contributors.assignee': userId }],
      history: { $elemMatch: { 'attachments.0': { $exists: true } } }
    }).select('title status workflow step ' + assignments.join(' ') + ' history').lean()
    const notifications = projects.flatMap(project => {
      const handoff = currentHandoff(project)
      return hasActiveProjectWork(project, userId) && handoff?.attachments?.length
        ? [{ projectId: project._id, title: project.title, stage: project.status, at: handoff.at, count: handoff.attachments.length }]
        : []
    })
    res.json(notifications.sort((a, b) => b.at - a.at))
  })
  app.get('/api/projects/:id/voice/:key', async (req, res) => {
    const key = z.uuid().parse(req.params.key)
    const project = await records.projects.findOne({
      _id: id.parse(req.params.id), ...scope('projects', req.user), 'voiceMessages.key': key
    }, { 'voiceMessages.$': 1 }).lean()
    const voice = project?.voiceMessages?.[0]
    must(voice, 404, 'Voice message not found.')
    res.type(voice.type).send(Buffer.isBuffer(voice.bytes) ? voice.bytes : Buffer.from(voice.bytes.value()))
  })
  app.get('/api/workflow-templates', async (req, res) => {
    must(management(req.user), 403, 'Manager access is required.')
    res.json(await WorkflowTemplate.find().sort({ title: 1 }).lean())
  })
  app.post('/api/workflow-templates', async (req, res) => {
    must(management(req.user), 403, 'Manager access is required.')
    const details = templateDetails.parse(req.body)
    await validateWorkflow(details.workflow)
    res.status(201).json(await WorkflowTemplate.create(details))
  })
  app.put('/api/workflow-templates/:id', async (req, res) => {
    must(management(req.user), 403, 'Manager access is required.')
    const { updatedAt, ...details } = templateDetails.extend({ updatedAt: z.iso.datetime() }).parse(req.body)
    await validateWorkflow(details.workflow)
    const saved = await WorkflowTemplate.findOneAndUpdate(
      { _id: id.parse(req.params.id), updatedAt }, details, { new: true }
    )
    must(saved, 409, 'This template changed. Reload and try again.')
    res.json(saved)
  })
  app.delete('/api/workflow-templates/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const { version } = z.object({ version: z.iso.datetime() }).parse(req.body)
    const result = await WorkflowTemplate.deleteOne({ _id: id.parse(req.params.id), updatedAt: version })
    must(result.deletedCount, 409, 'This template changed or was already deleted. Refresh and try again.')
    res.json({ deleted: true })
  })
  app.delete('/api/budget/:month', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const { version } = z.object({ version: z.iso.datetime() }).parse(req.body)
    const result = await Budget.deleteOne({ month: month.parse(req.params.month), updatedAt: version })
    must(result.deletedCount, 409, 'This budget changed or was already deleted. Refresh and try again.')
    res.json({ deleted: true })
  })
  app.put('/api/budget/:month', async (req, res) => {
    must(accountsAccess(req.user), 403, 'Accounts access is required.')
    const period = month.parse(req.params.month)
    const data = z.object({
      amount: money.or(z.literal(0)),
      vendorBudgets: z.array(z.object({ vendor: id, amount: money })).max(250).optional()
    }).parse(req.body)
    if (data.vendorBudgets) {
      const vendors = [...new Set(data.vendorBudgets.map(allocation => allocation.vendor))]
      must(vendors.length === data.vendorBudgets.length, 422, 'Set only one budget per vendor.')
      must(!vendors.length || await records.vendors.countDocuments({ _id: { $in: vendors } }) === vendors.length,
        422, 'One of the selected vendors no longer exists. Refresh and try again.')
    }
    must(data.amount > 0 || data.vendorBudgets?.length, 422, 'Enter a direct or vendor budget.')
    res.json(await Budget.findOneAndUpdate({ month: period }, { $set: data }, { upsert: true, new: true }))
  })
  app.get('/api/budget/:month', async (req, res) => {
    must(accountsAccess(req.user), 403, 'Accounts access is required.')
    res.json(await Budget.findOne({ month: month.parse(req.params.month) }))
  })
  app.post('/api/records/:section', async (req, res) => {
    const section = z.enum(Object.keys(sections)).parse(req.params.section)
    if (section === 'purchases') must(!management(req.user), 403, 'Only staff can submit purchase requests.')
    else must(canManage(section, req.user) || (section === 'expenses' && addsExpenses(req.user)), 403, 'Access denied.')
    // Campaign budgets belong to Accounts, so an expense from a manager cannot be linked to one.
    must(section !== 'expenses' || accountsAccess(req.user) || !req.body?.campaignId, 403, 'Accounts access is required to link a campaign.')
    const data = await recordDetails(section, req.body)
    if (data.workflow) await validateWorkflow(data.workflow)
    const status = data.workflow?.[0].label || initialStatus[section]
    const history = status ? [{ status, actor: req.user.name, actorId: req.user.id, at: new Date() }] : []
    res.status(201).json(await records[section].create({ ...data, ...(data.workflow ? { step: 0 } : {}), status, history, owner: req.user.id }))
  })
  app.delete('/api/records/:section/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Only an administrator can delete records.')
    const section = z.enum(Object.keys(sections)).parse(req.params.section)
    const recordId = id.parse(req.params.id)
    const { version } = z.object({ version: z.iso.datetime() }).parse(req.body)
    if (section === 'clients') {
      must(!await records.projects.exists({ client: recordId }), 409, 'Delete or reassign the projects linked to this client first.')
      must(!await ClientInvoice.exists({ client: recordId }), 409, 'This client has bills. Delete those first if they are not needed.')
      must(!await BillingProject.exists({ client: recordId }), 409, 'Delete this client’s projects in Invoices & quotations first.')
      must(!await BillingProfile.exists({ clients: recordId }), 409, 'Remove this client from its billing details in Billing settings first.')
      must(!await Shoot.exists({ clients: recordId, status: 'Planned' }), 409, 'Cancel or change this client’s planned shoots first.')
      must(!await ClientRequest.exists({ client: recordId, status: 'Pending' }), 409, 'Approve or decline this client’s task requests first.')
      must(!await User.exists({ client: recordId, role: 'client', deletedAt: null }), 409, 'Delete this client’s login in Users & roles first.')
    }
    if (section === 'bills') must(!await records.bills.exists({ _id: recordId, payout: { $type: 'string' } }), 409, 'This bill belongs to an approved camera payment, so it cannot be deleted.')
    if (section === 'vendors') {
      must(!await records.vendors.exists({ _id: recordId, user: { $type: 'string' } }), 409, 'This vendor is a camera person in Shoots. Their payments depend on it.')
      must(!await records.bills.exists({ vendor: recordId }), 409, 'Delete or reassign the bills linked to this vendor first.')
    }
    const result = await records[section].deleteOne({ _id: recordId, updatedAt: version })
    must(result.deletedCount, 409, 'This record changed or was already deleted. Refresh and try again.')
    // Frees the client's connected accounts for another client.
    if (section === 'clients') await Promise.all([ClientSocial.deleteOne({ client: recordId }), FixedWork.deleteMany({ client: recordId }), ClientContract.deleteOne({ client: recordId }), SocialInvite.deleteMany({ client: recordId })])
    res.json({ deleted: true })
  })
  app.patch('/api/records/:section/:id', async (req, res) => {
    const section = z.enum(Object.keys(sections)).parse(req.params.section)
    must(canRead(section, req.user), 403, 'Access denied.')
    const filter = { _id: id.parse(req.params.id), ...scope(section, req.user) }
    const model = records[section]
    const current = await model.findOne(filter)
    must(current, 404, 'Record not found.')
    let update
    let content = []
    let release = false
    if (section === 'bills' && Object.hasOwn(req.body || {}, 'payment')) {
      const { payment, version } = z.object({ payment: paymentDetails, version: z.iso.datetime() }).parse(req.body)
      const balance = billBalance(current)
      must(balance > 0, 409, 'This bill is already paid.')
      must(payment.amount <= balance, 422, 'Payment exceeds the outstanding balance.')
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
      must(payment.date <= today && (!current.invoiceDate || payment.date >= current.invoiceDate), 422,
        'Enter a payment date between the invoice date and today.')
      filter.updatedAt = version
      filter.status = current.status
      const status = payment.amount === balance ? 'Paid' : 'Unpaid'
      update = {
        $set: status === 'Paid' ? { status, paidOn: payment.date } : { status },
        $push: {
          payments: { ...payment, actor: req.user.name, actorId: req.user.id },
          history: { status: status === 'Paid' ? status : 'Partially paid', action: 'Payment recorded',
            actor: req.user.name, actorId: req.user.id, at: new Date() }
        }
      }
    } else if (section === 'projects' && req.body?.startWork === true) {
      const { version } = z.object({ version: z.iso.datetime() }).parse(req.body)
      must(projectOwner(current) === req.user.id, 403, 'Only the current step owner can start work.')
      must(current.status !== 'Complete' && !current.stepStartedAt, 409, 'This step has already started or finished.')
      filter.updatedAt = version
      filter.status = current.status
      filter.stepStartedAt = null
      const now = new Date()
      update = {
        $set: { stepStartedAt: now },
        $push: { history: { status: current.status, action: 'Started working', actor: req.user.name, actorId: req.user.id, at: now } }
      }
    } else if (section === 'projects' && req.body?.submitContribution === true) {
      const { step, version, substageId } = z.object({
        step: z.number().int().nonnegative(), version: z.iso.datetime(), substageId: z.uuid().optional()
      }).parse(req.body)
      must(step === current.step, 409, 'This stage changed. Refresh the project and try again.')
      const contribution = current.workflow?.[step]?.contributors?.find(person =>
        person.assignee === req.user.id && (person.substageId || '') === (substageId || ''))
      must(contribution, 403, 'Only the assignee can submit this substage.')
      must(!contributorSubmitted(current, contribution), 409, 'This substage was already submitted.')
      filter.updatedAt = version
      filter.step = step
      const submission = handoffHistory(req, filter, current.status)
      Object.assign(submission.history, { contributionStep: step, contributionId: substageId, action: contribution.title ? 'Submitted ' + contribution.title : 'Submitted assigned work' })
      update = { $set: { stepStartedAt: current.stepStartedAt || new Date() }, $push: submission }
      content = handoffContent({ project: current.toObject(), user: req.user, body: req.body, attachments: submission.history.attachments, part: contribution.title })
    } else if (section === 'projects' && current.workflow?.length && req.body?.handoff === true) {
      const { step, version } = z.object({ step: z.number().int().nonnegative(), version: z.iso.datetime() }).parse(req.body)
      const active = current.workflow[current.step]
      must(active?.assignee === req.user.id, 403,
        'Only the current step owner can pass this project.')
      must(step === current.step, 409, 'The stage changed. Reload the project and try again.')
      must((active.contributors || []).every(person => contributorSubmitted(current, person)),
        409, 'Wait for everyone assigned to this stage to submit their work.')
      const next = step + 1
      if (current.workflow[next]) await validateWorkflow([current.workflow[next]])
      const status = current.workflow[next]?.label || 'Complete'
      filter.updatedAt = version
      filter.step = step
      update = {
        $set: { step: next, status, stepStartedAt: null },
        $push: handoffHistory(req, filter, status, active.label, current.workflow[next]?.assignee)
      }
      content = handoffContent({ project: current.toObject(), user: req.user, body: req.body, attachments: update.$push.history.attachments })
      release = releasesContent(current.toObject())
    } else if (Object.hasOwn(req.body || {}, 'status')) {
      const { status } = z.object({ status: z.string() }).parse(req.body)
      let decisionFields = {}
      let action
      let projectHistory
      if (section === 'projects') {
        must(!current.workflow?.length, 409, 'Use the current workflow to pass this project.')
        const { version } = z.object({ version: z.iso.datetime().optional() }).parse(req.body)
        filter.updatedAt = version || current.updatedAt
        const step = stages.indexOf(current.status)
        const isOwner = current[assignments[step]] === req.user.id
        const next = step === 0 && !current.editor ? 'Manager review' : stages[step + 1]
        const forward = step >= 0 && step < stages.length - 1 && status === next
        const returnToEdit = current.status === 'Manager review' && status === (current.editor ? 'Editing' : 'Production')
        must(isOwner, 403, 'Only the current step owner can move this project.')
        must(forward || (management(req.user) && returnToEdit), 409, 'This handoff is no longer available.')
        const recipient = current[assignments[stages.indexOf(status)]]
        if (recipient) await validateWorkflow([{ assignee: recipient }])
        projectHistory = handoffHistory(req, filter, status, current.status, recipient)
        decisionFields.stepStartedAt = null
        if (forward) {
          content = handoffContent({ project: current.toObject(), user: req.user, body: req.body, attachments: projectHistory.history.attachments })
          release = releasesContent(current.toObject())
        }
      } else if (section === 'purchases') {
        must(administrator(req.user), 403, 'Only an administrator can decide purchase requests.')
        const decision = purchaseDecision.parse(req.body)
        must(['Pending', 'Approved', 'Declined'].includes(current.status), 409, 'This request cannot be reviewed.')
        must(current.status === 'Pending' || decision.version, 409, 'Refresh the request before updating the decision.')
        filter.updatedAt = decision.version || current.updatedAt
        const expectedReceipt = decision.status === 'Approved' ? decision.expectedReceipt : ''
        const hasTime = expectedReceipt?.includes('T')
        decisionFields = {
          decisionNote: decision.decisionNote,
          expectedReceiptDate: expectedReceipt && !hasTime ? expectedReceipt : null,
          expectedReceiptAt: hasTime ? new Date(expectedReceipt + ':00+05:30') : null
        }
        if (current.status === status) action = 'Decision updated'
      } else if (section === 'bills') {
        must(accountsAccess(req.user), 403, 'Accounts access is required.')
        must(current.status === 'Unpaid' && status === 'Paid', 409, 'This bill has already been marked paid.')
        must(!current.payments?.length, 409, 'Record a payment for the remaining balance.')
        filter.updatedAt = current.updatedAt
      } else {
        must(false, 422, 'This record has no status workflow.')
      }
      filter.status = current.status
      if (section === 'projects' && !management(req.user)) filter[assignments[stages.indexOf(current.status)]] = req.user.id
      update = { $set: { status, ...decisionFields, ...(section === 'bills' ? { paidOn: new Date().toISOString() } : {}) },
        $push: projectHistory || { history: { status, action, actor: req.user.name, actorId: req.user.id, at: new Date() } } }
    } else {
      if (section === 'purchases') {
        must(!management(req.user) && current.owner === req.user.id, 403, 'Only the staff member who submitted this request can edit it.')
      } else must(canManage(section, req.user), 403, 'Access denied.')
      const data = await recordDetails(section, req.body, current)
      if (section === 'projects') {
        const { version } = z.object({ version: z.iso.datetime().optional() }).parse(req.body)
        if (version) filter.updatedAt = version
        if (data.workflow) {
          const previous = current.workflow
          const index = previous?.length ? current.step : 0
          if (previous?.length) {
            const finished = index >= previous.length
            must((finished ? data.workflow.length === previous.length : data.workflow.length > index) &&
              previous.slice(0, index).every((stage, position) =>
                stage.label === data.workflow[position]?.label && stage.assignee === data.workflow[position]?.assignee &&
                (stage.instructions || '') === data.workflow[position]?.instructions &&
                (stage.contributors || []).length === data.workflow[position]?.contributors.length &&
                (stage.contributors || []).every((person, row) => {
                  const saved = data.workflow[position].contributors[row]
                  return person.assignee === saved.assignee && (person.instructions || '') === saved.instructions &&
                    person.substageId === saved.substageId && person.title === saved.title
                })),
            409, 'Keep completed steps in their original order.')
            if (!finished && current.history?.some(entry => entry.contributionStep === index)) {
              must(previous[index].label === data.workflow[index].label, 409, 'Keep the current stage in place once teammates have submitted.')
            }
          } else {
            must(current.status !== 'Complete', 409, 'This project is complete.')
          }
          await validateWorkflow(data.workflow.slice(index))
          data.step = index
          data.status = data.workflow[index]?.label || 'Complete'
          if (projectOwner(current) !== projectOwner(data)) data.stepStartedAt = null
        } else {
          must(!current.workflow?.length, 422, 'Provide the project workflow.')
          if (projectOwner(current) !== data[assignments[stages.indexOf(current.status)]]) data.stepStartedAt = null
        }
      }
      if (['purchases', 'bills'].includes(section)) {
        must(current.status === initialStatus[section], 409, 'This record is finalized.')
        filter.status = current.status
      }
      if (section === 'bills') {
        const { version } = z.object({ version: z.iso.datetime().optional() }).parse(req.body)
        filter.updatedAt = version || current.updatedAt
        must(!current.payout || (data.vendor === current.vendor && data.title === current.title && data.amount === current.amount), 409, 'The vendor, reference and amount come from an approved camera payment.')
        if (current.payments?.length) {
          must(data.vendor === current.vendor && data.title === current.title, 409, 'The vendor and invoice reference are fixed once a payment is recorded.')
          must(data.amount > billPaid(current), 422, 'The invoice total must exceed the amount already paid.')
          must(!data.invoiceDate || current.payments.every(payment => payment.date >= data.invoiceDate), 422,
            'The invoice date must be on or before recorded payments.')
        }
      }
      filter.updatedAt ??= current.updatedAt
      update = { $set: data }
    }
    const saved = section === 'projects'
      ? await saveWithContent({ model, filter, update, project: current.toObject(), items: content, release, reviewer: req.user })
      : await model.findOneAndUpdate(filter, update, { new: true, runValidators: true })
    must(saved, 409, filter['voiceMessages.19']
      ? 'The project changed or reached its voice message limit. Refresh and try again, or send the written update alone.'
      : 'This record changed. Reload and try again.')
    res.json(saved)
  })

}
