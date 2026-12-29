import { assignments } from '../../shared/workspace.js'
import { isSocialManager } from '../../shared/content-calendar.js'

const live = user => Boolean(user?.id && user.active !== false)
const manages = user => live(user) && ['admin', 'manager'].includes(user.role)
const staff = user => live(user) && user.role === 'staff'
const sameProject = (item, project) => Boolean(item?.projectId && project?._id && String(item.projectId) === String(project._id))
const assignedSocial = (user, item) => staff(user) && isSocialManager(user.specialty) && Array.isArray(item?.socialManagerIds) && item.socialManagerIds.includes(user.id)

// Project and user must come from the server, not request fields.
export function projectMember(user, project) {
    if (!staff(user) || !project) return false
    return assignments.some(key => project[key] === user.id) || (project.workflow || []).some(step => step.assignee === user.id || (step.contributors || []).some(person => person.assignee === user.id))
}

export const canCreateCalendarItem = (user, project) => Boolean(project?._id) && (manages(user) || projectMember(user, project))
export const canReadCalendarItem = (user, item, project) => sameProject(item, project) && (manages(user) || projectMember(user, project) || (item.ready === true && assignedSocial(user, item)))
export const canEditCalendarItem = (user, item, project) => sameProject(item, project) && (manages(user) || (item.createdBy === user.id && projectMember(user, project)))
// Anyone working on the project can supply the finished file, even when a manager planned the item.
export const canSubmitCalendarItem = (user, item, project) => sameProject(item, project) && (manages(user) || projectMember(user, project))
export const canMarkCalendarDestination = (user, item, project) => sameProject(item, project) && item.ready === true && (manages(user) || assignedSocial(user, item))

// Management or an explicitly assigned social manager receives item-wide access.
export const hasCalendarItemGrant = (user, item) => manages(user) || (item?.ready === true && assignedSocial(user, item))
