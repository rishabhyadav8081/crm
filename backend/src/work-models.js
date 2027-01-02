import mongoose from 'mongoose'

const { Schema } = mongoose
const timestamps = { timestamps: true }
const approval = { _id: false, role: String, by: String, name: String, at: Date }

// Work a client gets every month, such as 12 creatives. `made` counts the tasks created in `month`.
export const FixedWork = mongoose.model('FixedWork', new Schema({
  client: String, kind: String, name: String, quantity: Number, setOf: Number, assignee: String, time: String, active: Boolean,
  // One task for the whole month, due on `dueDay`, instead of one task for each creative.
  together: Boolean, dueDay: Number,
  startMonth: String, month: String, made: Number, owner: String
}, timestamps))
// Whether posts and payments need a manager and an admin, or one of them.
export const WorkSettings = mongoose.model('WorkSettings', new Schema({ key: { type: String, unique: true }, posts: String, payouts: String }, timestamps))

const shootSchema = new Schema({
  title: String, clients: [String], date: String, time: String, endTime: String, location: String, notes: String, owner: String,
  status: { type: String, enum: ['Planned', 'Done', 'Cancelled'], default: 'Planned' },
  crew: [{ _id: false, user: String, people: Number }],
  pay: { type: [{ _id: false, user: String, people: Number, amount: Number }], default: undefined }, doneAt: Date,
  history: [{ _id: false, action: String, note: String, by: String, name: String, at: Date }]
}, { ...timestamps, optimisticConcurrency: true })
shootSchema.index({ date: 1 })
shootSchema.index({ 'crew.user': 1, date: 1 })
export const Shoot = mongoose.model('Shoot', shootSchema)

const folderSchema = new Schema({
  title: String, createdBy: String, createdByName: String, shoot: String, driveId: String,
  files: [{ _id: false, name: String, url: String, fileId: String, uploadedBy: String, uploadedAt: Date }]
}, timestamps)
folderSchema.index({ createdBy: 1, createdAt: -1 })
export const MediaFolder = mongoose.model('MediaFolder', folderSchema)

// A camera person's request for money they earned. It becomes a vendor bill once it is approved.
const payoutSchema = new Schema({
  number: { type: String, unique: true }, user: String, name: String, vendor: String, amount: Number, date: String, bill: String,
  status: { type: String, enum: ['Pending', 'Approved', 'Declined'], default: 'Pending' }, approvals: [approval], comment: String, decidedByName: String
}, { ...timestamps, optimisticConcurrency: true })
payoutSchema.index({ user: 1, createdAt: -1 })
export const Payout = mongoose.model('Payout', payoutSchema)
// A client's signed contract. Every upload is kept, and the newest one is in force.
export const ClientContract = mongoose.model('ClientContract', new Schema({ client: { type: String, unique: true }, start: String, end: String,
  files: [{ name: String, url: String, fileId: String, at: Date, by: String, byName: String }] }, timestamps))
// Someone asking to pass their work to another person. A manager or an admin decides.
const transferSchema = new Schema({
  type: { type: String, enum: ['task', 'project'] }, ref: String, title: String, client: String, step: Number, part: String, stage: String,
  from: String, fromName: String, to: String, toName: String, note: String,
  status: { type: String, enum: ['Pending', 'Approved', 'Declined', 'Cancelled'], default: 'Pending' }, decidedBy: String, decidedByName: String, decidedAt: Date, comment: String
}, timestamps)
transferSchema.index({ status: 1, createdAt: -1 })
// One open request for each piece of work, even when the button is pressed twice.
transferSchema.index({ ref: 1, from: 1, part: 1 }, { unique: true, partialFilterExpression: { status: 'Pending' } })
export const Transfer = mongoose.model('Transfer', transferSchema)
export const Counter = mongoose.model('Counter', new Schema({ key: { type: String, unique: true }, value: Number }))

export const workModels = [FixedWork, WorkSettings, Shoot, MediaFolder, Payout, Counter, ClientContract, Transfer]
