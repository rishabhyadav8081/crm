import { must } from './access.js'
import { canClaimCalendarItem, canReleaseCalendarItem, canEditCalendarItem, canMarkCalendarDestination, canReadCalendarItem, canSubmitCalendarItem, hasCalendarItemGrant } from './content-calendar-policy.js'

export function calendarMonthBounds(month) {
    must(typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month), 400, 'Invalid calendar month.')
    return { from: `${month}-01`, through: `${month}-31` }
}

export function calendarSummary(item) {
    return { id: String(item._id), version: item.__v, title: item.title, date: item.date, kind: item.kind, projectId: item.projectId, ready: item.ready, createdBy: item.createdBy, socialManagerIds: item.socialManagerIds, destinations: item.destinations.map(({ clientId, platform, status, history }) => { const posted = status === 'posted' ? history?.at(-1) : undefined; return { clientId, platform, status, ...(posted ? { postedBy: posted.actorId, postedAt: posted.at } : {}) } }), locked: item.destinations.some(value => value.status === 'posted' || value.history?.length > 0), attachments: item.attachments.map(({ name, fileId }, index) => ({ name, index, ...(fileId ? {} : { link: true }) })) }
    }

    export async function readCalendarMonth(user, month, { loadItems, loadProjects, loadClientScope }) {
        const bounds = calendarMonthBounds(month)
        const items = await loadItems(bounds)
        const inMonth = items.filter(item => item.date >= bounds.from && item.date <= bounds.through)
        const ids = [...new Set(inMonth.filter(item => item.projectId).map(item => String(item.projectId)))]
        const projects = await loadProjects(ids)
        const byId = new Map(projects.map(project => [String(project._id), project]))
        const scope = await loadClientScope(user)
        return inMonth.filter(item => canReadCalendarItem(user, item, byId.get(String(item.projectId))) && (hasCalendarItemGrant(user, item) || (scope instanceof Set && Array.isArray(item.destinations) && item.destinations.length > 0 && item.destinations.every(destination => scope.has(String(destination.clientId)))))).map(item => { const project = byId.get(String(item.projectId)); return { ...calendarSummary(item), canEdit: canEditCalendarItem(user, item, project), canSubmit: canSubmitCalendarItem(user, item, project), canMark: canMarkCalendarDestination(user, item, project), canClaim: canClaimCalendarItem(user, item, project), canRelease: canReleaseCalendarItem(user, item, project) } })
    }