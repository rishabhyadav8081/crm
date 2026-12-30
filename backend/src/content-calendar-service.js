import { z } from 'zod'
import { hasDuplicateDestinations, destinationKey, isContentMaker, isSocialManager, itemClients, maxContentFiles, updatePostingStatus } from '../../shared/content-calendar.js'
import { must } from './access.js'
import { canClaimCalendarItem, canCreateCalendarItem, canCreateGeneralItem, canReleaseCalendarItem, canScheduleCalendarItem, canEditCalendarItem, canMarkCalendarDestination, canSubmitCalendarItem } from './content-calendar-policy.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const destination = z.object({ clientId: id, platform: z.string().trim().min(1).max(80) }).strict()
const caption = z.string().trim().max(5000)
const fields = z.object({ title: z.string().trim().min(1).max(160), date: z.iso.date(), kind: z.enum(['video', 'graphic', 'other']), destinations: z.array(destination).min(1).max(100), description: caption.optional() }).strict()
const createInput = fields.extend({ projectId: id.optional() }).strict()
const boxFields = z.object({ title: z.string().trim().min(1).max(160), clientId: id, kind: z.enum(['video', 'graphic', 'other']), description: caption.default('') }).strict()
const boxInput = boxFields.extend({ isSet: z.boolean().default(false), taskId: id.optional(), projectId: id.optional() }).strict()
const scheduleInput = z.object({ date: z.iso.date().nullable(), description: caption.optional(), platforms: z.array(z.string().trim().min(1).max(80)).min(1).max(20).optional() }).strict()
const postingInput = z.object({ clientId: id, platform: z.string().trim().min(1).max(80), status: z.enum(['pending', 'posted']) }).strict()
const management = user => Boolean(user?.id && user.active !== false && ['admin', 'manager'].includes(user.role))

