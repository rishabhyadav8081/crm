import { must } from './access.js'
import { monthlyClientProgress } from '../../shared/content-calendar.js'
const limit = 5000
const validId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value)
const validMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
const management = user => user?.id && user.active && !user.deletedAt && ['admin', 'manager'].includes(user.role)
const summary = target => target ? { clientId: target.clientId, month: target.month, video: target.video, graphic: target.graphic, version: target.__v } : null
// Unmounted. Only management can read full-client aggregates or write targets.
export function createCalendarTargets({ Target, Client, Item }) {
    const scope = async (user, clientId, month) => { must(management(user), 403, 'Management access required.'); must(validId(clientId) && validMonth(month), 400, 'Invalid client or month.'); clientId = clientId.toLowerCase(); must(await Client.exists({ _id: clientId }), 404, 'Client not found.'); return clientId }
    const read = async (user, clientId, month) => { clientId = await scope(user, clientId, month); const target = await Target.findOne({ clientId, month }).lean(); if (!target) return { target: null, progress: null }; const items = await Item.find({ date: { $gte: month + '-01', $lte: month + '-31' }, 'destinations.clientId': clientId }).select('date kind ready destinations.clientId destinations.status').limit(limit + 1).lean(); must(items.length <= limit, 413, 'Too many calendar items for this month.'); return { target: summary(target), progress: monthlyClientProgress(items, clientId, month, target) } }
    const write = async (user, clientId, month, input) => { clientId = await scope(user, clientId, month); must(input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).sort().join(',') === 'expectedVersion,graphic,video' && ['video', 'graphic'].every(key => Number.isInteger(input[key]) && input[key] >= 0 && input[key] <= 10000) && (input.expectedVersion === null || (Number.isInteger(input.expectedVersion) && input.expectedVersion >= 0)), 400, 'Invalid target input.'); let target; if (input.expectedVersion === null) { try { target = await Target.create({ clientId, month, video: input.video, graphic: input.graphic }) } catch (error) { if (error.code === 11000) must(false, 409, 'Target changed; reload.'); throw error } } else { target = await Target.findOneAndUpdate({ clientId, month, __v: input.expectedVersion }, { $set: { video: input.video, graphic: input.graphic }, $inc: { __v: 1 } }, { new: true, runValidators: true }).lean(); must(target, 409, 'Target changed; reload.') } return summary(target) }
    return { read, write }
    }
