import { must } from './access.js'
import { itemClients } from '../../shared/content-calendar.js'
import { canRemoveCalendarItem, canScheduleCalendarItem, canClaimCalendarItem, canReleaseCalendarItem, canEditCalendarItem, canMarkCalendarDestination, canPlanPosting, canReviewCalendarItem, canReadCalendarItem, canSubmitCalendarItem, hasCalendarItemGrant } from './content-calendar-policy.js'

export function calendarMonthBounds(month) {
    must(typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month), 400, 'Invalid calendar month.')
    return { from: `${month}-01`, through: `${month}-31` }
}

export function calendarSummary(item) {
    return { id: String(item._id), version: item.__v, title: item.title, date: item.date ?? null, clientId: item.clientId, description: item.description || '', isSet: Boolean(item.isSet), awaitingApproval: Boolean(item.awaitingApproval), saved: Boolean(item.saved), source: item.source ? { type: item.source.type, id: item.source.id, title: item.source.title } : undefined, review: item.review ? { state: item.review.state, comment: item.review.comment || '', name: item.review.name, at: item.review.at, approvals: (item.review.approvals || []).map(({ role, name, at }) => ({ role, name, at })) } : undefined, reviewLog: (item.reviewLog || []).map(({ action, name, comment, at }) => ({ action, name, comment, at })), createdAt: item.createdAt, updatedAt: item.updatedAt, kind: item.kind, projectId: item.projectId, ready: item.ready, createdBy: item.createdBy, socialManagerIds: item.socialManagerIds, destinations: item.destinations.map(({ clientId, platform, status, history }) => { const posted = status === 'posted' ? history?.at(-1) : undefined; return { clientId, platform, status, ...(posted ? { postedBy: posted.actorId, postedAt: posted.at } : {}) } }), locked: item.destinations.some(value => value.status === 'posted' || value.history?.length > 0), attachments: item.attachments.map(({ name, fileId }, index) => ({ name, index, ...(fileId ? {} : { link: true }) })) }
    }

async function readableItems(user, items, { loadProjects, loadClientScope }) {
    const ids = [...new Set(items.filter(item => item.projectId).map(item => String(item.projectId)))]
    const projects = await loadProjects(ids)
    const byId = new Map(projects.map(project => [String(project._id), project]))
    const scope = await loadClientScope(user)
    const inScope = item => { const clients = itemClients(item); return scope instanceof Set && clients.length > 0 && clients.every(value => scope.has(value)) }
    return items.filter(item => canReadCalendarItem(user, item, byId.get(String(item.projectId))) && (hasCalendarItemGrant(user, item) || inScope(item))).map(item => {
        const project = byId.get(String(item.projectId))
        return {
            ...calendarSummary(item),
            canEdit: canEditCalendarItem(user, item, project), canSubmit: canSubmitCalendarItem(user, item, project),
            canPublish: canPlanPosting(user, item, project), canReview: canReviewCalendarItem(user, item, project), canApprove: canReviewCalendarItem(user, item, project) && !item.review.approvals?.some(entry => entry.role === user.role),
            canMark: canMarkCalendarDestination(user, item, project), canClaim: canClaimCalendarItem(user, item, project),
            canRelease: canReleaseCalendarItem(user, item, project), canSchedule: canScheduleCalendarItem(user, item, project),
            canRemove: canRemoveCalendarItem(user, item, project)
        }
    })
}

export async function readCalendarMonth(user, month, { loadItems, ...loaders }) {
    const bounds = calendarMonthBounds(month)
    const items = await loadItems(bounds)
    return readableItems(user, items.filter(item => item.date >= bounds.from && item.date <= bounds.through), loaders)
}

// Content that has been handed over but does not have a posting date yet.
export async function readCalendarBox(user, { loadItems, ...loaders }) {
    const items = await loadItems()
    return readableItems(user, items.filter(item => !item.date), loaders)
}

export async function readCalendarSource(user, { loadItems, ...loaders }) {
    return readableItems(user, await loadItems(), loaders)
}
