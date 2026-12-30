import { assignments } from '../../shared/workspace.js'
import { contentApproved } from '../../shared/work.js'
import { isScriptWriter, isSocialManager, itemClients } from '../../shared/content-calendar.js'

const live = user => Boolean(user?.id && user.active !== false)
const manages = user => live(user) && ['admin', 'manager'].includes(user.role)
const staff = user => live(user) && user.role === 'staff' && !isScriptWriter(user)
const sameProject = (item, project) => Boolean(item?.projectId && project?._id && String(item.projectId) === String(project._id))
// Content can be planned for a client without a project. A project that is set must still be loaded and match.
const available = (item, project) => Boolean(item) && (item.projectId ? sameProject(item, project) : true)
const social = user => (staff(user) || manages(user)) && user.role !== 'admin' && isSocialManager(user)
const ownGeneral = (user, item) => !item.projectId && staff(user) && item.createdBy === user.id
// Content shared with another client is left out, because its title and files may name them.
const ownClient = (user, item) => live(user) && user.role === 'client' && Boolean(user.client) && item.ready === true && contentApproved(item) && Boolean(item.date) && itemClients(item).length === 1 && itemClients(item)[0] === user.client
const heldBy = item => Array.isArray(item?.socialManagerIds) ? item.socialManagerIds : []

// Project and user must come from the server, not request fields.
export function projectMember(user, project) {
    if (!staff(user) || !project) return false
    return assignments.some(key => project[key] === user.id) || (project.workflow || []).some(step => step.assignee === user.id || (step.contributors || []).some(person => person.assignee === user.id))
}

export const canCreateCalendarItem = (user, project) => Boolean(project?._id) && (manages(user) || projectMember(user, project))
export const canCreateGeneralItem = user => manages(user) || staff(user)
// Every social media manager sees ready content, so anyone on the social team can take it.
export const hasCalendarItemGrant = (user, item) => manages(user) || (item?.ready === true && social(user))
export const canReadCalendarItem = (user, item, project) => available(item, project) && (hasCalendarItemGrant(user, item) || ownClient(user, item) || ownGeneral(user, item) || projectMember(user, project))
export const canEditCalendarItem = (user, item, project) => available(item, project) && (manages(user) || ownGeneral(user, item) || (item.createdBy === user.id && projectMember(user, project)))
// Anyone working on the project can supply the finished file, even when a manager planned the item.
export const canSubmitCalendarItem = (user, item, project) => available(item, project) && (manages(user) || ownGeneral(user, item) || projectMember(user, project))
// Once someone has taken an item, only they or management can record posting. This prevents double posting.
export const canPlanPosting = (user, item, project) => available(item, project) && item.ready === true && (manages(user) || (social(user) && (!heldBy(item).length || heldBy(item).includes(user.id))))
// Nothing is posted before it is approved.
export const canMarkCalendarDestination = (user, item, project) => canPlanPosting(user, item, project) && contentApproved(item)
export const canReviewCalendarItem = (user, item, project) => available(item, project) && manages(user) && item.ready === true && item.review?.state === 'waiting'
export const canClaimCalendarItem = (user, item, project) => available(item, project) && item.ready === true && social(user) && !heldBy(item).length
export const canReleaseCalendarItem = (user, item, project) => available(item, project) && social(user) && heldBy(item).includes(user.id)
// Social media managers choose the date and caption. People who planned dated content can still move it.
export const canScheduleCalendarItem = (user, item, project) => available(item, project) && (manages(user) || canPlanPosting(user, item, project) || (Boolean(item.date) && canEditCalendarItem(user, item, project)))
// Creators can take back something they dropped by mistake until it has a date.
export const canRemoveCalendarItem = (user, item, project) => available(item, project) && ((live(user) && user.role === 'admin') || (!item.date && (ownGeneral(user, item) || (item.createdBy === user.id && projectMember(user, project))) && !heldBy(item).length && !item.destinations.some(value => value.history?.length)))