// Projects, clients, users and the current item must be loaded on the server.
function checkedDestinations(values, allowedClientIds) { must(allowedClientIds instanceof Set && values.every(value => allowedClientIds.has(value.clientId)), 403, 'Client is not available.'); must(!hasDuplicateDestinations(values), 422, 'Duplicate client and platform.'); return values }
export function assertCalendarVersion(item, version) { must(Number.isInteger(version) && version >= 0 && item.__v === version, 409, 'Calendar item changed. Reload and retry.') }
export function createCalendarItem(body, user, project, allowedClientIds) { const data = createInput.parse(body); must(data.projectId ? canCreateCalendarItem(user, project) && String(project._id) === data.projectId : canCreateGeneralItem(user), 403, 'Project is not available.'); checkedDestinations(data.destinations, allowedClientIds); return { ...data, createdBy: user.id, socialManagerIds: [], attachments: [], ready: false, destinations: data.destinations.map(value => ({ ...value, status: 'pending', history: [] })) } }
export function editCalendarItem(body, user, item, project, allowedClientIds) { must(canEditCalendarItem(user, item, project), 403, 'Cannot edit this item.'); if (!item.date) return editBoxItem(body, item, allowedClientIds); const data = fields.parse(body); must(!item.destinations.some(value => value.status === 'posted' || value.history?.length) || (data.title === item.title && data.date === item.date && data.kind === item.kind), 409, 'Content with posting history cannot be changed.'); checkedDestinations(data.destinations, allowedClientIds); const keys = new Set(data.destinations.map(destinationKey)); must(item.destinations.every(value => keys.has(destinationKey(value)) || (value.status === 'pending' && !value.history?.length)), 409, 'A destination with posting history cannot be removed.'); return { ...data, destinations: data.destinations.map(value => item.destinations.find(old => destinationKey(old) === destinationKey(value)) || { ...value, status: 'pending', history: [] }) } }
export function assignCalendarSocialManagers(ids, user, item, project, candidates) { const parsed = z.array(id).max(100).parse(ids); must(management(user) && (!item.projectId || item.projectId === String(project?._id)), 403, 'Management access required.'); must(new Set(parsed).size === parsed.length && parsed.every(value => candidates.some(person => String(person._id) === value && person.active && !person.deletedAt && ['staff', 'manager'].includes(person.role) && isSocialManager(person))), 422, 'Select active social media managers.'); return parsed }
export function setCalendarReady(ready, user, item, project) { must(canSubmitCalendarItem(user, item, project), 403, 'Cannot change this item.'); must(typeof ready === 'boolean', 422, 'Invalid readiness.'); must(!ready || !item.awaitingApproval || management(user), 403, 'This content becomes ready when its project review is approved.'); must(!ready || item.attachments?.length > 0, 422, 'Attach a file first.'); must(ready || item.destinations.every(value => value.status !== 'posted'), 409, 'Correct posted destinations first.'); return ready }
export function markCalendarDestination(body, user, item, project, now) { must(canMarkCalendarDestination(user, item, project), 403, 'Cannot mark this item.'); const data = postingInput.parse(body); must(item.destinations.some(value => destinationKey(value) === destinationKey(data)), 404, 'This destination is no longer planned.'); return updatePostingStatus(item.destinations, data, data.status, user.id, now, item.ready) }
export function checkCalendarUpload(user, item, project) {
    must(canSubmitCalendarItem(user, item, project), 403, 'Only people working on this project can add files.')
    must(!item.ready, 409, 'Move this content back to preparing before changing its files.')
    must((item.attachments || []).length < maxContentFiles, 409, 'Attach up to ' + maxContentFiles + ' files per item.')
}
export function removeCalendarFile(index, user, item, project) {
    must(canSubmitCalendarItem(user, item, project), 403, 'Only people working on this project can remove files.')
    must(!item.ready, 409, 'Move this content back to preparing before changing its files.')
    must(item.attachments?.[index], 404, 'File not found.')
    return item.attachments.filter((_file, position) => position !== index)
}
export function claimCalendarItem(claimed, user, item, project) {
    must(typeof claimed === 'boolean', 422, 'Invalid choice.')
    if (!claimed) {
        must(canReleaseCalendarItem(user, item, project), 409, 'You have not taken this content.')
        return item.socialManagerIds.filter(value => value !== user.id)
    }
    must(!item.socialManagerIds?.length, 409, 'Someone has already taken this content.')
    must(canClaimCalendarItem(user, item, project), 403, 'Only a social media manager can take ready content.')
    return [user.id]
}
const hasHistory = value => value.status === 'posted' || value.history?.length > 0
export const boxTaskId = body => boxInput.parse(body).taskId
export const boxProjectId = body => boxInput.parse(body).projectId
export function createBoxItem(body, user, allowedClientIds, task, project) {
    const { taskId, projectId, ...data } = boxInput.parse(body)
    must(!taskId || !projectId, 422, 'Choose a task or a project, not both.')
    if (projectId) {
        must(canCreateCalendarItem(user, project) && String(project._id) === projectId, 403, 'Project is not available.')
        must(project.client === data.clientId, 422, 'This project belongs to another client.')
        data.projectId = projectId
    }
    if (taskId) {
        must(task && String(task._id) === taskId && (management(user) || (task.assignees.includes(user.id) && isContentMaker(user))), 403,
            'Only the editor or designer assigned to this task can send its files.')
        must(!task.client || task.client === data.clientId, 422, 'Use the client chosen for this task.')
        data.source = { type: 'task', id: taskId, title: task.title }
    }
    must(canCreateGeneralItem(user), 403, 'You cannot add content to the box.')
    must(allowedClientIds.has(data.clientId), 403, 'Client is not available.')
    return { ...data, date: null, createdBy: user.id, socialManagerIds: [], attachments: [], ready: false, destinations: [] }
}
function editBoxItem(body, item, allowedClientIds) {
    const data = boxFields.parse(body)
    must(allowedClientIds.has(data.clientId), 403, 'Client is not available.')
    // Platforms belong to a client, so choose them again when the client changes.
    const keep = item.destinations.every(value => value.clientId === data.clientId)
    must(keep || !item.destinations.some(hasHistory), 409, 'Content with posting history cannot be changed.')
    return { ...data, destinations: keep ? item.destinations : [] }
}
// A set is one item, so all of its posts move to the date together.
export function scheduleCalendarItem(body, user, item, project) {
    must(canScheduleCalendarItem(user, item, project), 403, 'Only a social media manager or manager can schedule this content.')
    const data = scheduleInput.parse(body)
    must(data.date === item.date || !item.destinations.some(hasHistory), 409, 'Content with posting history cannot be moved.')
    const clients = itemClients(item)
    let destinations = item.destinations
    if (data.platforms) {
        must(clients.length === 1, 422, 'Edit the details to change platforms for several clients.')
        const chosen = data.platforms.map(platform => ({ clientId: clients[0], platform }))
        must(!hasDuplicateDestinations(chosen), 422, 'Duplicate client and platform.')
        const keys = new Set(chosen.map(destinationKey))
        must(destinations.every(value => keys.has(destinationKey(value)) || !hasHistory(value)), 409, 'A destination with posting history cannot be removed.')
        destinations = chosen.map(value => item.destinations.find(old => destinationKey(old) === destinationKey(value)) || { ...value, status: 'pending', history: [] })
    }
    must(!data.date || destinations.length > 0, 422, 'Choose at least one platform.')
    return { date: data.date, clientId: clients[0], destinations, ...(data.description === undefined ? {} : { description: data.description }) }
}
