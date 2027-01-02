import mongoose from 'mongoose'
import { isDriveLink } from '../../shared/drive-links.js'
import { hasDuplicateDestinations } from '../../shared/content-calendar.js'

const { Schema } = mongoose
const id = () => ({ type: String, required: true, match: /^[a-f\d]{24}$/ })
const day = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00.000Z')) && new Date(value + 'T00:00:00.000Z').toISOString().slice(0, 10) === value
const attachment = new Schema({ name: { type: String, required: true, trim: true, maxlength: 255 }, url: { type: String, required: true, validate: isDriveLink }, fileId: { type: String, match: /^[\w-]+$/ }, uploadedBy: String, uploadedAt: Date }, { _id: false })
const change = new Schema({ status: { type: String, enum: ['pending', 'posted'], required: true }, actorId: id(), at: { type: Date, required: true } }, { _id: false })
const destination = new Schema({ clientId: id(), platform: { type: String, required: true, trim: true, maxlength: 80 }, status: { type: String, enum: ['pending', 'posted'], default: 'pending' }, history: { type: [change], default: [] } }, { _id: false })

// Save whole documents with optimistic concurrency; query updates must enforce the same invariants.
export const calendarItemSchema = new Schema({
    title: { type: String, required: true, trim: true, maxlength: 160 },
    // Content without a date is waiting in the box.
    date: { type: String, default: null, validate: value => value === null || day(value) },
    description: { type: String, trim: true, maxlength: 5000, default: '' },
    // The client of box content, before platforms are chosen.
    clientId: { type: String, match: /^[a-f\d]{24}$/ },
    // A set is several posts for one client that are always posted together.
    isSet: { type: Boolean, default: false },
    kind: { type: String, required: true, enum: ['video', 'graphic', 'other'] },
    // Optional: content can be added for a client without a project.
    projectId: { type: String, match: /^[a-f\d]{24}$/ },
    createdBy: { ...id(), immutable: true },
    socialManagerIds: { type: [String], default: [], validate: values => values.length <= 100 && values.every(value => /^[a-f\d]{24}$/.test(value)) },
    attachments: { type: [attachment], default: [], validate: values => values.length <= 50 },
    ready: { type: Boolean, default: false, validate: function (value) { return !value || this.attachments.length > 0 } },
    // Files sent by an editor before a review stage. They become ready when the review passes.
    awaitingApproval: { type: Boolean, default: false },
    // Extra work kept for a later task of this client. It is not sent for approval until someone uses it.
    saved: { type: Boolean, default: undefined },
    // Decided by a manager and an admin after the files are ready. Content that was ready before approvals existed has none.
    review: { type: new Schema({ state: { type: String, enum: ['waiting', 'approved', 'rejected'], required: true }, approvals: [{ _id: false, role: String, by: String, name: String, at: Date }], comment: String, name: String, at: Date }, { _id: false }), default: undefined },
    reviewLog: { type: [{ _id: false, action: String, role: String, by: String, name: String, comment: String, at: Date }], default: undefined },
    // Where the content came from. The title is kept so it still reads well if the project or task is deleted.
    source: { type: new Schema({ type: { type: String, enum: ['project', 'task'], required: true }, id: id(), title: String, step: Number }, { _id: false }), default: undefined },
    destinations: { type: [destination], required: true, validate: function (values) { return (values.length > 0 || (!this.date && Boolean(this.clientId))) && values.length <= 100 && !hasDuplicateDestinations(values) && (this.ready || values.every(value => value.status !== 'posted')) } }
}, { timestamps: true, optimisticConcurrency: true })
calendarItemSchema.index({ date: 1, projectId: 1 })
calendarItemSchema.index({ 'source.id': 1 })
calendarItemSchema.index({ createdBy: 1, updatedAt: -1 })
calendarItemSchema.index({ 'review.state': 1 })
calendarItemSchema.index({ socialManagerIds: 1, date: 1 })

export const monthlyTargetSchema = new Schema({ clientId: id(), month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ }, video: { type: Number, required: true, min: 0, max: 10000, validate: Number.isInteger }, graphic: { type: Number, required: true, min: 0, max: 10000, validate: Number.isInteger } }, { timestamps: true, optimisticConcurrency: true })
monthlyTargetSchema.index({ clientId: 1, month: 1 }, { unique: true })
export const CalendarItem = mongoose.models.CalendarItem || mongoose.model('CalendarItem', calendarItemSchema)
export const MonthlyTarget = mongoose.models.MonthlyTarget || mongoose.model('MonthlyTarget', monthlyTargetSchema)

