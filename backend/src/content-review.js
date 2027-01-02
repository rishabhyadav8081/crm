import { z } from 'zod'
import { isApproved, missingApproval } from '../../shared/work.js'
import { management, must } from './access.js'
import { CalendarItem } from './content-calendar-model.js'
import { SocialPost } from './social-models.js'
import { countTaskFiles, taskApproved, taskSentBack } from './tasks.js'
import { workSettings } from './work-settings.js'

const reviewInput = z.discriminatedUnion('decision', [
  z.object({ version: z.number().int().nonnegative(), decision: z.literal('approve') }).strict(),
  z.object({ version: z.number().int().nonnegative(), decision: z.literal('reject'), comment: z.string().trim().min(3, 'Write what needs to change.').max(2000) }).strict()
])
// A task is complete once everything that was sent from it is approved.
export async function finishApproval(item, user) {
  if (item.source?.type !== 'task') return
  const open = await CalendarItem.exists({ 'source.type': 'task', 'source.id': item.source.id, $or: [{ ready: false }, { 'review.state': { $in: ['waiting', 'rejected'] } }] })
  if (!open) await taskApproved(item.source.id, user)
  else await countTaskFiles(item.source.id)
}
export async function reviewContent(user, itemId, body) {
  must(management(user), 403, 'Only a manager or an admin can approve posts.')
  const data = reviewInput.parse(body)
  const item = await CalendarItem.findById(z.string().regex(/^[a-f\d]{24}$/).parse(itemId))
  must(item, 404, 'This content no longer exists.')
  must(item.__v === data.version, 409, 'This content changed. Look at it again before you decide.')
  must(item.ready && item.review, 409, 'This content is not waiting for approval.')
  const entry = { role: user.role, by: user.id, name: user.name, at: new Date() }
  if (data.decision === 'approve') {
    must(item.review.state === 'waiting', 409, 'This content is not waiting for approval.')
    const { posts } = await workSettings()
    must(!item.review.approvals.some(value => value.role === user.role), 409, 'Already approved by ' + (user.role === 'admin' ? 'an admin' : 'a manager') + '. Still needed: ' + missingApproval(item.review.approvals, posts).join(' and ') + '.')
    item.review.approvals.push(entry)
    if (isApproved(item.review.approvals, posts)) item.review.state = 'approved'
  } else {
    must(!item.destinations.some(value => value.status === 'posted') && !await SocialPost.exists({ item: itemId, state: { $in: ['working', 'check', 'published'] } }), 409, 'This content is already posted or is going out now.')
    item.set('review', { state: 'rejected', approvals: [], comment: data.comment, name: user.name, at: new Date() })
    // The creator can change the files and send it again.
    item.ready = false
  }
  item.reviewLog = [...item.reviewLog || [], { ...entry, action: data.decision === 'approve' ? 'Approved' : 'Sent back', comment: data.comment || '' }]
  try { await item.save() } catch (error) { if (error.name === 'VersionError') must(false, 409, 'This content changed. Look at it again before you decide.'); throw error }
  const saved = item.toObject()
  if (saved.review.state === 'approved') await finishApproval(saved, user)
  if (data.decision === 'reject' && saved.source?.type === 'task') await taskSentBack(saved.source.id, user, saved.title, data.comment)
  return { id: String(item._id), version: item.__v, state: saved.review.state }
}
