import mongoose from 'mongoose'
import { roles, sections } from '../../shared/workspace.js'
import { CalendarItem, MonthlyTarget } from './content-calendar-model.js'

const { Schema } = mongoose
const timestamps = { timestamps: true }
const userSchema = new Schema({
  // Someone without an email has their username in both fields. A username never contains @, so the two cannot be confused.
  name: String, email: { type: String, unique: true }, username: { type: String, index: { unique: true, partialFilterExpression: { username: { $type: 'string' } } } }, password: { type: String, select: false },
  role: { type: String, enum: roles, default: 'staff' },
  specialty: String, jobRoles: [String], access: [{ type: String, enum: roles }], duties: [String], client: String, phone: String, bio: String, avatarVersion: String, avatar: { type: Buffer, select: false }, active: { type: Boolean, default: true }, deletedAt: Date
}, timestamps)
export const User = mongoose.model('User', userSchema)
// A role such as Video Editor. Its access and work are copied to each person who has it.
export const JobRole = mongoose.model('JobRole', new Schema({
  name: String, key: { type: String, unique: true }, access: { type: String, enum: roles }, duty: String
}, timestamps))
export const Session = mongoose.model('Session', new Schema({
  token: { type: String, unique: true }, user: Schema.Types.ObjectId,
  expires: { type: Date, expires: 0 }
}))
const workflowStep = new Schema({
  label: String, assignee: String, instructions: String,
  contributors: { type: [{ _id: false, assignee: String, instructions: String, substageId: String, title: String }], default: undefined }
}, { _id: false })
const voiceMessage = new Schema({ key: String, type: String, bytes: Buffer }, { _id: false })
const models = {}
for (const [section, { fields }] of Object.entries(sections)) {
  const schema = new Schema({
    ...Object.fromEntries(fields.map(([key, , type]) => [key, type === 'money' ? Number : String])),
    owner: String, status: String, paidOn: String,
    ...(['expenses', 'bills'].includes(section) ? {
      campaignAllocations: { type: [{ _id: false, resourceId: String, resource: String, quantity: Number, amount: Number }], default: undefined },
      campaignId: String, campaignResourceId: String, campaignQuantity: Number, campaignResource: String,
      ...(section === 'bills' ? { campaign: String, payout: String } : {})
    } : {}),
    // A camera person who is paid per shoot has a vendor record linked to their login.
    ...(section === 'vendors' ? { user: String, perShoot: Boolean, moneyVersion: Number } : {}),
    ...(section === 'clients' ? { loginAt: Date } : {}),
    ...(section === 'bills' ? { payments: { type: [new Schema({
      amount: Number, date: String, method: String, reference: String, actor: String, actorId: String
    })], default: undefined } } : {}),
    ...(section === 'purchases' ? { expectedReceiptAt: Date, expectedReceiptDate: String, decisionNote: String } : {}),
    ...(section === 'projects' ? {
      workflow: { type: [workflowStep], default: undefined }, step: Number, stepStartedAt: Date,
      voiceMessages: { type: [voiceMessage], select: false, default: undefined }
    } : {}),
    history: [{ _id: false, status: String, action: String, note: String, contributionStep: Number, contributionId: String, fromStep: String, recipient: String, transferred: Boolean, voiceKey: String, attachments: { type: [{ _id: false, name: String, url: String }], default: undefined }, actor: String, actorId: String, at: Date }]
  }, timestamps)
  schema.index({ createdAt: -1 })
  if (section === 'vendors') schema.index({ user: 1 }, { unique: true, partialFilterExpression: { user: { $type: 'string' } } })
  models[section] = mongoose.model(section, schema)
}
export const records = models
export const WorkflowTemplate = mongoose.model('WorkflowTemplate', new Schema({
  title: { type: String, unique: true }, workflow: [workflowStep]
}, timestamps))

const taskSchema = new Schema({
  title: String, description: String, deadline: String, client: String, request: String, owner: String,
  assignees: [String], status: String, revision: { type: Number, default: 0 },
  time: String, kind: String, priority: Boolean, rank: Number, project: String, media: { type: [String], default: undefined },
  // `rework` is work that was sent back with a comment. `submittedAt` is the first time it was handed in, for on-time counts.
  rework: Boolean, sentBack: Number, submittedAt: Date, completedAt: Date,
  timers: { type: [{ _id: false, user: String, ms: Number, startedAt: Date }], default: undefined },
  fixedKey: String,
  // A combined task: how many creatives or sets it stands for, and how many of their files were sent and approved.
  quantity: Number, setOf: Number, sent: Number, approved: Number,
  activity: [{ kind: String, text: String, actor: String, actorName: String, at: Date }]
}, timestamps)
taskSchema.index({ assignees: 1, createdAt: -1 })
// Fixed monthly work is created once, even when two servers do it at the same moment.
taskSchema.index({ fixedKey: 1 }, { unique: true, partialFilterExpression: { fixedKey: { $type: 'string' } } })
export const Task = mongoose.model('Task', taskSchema)

// Work a client asked for. It becomes a task only when a manager approves it.
const requestSchema = new Schema({
  client: String, title: String, description: String, neededBy: String, createdBy: String, createdByName: String,
  status: { type: String, enum: ['Pending', 'Approved', 'Declined'], default: 'Pending' },
  reason: String, task: String, decidedBy: String, decidedAt: Date
}, timestamps)
requestSchema.index({ client: 1, createdAt: -1 })
requestSchema.index({ status: 1, createdAt: -1 })
export const ClientRequest = mongoose.model('ClientRequest', requestSchema)

