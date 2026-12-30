import { z } from 'zod'
import { awaitsApproval, cleanFileName, isContentMaker, isReviewStage, isShootStage, previewType, stagePlan } from '../../shared/content-calendar.js'
import { isApproved, newReview } from '../../shared/work.js'
import { workSettings } from './work-settings.js'
import { CalendarItem } from './content-calendar-model.js'
import { DriveUpload } from './db.js'

const boxChoice = z.object({ contentBox: z.object({ send: z.boolean(), isSet: z.boolean() }).optional() })
const driveId = url => url.match(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/)?.[1]

function kindOf(files, specialty) {
  const types = files.map(file => previewType(file.name))
  if (types.includes('video')) return 'video'
  if (types.includes('image')) return 'graphic'
  return /design|graphic/i.test(specialty) ? 'graphic' : /edit/i.test(specialty) ? 'video' : 'other'
}

// Turns an editor's or designer's project submission into content for the social media team.
export function handoffContent({ project, user, body, attachments = [], part }) {
  const { labels, step } = stagePlan(project)
  const choice = boxChoice.parse(body).contentBox || { send: true, isSet: false }
  if (!['staff', 'manager'].includes(user.role) || !isContentMaker(user) || !choice.send || !attachments.length || isShootStage(labels[step])) return []
  const waiting = awaitsApproval(project)
  const groups = choice.isSet && attachments.length > 1 ? [attachments] : attachments.map(file => [file])
  const base = project.title + (part ? ' - ' + part : '')
  return groups.map(files => ({
    title: (groups.length > 1 ? base.slice(0, 100) + ' - ' + cleanFileName(files[0].name) : base).slice(0, 160).trim(),
    clientId: project.client, kind: kindOf(files, user.specialty), isSet: files.length > 1, date: null,
    createdBy: user.id, socialManagerIds: [], destinations: [], ready: !waiting, awaitingApproval: waiting, ...(waiting ? {} : { review: newReview() }),
    source: { type: 'project', id: String(project._id), title: project.title, step },
    attachments: files.map(file => ({ ...file, uploadedBy: user.id, uploadedAt: new Date() }))
  }))
}

// True when this move finishes the last review, so waiting content can be released.
export const releasesContent = project => {
  const { labels, step } = stagePlan(project)
  return isReviewStage(labels[step]) && !awaitsApproval(project)
}

// Saves the project and its content together, so files are never handed over without reaching the box.
export async function saveWithContent({ model, filter, update, project, items, release, reviewer }) {
  const options = { new: true, runValidators: true }
  const source = { 'source.type': 'project', 'source.id': String(project._id) }
  const pending = release && await CalendarItem.exists({ ...source, awaitingApproval: true })
  if (!items.length && !pending) return model.findOneAndUpdate(filter, update, options)

  // Only files uploaded through this project can be previewed with the team's Drive connection.
  const ids = items.flatMap(item => item.attachments.map(file => driveId(file.url))).filter(Boolean)
  const known = new Set((await DriveUpload.find({ fileId: { $in: ids }, target: 'project:' + project._id }).select('fileId').lean()).map(file => file.fileId))
  for (const file of items.flatMap(item => item.attachments)) {
    if (known.has(driveId(file.url))) file.fileId = driveId(file.url)
  }
  // The person who passes the project review has looked at this work, so it counts as their approval.
  const approvals = pending && reviewer && ['admin', 'manager'].includes(reviewer.role) ? [{ role: reviewer.role, by: reviewer.id, name: reviewer.name, at: new Date() }] : []
  const review = pending && { ...newReview(), approvals, state: isApproved(approvals, (await workSettings()).posts) ? 'approved' : 'waiting' }
  let saved
  await model.db.transaction(async session => {
    saved = await model.findOneAndUpdate(filter, update, { ...options, session })
    if (!saved) return
    if (items.length) {
      // Work that was returned for changes is replaced by the new submission.
      if (!project.workflow?.length) {
        await CalendarItem.deleteMany({ ...source, 'source.step': items[0].source.step, createdBy: items[0].createdBy, awaitingApproval: true }, { session })
      }
      await CalendarItem.create(items, { session, ordered: true })
    }
    if (pending) {
      await CalendarItem.updateMany({ ...source, awaitingApproval: true, 'attachments.0': { $exists: true } },
        { $set: { awaitingApproval: false, ready: true, review }, $inc: { __v: 1 } }, { session })
    }
  })
  return saved
}
