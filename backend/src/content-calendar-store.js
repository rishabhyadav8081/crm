import { z } from 'zod'
import { must } from './access.js'
import { itemClients } from '../../shared/content-calendar.js'
import { canReadCalendarItem, canRemoveCalendarItem, canSubmitCalendarItem, hasCalendarItemGrant } from './content-calendar-policy.js'
import { newReview } from '../../shared/work.js'
import { boxProjectId, boxTaskId, createBoxItem, scheduleCalendarItem, checkCalendarUpload, claimCalendarItem, removeCalendarFile, assertCalendarVersion, createCalendarItem, editCalendarItem, assignCalendarSocialManagers, setCalendarReady, markCalendarDestination } from './content-calendar-service.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const ids = z.array(id).max(100)
const receipt = doc => ({ id: String(doc._id), version: doc.__v })

// Dependencies are server-side models and loaders, never request-supplied objects.
// Item must use optimisticConcurrency so save() is an atomic version check.
export function createCalendarStore({ Item, Project, Task, clientScope, socialCandidates }) {
    const projectFor = async projectId => { const project = await Project.findById(id.parse(projectId)); must(project, 404, 'Project not found.'); return project }
    const linkedProject = projectId => projectId ? projectFor(projectId) : null
    const run = async (itemId, version, buildPatch) => { const doc = await Item.findById(id.parse(itemId)); must(doc, 404, 'Calendar item not found.'); const project = await linkedProject(doc.projectId); const snapshot = doc.toObject(); assertCalendarVersion(snapshot, version); const patch = await buildPatch(snapshot, project); doc.set(patch); try { await doc.save() } catch (error) { if (error.name === 'VersionError') must(false, 409, 'Calendar item changed. Reload and retry.'); throw error } return receipt(doc) }
    const inScope = async (user, item) => { const scope = await clientScope(user); const clients = itemClients(item); must(scope instanceof Set && clients.length > 0 && clients.every(value => scope.has(value)), 403, 'Client is not available.') }
    const load = async itemId => { const doc = await Item.findById(id.parse(itemId)); must(doc, 404, 'Calendar item not found.'); return { item: doc.toObject(), project: await linkedProject(doc.projectId) } }
    const checkUpload = async (user, itemId) => { const { item, project } = await load(itemId); checkCalendarUpload(user, item, project); await inScope(user, item); return item }
    return {
        checkUpload,
        // The file is already in Drive, so retry if another change was saved at the same moment.
        attach: async (user, itemId, attachment) => { for (let attempt = 0; ; attempt++) { const item = await checkUpload(user, itemId); if (item.attachments.some(file => attachment.fileId ? file.fileId === attachment.fileId : file.url === attachment.url)) return { id: String(item._id), version: item.__v }; try { return await run(itemId, item.__v, async current => ({ attachments: [...current.attachments, attachment] })) } catch (error) { if (error.status !== 409 || attempt === 4) throw error } } },
        detach: async (user, itemId, version, index) => run(itemId, version, async (item, project) => { await inScope(user, item); return { attachments: removeCalendarFile(index, user, item, project) } }),
        file: async (user, itemId, index) => { const { item, project } = await load(itemId); must(canReadCalendarItem(user, item, project), 404, 'File not found.'); if (!hasCalendarItemGrant(user, item)) await inScope(user, item); const file = item.attachments[index]; must(file, 404, 'File not found.'); return file },
        remove: async (user, itemId, version) => { const { item, project } = await load(itemId); must(canRemoveCalendarItem(user, item, project), 403, 'Only an administrator can delete this content.'); const result = await Item.deleteOne({ _id: id.parse(itemId), __v: version }); must(result.deletedCount, 409, 'Calendar item changed. Reload and retry.') },
        createInBox: async (user, body) => { const taskId = boxTaskId(body); const task = taskId ? await Task.findById(taskId).lean() : null; return receipt(await Item.create(createBoxItem(body, user, await clientScope(user), task, await linkedProject(boxProjectId(body))))) },
        // Safe to repeat if the browser did not receive the first confirmation.
        finishBoxUpload: async (user, itemId) => { const { item, project } = await load(itemId); if (item.ready && canSubmitCalendarItem(user, item, project)) return { id: String(item._id), version: item.__v }; const saved = await run(itemId, item.__v, async (current, loaded) => { await inScope(user, current); return { ready: setCalendarReady(true, user, current, loaded), review: newReview() } }); return { ...saved, finished: item } },
        schedule: async (user, itemId, version, body) => run(itemId, version, async (item, project) => { await inScope(user, item); return scheduleCalendarItem(body, user, item, project) }),
        create: async (user, body) => { const project = await linkedProject(body?.projectId); const scope = await clientScope(user); const data = createCalendarItem(body, user, project, scope); const doc = await Item.create(data); return receipt(doc) },
        edit: async (user, itemId, version, body) => run(itemId, version, async (item, project) => { const scope = await clientScope(user); must(scope instanceof Set && itemClients(item).every(value => scope.has(value)), 403, 'Client is not available.'); return editCalendarItem(body, user, item, project, scope) }),
        claim: async (user, itemId, version, claimed) => run(itemId, version, async (item, project) => ({ socialManagerIds: claimCalendarItem(claimed, user, item, project) })),
        assign: async (user, itemId, version, values) => run(itemId, version, async (item, project) => { const parsed = ids.parse(values); const candidates = await socialCandidates(parsed); return { socialManagerIds: assignCalendarSocialManagers(parsed, user, item, project, candidates) } }),
        ready: async (user, itemId, version, value) => run(itemId, version, async (item, project) => { await inScope(user, item); return { ready: setCalendarReady(value, user, item, project), ...(value ? { awaitingApproval: false, saved: undefined, ...(item.ready ? {} : { review: newReview() }) } : { review: undefined }) } }),
        post: async (user, itemId, version, body, now) => run(itemId, version, async (item, project) => ({ destinations: markCalendarDestination(body, user, item, project, now) }))
    }
}
