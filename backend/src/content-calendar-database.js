import { assignments } from '../../shared/workspace.js'
import { isSocialManager } from '../../shared/content-calendar.js'
import { must } from './access.js'
import { calendarClientScope, calendarMemberProjects } from './content-calendar-scope.js'
import { calendarMonthBounds, readCalendarMonth } from './content-calendar-reader.js'
import { createCalendarStore } from './content-calendar-store.js'
import { createCalendarTargets } from './content-calendar-targets.js'

const fields = `client workflow ${assignments.join(' ')}`
const maxMonthItems = 5000

// Models and the authenticated user must be supplied by the server.
export function createCalendarDatabase({ Item, Project, Client, User, Target }) {
    const store = createCalendarStore({ Item, Project, clientScope: user => calendarClientScope(user, { Project, Client }), socialCandidates: ids => User.find({ _id: { $in: ids } }).select('_id active deletedAt role specialty').lean() })
    const readMonth = async (user, month) => {
        must(user?.id && user.active && !user.deletedAt, 401, 'Sign in with an active account to continue.')
        calendarMonthBounds(month)
        const management = ['admin', 'manager'].includes(user.role)
        if (!management && user.role !== 'staff') return []
        const members = management ? [] : await calendarMemberProjects(user, Project)
        const alternatives = management ? [] : [{ createdBy: user.id, projectId: null }]
        if (members.length) alternatives.push({ projectId: { $in: members.map(project => String(project._id)) } })
        if (user.role === 'staff' && isSocialManager(user.specialty)) alternatives.push({ ready: true })
        const loadItems = async ({ from, through }) => { const query = { date: { $gte: from, $lte: through } }; if (!management) query.$or = alternatives; const rows = await Item.find(query).sort({ date: 1, _id: 1 }).limit(maxMonthItems + 1).lean(); must(rows.length <= maxMonthItems, 413, 'Too many calendar items in this month.'); return rows }
        const loadProjects = ids => ids.length ? Project.find({ _id: { $in: ids } }).select(fields).lean() : []
        return readCalendarMonth(user, month, { loadItems, loadProjects, loadClientScope: () => calendarClientScope(user, { Project, Client }) })
    }
    return { store, readMonth, targets: createCalendarTargets({ Target, Client, Item }) }
}