const partyFields = { _id: false, name: String, address: String, gstin: String }
const companyFields = { ...partyFields, email: String, website: String }
const itemFields = [{ _id: false, description: String, hsn: String, quantity: Number, rate: Number }]

// The company a client is billed through. Several clients can share one, such as two projects of the same group.
const billingProfileSchema = new Schema({
  clients: { type: [String], unique: true }, billTo: partyFields, shipTo: Boolean, placeOfSupply: String, termsDays: Number,
  subject: String, poNumber: String, items: itemFields, discount: Number, taxRate: Number, monthly: Boolean,
  // Automatic bills start from `autoFrom`. `lastAuto` is the last month that was handled, so a deleted bill is not created again.
  auto: Boolean, billDay: Number, autoFrom: String, autoBy: String, lastAuto: String, autoProblem: String
}, timestamps)
export const BillingProfile = mongoose.model('BillingProfile', billingProfileSchema)
// Our own details and the bank account printed on invoices. They are kept here because the code is public.
export const BillingSettings = mongoose.model('BillingSettings', new Schema({ key: { type: String, unique: true }, company: companyFields, notes: String, quotationNotes: String }, timestamps))

// Money a client owes us. Vendor bills are kept separately in records.bills. `date` is the due date in both.
const clientInvoiceSchema = new Schema({
  client: String, project: String, fromQuotation: Boolean, number: { type: String, unique: true }, title: String, amount: Number, invoiceDate: String, date: String, notes: String, owner: String,
  // What was printed on the invoice. Later changes to a company's details never change an invoice that was already sent.
  seller: { type: companyFields, default: undefined }, billTo: { type: partyFields, default: undefined }, shipTo: Boolean, placeOfSupply: String,
  subject: String, poNumber: String, items: { type: itemFields, default: undefined }, discount: Number, taxRate: Number,
  payments: [{ amount: Number, date: String, method: String, reference: String, actor: String, actorId: String }],
  reminders: [{ message: String, at: Date, actor: String, actorId: String, emailed: Boolean }]
}, timestamps)
clientInvoiceSchema.index({ client: 1, date: -1 })
clientInvoiceSchema.index({ project: 1 })
export const ClientInvoice = mongoose.model('ClientInvoice', clientInvoiceSchema)

// A price offered before the work is agreed. `client` is empty for someone new, and `invoice` is set once it becomes an invoice.
const quotationSchema = new Schema({
  client: String, project: String, number: { type: String, unique: true }, title: String, amount: Number, date: String, validUntil: String, phone: String,
  status: { type: String, enum: ['Draft', 'Sent', 'Accepted', 'Declined'] }, invoice: String, seller: companyFields, billTo: partyFields, shipTo: Boolean,
  placeOfSupply: String, subject: String, poNumber: String, items: itemFields, discount: Number, taxRate: Number, notes: String, owner: String
}, timestamps)
quotationSchema.index({ project: 1 })
export const Quotation = mongoose.model('Quotation', quotationSchema)

// Groups the invoices and quotations of one event or job. Production projects with stages are kept in records.projects.
const billingProjectSchema = new Schema({ title: String, client: String, date: String, notes: String, owner: String }, timestamps)
export const BillingProject = mongoose.model('BillingProject', billingProjectSchema)

// Remembers which project a file was uploaded for, so a pasted link can never pass as one of our uploads.
export const DriveUpload = mongoose.model('DriveUpload', new Schema({
  fileId: { type: String, unique: true }, target: String, owner: String
}, timestamps))

export const Budget = mongoose.model('Budget', new Schema({
  month: { type: String, unique: true }, amount: Number,
  vendorBudgets: { type: [{ _id: false, vendor: String, amount: Number }], default: undefined }
}, timestamps))
const alertSchema = new Schema({
  title: { type: String, required: true },
  description: { type: String, required: true },
  author: { type: String, required: true },
  authorName: String,
  assignee: { type: String, required: true },
  assigneeName: String,
  status: { type: String, enum: ['open', 'resolved'], default: 'open' },
  acknowledgedAt: Date,
  resolvedAt: Date,
  resolvedBy: String,
  commentCount: { type: Number, default: 0 },
  comments: [{ text: String, author: String, authorName: String, at: Date }]
}, timestamps)
alertSchema.index({ createdAt: -1 })
export const Alert = mongoose.model('Alert', alertSchema)

export async function connect(uri) {
  if (!uri) throw new Error('Set MONGODB_URI in backend/.env.')
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000
  })
  await Promise.all([User, JobRole, Session, Budget, Alert, WorkflowTemplate, Task, ClientRequest, ClientInvoice, BillingProfile, BillingSettings, Quotation, BillingProject, DriveUpload, CalendarItem, MonthlyTarget, ...Object.values(records)].map(model => model.init()))
  await Promise.all((await import('./work-models.js')).workModels.map(model => model.init()))
  await Promise.all((await import('./social-models.js')).socialModels.map(model => model.init()))
  // Several people can now have Accounts, so remove the old one-person rule from existing databases.
  await User.collection.dropIndex('single_account_manager').catch(error => { if (error.codeName !== 'IndexNotFound') throw error })
  return mongoose.connection.name
}

export const CampaignPlan = mongoose.model('CampaignPlan', new Schema({
  title: String, project: String, date: String, notes: String,
  lines: [{ _id: false, resourceId: String, resource: String, category: String, quantity: Number, rate: Number, actual: Number }]
}, timestamps))
