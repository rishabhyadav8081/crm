import { assignments } from '../../shared/workspace.js'
import { isSocialManager } from '../../shared/content-calendar.js'
import { must } from './access.js'
import { calendarClientScope, calendarMemberProjects } from './content-calendar-scope.js'
import { calendarMonthBounds, readCalendarBox, readCalendarMonth, readCalendarSource } from './content-calendar-reader.js'
import { createCalendarStore } from './content-calendar-store.js'
import { createCalendarTargets } from './content-calendar-targets.js'

const fields = `client workflow ${assignments.join(' ')}`
const maxItems = 5000

// Models and the authenticated user must be supplied by the server.
export function createCalendarDatabase({ Item, Task, Project, Client, User, Target }) {
    const store = createCalendarStore({ Item, Task, Project, clientScope: user => calendarClientScope(user, { Project, Client }), socialCandidates: ids => User.find({ _id: { $in: ids } }).select('_id active deletedAt role specialty duties').lean() })
    const loadProjects = ids => ids.length ? Project.find({ _id: { $in: ids } }).select(fields).lean() : []
    const loadClientScope = user => calendarClientScope(user, { Project, Client })
    // Management has no extra filter. Returns null for people who cannot use the calendar.
    async function visibleTo(user) {
        must(user?.id && user.active && !user.deletedAt, 401, 'Sign in with an active account to continue.')
        if (['admin', 'manager'].includes(user.role)) return {}
        // Clients only see their own content, and only once it is ready and has a date.
        if (user.role === 'client') return user.client ? { ready: true, $or: [{ review: null }, { 'review.state': 'approved' }], 'destinations.clientId': user.client, destinations: { $not: { $elemMatch: { clientId: { $ne: user.client } } } } } : null
        if (user.role !== 'staff') return null
        const alternatives = [{ createdBy: user.id, projectId: null }]
        const members = await calendarMemberProjects(user, Project)
        if (members.length) alternatives.push({ projectId: { $in: members.map(project => String(project._id)) } })
        if (isSocialManager(user)) alternatives.push({ ready: true })
        return { $or: alternatives }
    }
    const find = async (query, sort, message) => { const rows = await Item.find(query).sort(sort).limit(maxItems + 1).lean(); must(rows.length <= maxItems, 413, message); return rows }
    const readMonth = async (user, month) => {
        const visible = await visibleTo(user)
        calendarMonthBounds(month)
        if (!visible) return []
        const loadItems = ({ from, through }) => find({ date: { $gte: from, $lte: through }, ...visible }, { date: 1, _id: 1 }, 'Too many calendar items in this month.')
        return readCalendarMonth(user, month, { loadItems, loadProjects, loadClientScope })
    }
    const readBox = async user => {
        const visible = user?.role === 'client' ? null : await visibleTo(user)
        if (!visible) return []
        return readCalendarBox(user, { loadItems: () => find({ date: null, saved: { $ne: true }, ...visible }, { createdAt: -1, _id: -1 }, 'Too much content is waiting in the box.'), loadProjects, loadClientScope })
    }
    const readSource = async (user, type, id) => {
        const visible = await visibleTo(user)
        if (!visible) return []
        return readCalendarSource(user, { loadItems: () => find({ 'source.type': type, 'source.id': id, ...visible }, { createdAt: -1, _id: -1 }, 'Too much content.'), loadProjects, loadClientScope })
    }
    // Extra work of one client that is waiting for a task. Staff see their own.
    const readSaved = async (user, client) => {
        const visible = user?.role === 'client' ? null : await visibleTo(user)
        if (!visible) return []
        return readCalendarSource(user, { loadItems: () => Item.find({ $and: [visible, { saved: true, ready: false, 'attachments.0': { $exists: true } }, client ? { clientId: client } : {}] }).sort({ createdAt: 1, _id: 1 }).limit(300).lean(), loadProjects, loadClientScope })
    }
    // Everything people dropped, newest first. Staff see their own, and the social team also sees what others finished.
    const readDropped = async (user, { person, state }) => {
        const visible = user?.role === 'client' ? null : await visibleTo(user)
        if (!visible) return []
        const states = { saved: { saved: true }, waiting: { ready: true, 'review.state': 'waiting' }, rejected: { 'review.state': 'rejected' }, approved: { ready: true, $or: [{ review: null }, { 'review.state': 'approved' }] } }
        const query = { $and: [visible, { attachments: { $ne: [] } }, person ? { createdBy: person } : {}, states[state] || {}] }
        return readCalendarSource(user, { loadItems: () => Item.find(query).sort({ updatedAt: -1, _id: -1 }).limit(200).lean(), loadProjects, loadClientScope })
    }
    // Newest first, one page at a time. One extra row shows whether there is more.
    const readGallery = async (user, page, size) => {
        const visible = user?.role === 'client' ? await visibleTo(user) : null
        if (!visible) return { items: [], more: false }
        const rows = await Item.find({ date: { $ne: null }, ...visible }).sort({ date: -1, _id: -1 }).skip(page * size).limit(size + 1).lean()
        return { items: await readCalendarSource(user, { loadItems: () => rows.slice(0, size), loadProjects, loadClientScope }), more: rows.length > size }
    }
    return { store, readMonth, readBox, readSource, readGallery, readDropped, readSaved, targets: createCalendarTargets({ Target, Client, Item }) }
}
