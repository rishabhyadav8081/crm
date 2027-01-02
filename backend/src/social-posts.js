import { z } from 'zod'
import { itemClients, updatePostingStatus } from '../../shared/content-calendar.js'
import { autoPlatforms, fitsPlatform, isVideo, postProblem, postTime, providerOf } from '../../shared/social.js'
import { must } from './access.js'
import { CalendarItem } from './content-calendar-model.js'
import { previewType } from '../../shared/content-calendar.js'
import { contentApproved } from '../../shared/work.js'
import { canPlanPosting } from './content-calendar-policy.js'
import { records } from './db.js'
import { ClientSocial, SocialAccount, SocialApp, SocialImage, SocialPost } from './social-models.js'
import { publishers, freshToken, SocialError } from './social-platforms.js'
import { seal, unseal } from './social-secrets.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const words = max => z.string().trim().max(max).default('')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time.')
export const publishInput = z.object({
  version: z.number().int().nonnegative(), date: z.iso.date(), now: z.boolean().default(false),
  platforms: z.array(z.string().trim().min(1).max(80)).min(1, 'Choose at least one platform.').max(20), auto: z.array(z.enum(autoPlatforms)).default([]),
  posts: z.array(z.object({ files: z.array(z.number().int().min(0).max(49)).min(1).max(50), title: words(160), text: words(5000), time, thumbnail: id.or(z.literal('')).default(''),
    video: z.object({ item: id, index: z.number().int().min(0).max(49), fileId: z.string().max(200) }).strict().nullable().default(null),
    texts: z.partialRecord(z.enum(autoPlatforms), words(5000)).default({}) })).min(1).max(50),
  options: z.object({ instagram: z.enum(['post', 'story']).default('post'), privacy: z.enum(['public', 'unlisted', 'private']).default('public'), madeForKids: z.boolean().default(false) }).prefault({})
}).strict()
const pending = ['scheduled', 'failed']
const minute = 60_000
const lateLimit = 3 * 60 * minute

export async function appFor(provider) {
  const saved = await SocialApp.findOne({ provider }).lean()
  if (saved) { const secret = unseal(saved.secret); return secret ? { clientId: saved.clientId, secret: secret.value, configId: saved.configId } : null }
  // YouTube can use the Google app that already uploads files to Drive.
  if (provider === 'google' && process.env.DRIVE_CLIENT_ID && process.env.DRIVE_CLIENT_SECRET) return { clientId: process.env.DRIVE_CLIENT_ID, secret: process.env.DRIVE_CLIENT_SECRET, shared: true }
  return null
}
// Which account each client posts from, without anything secret.
export async function connectionsFor(clients) {
  const saved = await ClientSocial.find({ client: { $in: clients } }).lean()
  const ids = saved.flatMap(entry => Object.values(entry.profiles || {}).map(profile => profile?.account).filter(Boolean))
  const accounts = new Map((await SocialAccount.find({ _id: { $in: ids } }).select('-secret').lean()).map(account => [String(account._id), account]))
  return Object.fromEntries(saved.map(entry => [entry.client, Object.fromEntries(autoPlatforms.flatMap(platform => {
    const profile = entry.profiles?.[platform], account = accounts.get(profile?.account)
    if (!profile) return []
    return [[platform, { link: profile.link || account?.url || '', connected: Boolean(account) && !account.problem, name: account?.name || '', handle: account?.handle || '', problem: account?.problem || '' }]]
  }))]))
}
const summary = post => ({ id: String(post._id), platform: post.platform, files: post.files, title: post.title, text: post.text, ownText: post.ownText, type: post.type, privacy: post.privacy, madeForKids: post.madeForKids,
  thumbnail: post.thumbnail || '', video: post.video ? { item: post.video.item, index: post.video.index, fileId: post.video.fileId, name: post.video.name, title: post.video.title } : undefined, time: post.time, at: post.at, state: post.state, error: post.error || '', note: post.note || '', url: post.url || '' })
// Videos that go out behind a creative, so the box and the picker can show where each one is used.
export async function videoUses(items) {
  const posts = await SocialPost.find({ 'video.item': { $in: items } }).select('video item at state').sort({ at: 1 }).lean()
  const titles = new Map((await CalendarItem.find({ _id: { $in: posts.map(post => post.item) } }).select('title').lean()).map(item => [String(item._id), item.title]))
  const uses = {}
  for (const post of posts) (uses[post.video.item] ||= []).push({ item: post.item, fileId: post.video.fileId, title: titles.get(post.item) || 'Deleted content', at: post.at, posted: post.state === 'published' })
  return uses
}
// The video someone chose for a creative. It has to be a finished video of the same client.
async function chosenVideo({ item, index, fileId }, client) {
  const source = await CalendarItem.findById(item).lean(), file = source?.attachments[index]
  must(file?.fileId && file.fileId === fileId && isVideo(file) && source.ready && source.review?.state !== 'rejected' && itemClients(source).join() === client, 422, 'Choose the video again. It is no longer available.')
  return { item, index, fileId, name: file.name, title: source.title }
}
// All finished videos of one client, for people who schedule posts.
export async function clientVideos(client) {
  const items = await CalendarItem.find({ ready: true, 'review.state': { $ne: 'rejected' }, $or: [{ clientId: client }, { 'destinations.clientId': client }], 'attachments.name': /\.(mp4|m4v|mov|webm)$/i }).sort({ createdAt: -1 }).limit(200).lean()
  const own = items.filter(item => itemClients(item).join() === client)
  const uses = await videoUses(own.map(item => String(item._id)))
  return own.flatMap(item => item.attachments.flatMap((file, index) => file.fileId && previewType(file.name) === 'video' ? [{ item: String(item._id), index, fileId: file.fileId, name: file.name, title: item.title, approved: contentApproved(item), addedAt: item.createdAt,
    planned: item.date || '', posted: item.destinations.some(value => value.platform === 'Instagram' && value.status === 'posted'), used: (uses[String(item._id)] || []).filter(use => use.fileId === file.fileId) }] : []))
}
export async function postsFor(items) {
  const found = {}
  for (const post of await SocialPost.find({ item: { $in: items } }).select('-progress').sort({ order: 1 }).lean()) (found[post.item] ||= []).push(summary(post))
  return found
}

async function postable(user, itemId) {
  const item = await CalendarItem.findById(id.parse(itemId)).lean()
  must(item, 404, 'Calendar item not found.')
  const project = item.projectId ? await records.projects.findById(item.projectId).lean() : null
  must(canPlanPosting(user, item, project), 403, 'Only a social media manager or manager can post this content.')
  return item
}
export async function schedulePosts(user, itemId, body, store) {
  const data = publishInput.parse(body)
  const item = await postable(user, itemId)
  must(!data.now || contentApproved(item), 409, 'This content is not approved yet. Schedule it for later, or wait for approval.')
  const clients = itemClients(item)
  must(clients.length === 1, 422, 'Content for several clients cannot be posted automatically. Mark it as posted by hand.')
  const files = data.posts.flatMap(post => post.files)
  must(files.every(index => item.attachments[index]) && new Set(files).size === files.length, 422, 'Reload this content. Its files changed.')
  must(data.auto.every(platform => data.platforms.includes(platform)), 422, 'Choose the platforms again.')
  const existing = await SocialPost.find({ item: itemId }).lean()
  must(!existing.some(post => post.state === 'working'), 409, 'A post is going out right now. Try again in a minute.')
  must(!existing.some(post => post.state === 'check'), 409, 'Check the post that needs your attention first.')
  const connections = (await connectionsFor(clients))[clients[0]] || {}
  const now = new Date()
  const created = []
  const videos = new Map()
  if (data.auto.includes('Instagram')) for (const post of data.posts) if (post.video) {
    must(data.options.instagram !== 'story', 422, 'A story has no cover. Choose Post or reel, or remove the video.')
    must(post.files.length === 1 && previewType(item.attachments[post.files[0]].name) === 'image', 422, 'Only one picture can be the cover of a video. Choose separate posts.')
    videos.set(post, await chosenVideo(post.video, clients[0]))
  }
  for (const platform of data.auto) {
    must(connections[platform]?.connected, 422, platform + ' is not connected for this client.')
    if (item.destinations.some(value => value.platform === platform && value.status === 'posted')) continue
    const out = existing.filter(post => post.platform === platform && post.state === 'published').map(post => post.files.join())
    must(out.every(value => data.posts.some(post => post.files.join() === value)), 409, 'Some of these posts are already on ' + platform + '. Keep the files arranged the same way.')
    const fitting = data.posts.filter(post => fitsPlatform(platform, post.files.map(index => item.attachments[index])))
    must(fitting.length, 422, platform + ' needs a video.')
    for (const [order, post] of data.posts.entries()) {
      if (!fitting.includes(post) || out.includes(post.files.join())) continue
      const own = post.texts[platform], text = own ?? post.text
      const type = platform === 'Instagram' ? data.options.instagram : 'post'
      const video = platform === 'Instagram' ? videos.get(post) : undefined
      const problem = postProblem(platform, { files: [...post.files.map(index => ({ name: item.attachments[index].name, link: !item.attachments[index].fileId })).filter(file => !video || file.link), ...(video ? [{ name: video.name }] : [])], title: post.title, text, type })
      must(!problem, 422, (data.posts.length > 1 ? 'Post ' + (order + 1) + ': ' : '') + problem)
      const at = data.now ? now : postTime(data.date, post.time)
      must(data.now || at > now, 422, 'The time ' + post.time + ' has already passed. Choose a later time, or select Post now.')
      created.push({ item: itemId, client: clients[0], platform, files: post.files, order, title: post.title, text, ownText: own !== undefined, type, thumbnail: video ? '' : post.thumbnail, ...(video ? { video } : {}), date: data.date, time: post.time, at, runAt: at, createdBy: user.id,
        ...(platform === 'YouTube' ? { privacy: data.options.privacy, madeForKids: data.options.madeForKids } : {}) })
    }
  }
  const covers = [...new Set(created.map(post => post.thumbnail).filter(Boolean))]
  must(await SocialImage.countDocuments({ _id: { $in: covers } }) === covers.length, 422, 'Choose the cover again.')
  // This also checks the version, so two people cannot schedule the same content at once.
  const receipt = await store.schedule(user, itemId, data.version, { date: data.date, description: data.posts[0].text, platforms: data.platforms })
  await SocialPost.deleteMany({ item: itemId, state: { $in: pending } })
  if (created.length) await SocialPost.insertMany(created)
  if (data.now) void runDuePosts()
  return { ...receipt, scheduled: created.length }
}
export async function changePost(user, itemId, postId, action) {
  const item = await postable(user, itemId)
  must(contentApproved(item), 409, 'This content is not approved yet.')
  const filter = { _id: id.parse(postId), item: itemId }
  const post = await SocialPost.findOne(filter).lean()
  must(post, 404, 'This post is no longer scheduled.')
  if (action === 'posted') {
    must(['check', 'failed'].includes(post.state), 409, 'This post does not need checking.')
    await SocialPost.updateOne({ ...filter, state: post.state }, { $set: { state: 'published', publishedAt: new Date(), error: '', sending: false } })
    await markPosted(await SocialPost.findOne(filter).lean())
  } else {
    must(['check', 'failed'].includes(post.state), 409, 'Only a post that did not go out can be tried again.')
    // After an unclear answer, start over: the earlier attempt is known not to be public.
    await SocialPost.updateOne({ ...filter, state: post.state }, { $set: { state: 'scheduled', runAt: new Date(), at: new Date(), attempts: 0, sending: false, error: '', started: null, ...(post.state === 'check' ? { progress: {} } : {}) } })
    void runDuePosts()
  }
  return { saved: true }
}

// Keeps scheduled posts in step with the calendar after any change there, such as a new date or a removed platform.
export async function followCalendar(itemId) {
  const posts = await SocialPost.find({ item: itemId, state: { $in: pending } }).lean()
  if (!posts.length) return
  const item = await CalendarItem.findById(itemId).lean()
  for (const post of posts) {
    const target = item?.ready && item.date && item.destinations.find(value => value.platform === post.platform && value.clientId === post.client)
    const filter = { _id: post._id, state: post.state }
    if (!target || target.status === 'posted' || !post.files.every(index => item.attachments[index])) await SocialPost.deleteOne(filter)
    else if (post.date !== item.date) {
      const at = postTime(item.date, post.time)
      // Moving content to a time that has passed must never make it go out at once.
      await SocialPost.updateOne(filter, { $set: { date: item.date, at, runAt: at, ...(at > new Date() ? { state: 'scheduled', error: '' } : { state: 'failed', error: 'This time has already passed. Open the schedule and choose a new time.' }) } })
    }
  }
}

async function markPosted(post) {
  if (await SocialPost.exists({ item: post.item, platform: post.platform, state: { $ne: 'published' } })) return
  for (let attempt = 0; attempt < 5; attempt++) {
    const item = await CalendarItem.findById(post.item)
    const target = item?.destinations.find(value => value.platform === post.platform && value.clientId === post.client)
    if (!target || target.status === 'posted' || !item.ready) return
    item.destinations = updatePostingStatus(item.toObject().destinations, target, 'posted', post.createdBy, new Date(), true)
    try { await item.save(); return } catch (error) { if (error.name !== 'VersionError') throw error }
  }
}

async function publish(post) {
  const item = await CalendarItem.findById(post.item).lean()
  const target = item?.ready && item.date === post.date && item.destinations.find(value => value.platform === post.platform && value.clientId === post.client)
  if (!target || target.status === 'posted') throw new SocialError('This content changed in the calendar. Schedule it again.')
  if (!contentApproved(item)) throw new SocialError('This was not approved in time, so it was not posted. After approval, try again or choose a new time.')
  let files = post.files.map(index => item.attachments[index])
  if (post.video) {
    const source = await CalendarItem.findById(post.video.item).lean(), video = source?.attachments.find(file => file.fileId === post.video.fileId)
    if (!video || !source.ready) throw new SocialError('The video for this post was removed. Choose the video again.')
    if (!contentApproved(source)) throw new SocialError('The video was not approved in time, so this was not posted. After approval, try again or choose a new time.')
    files = [video]
  }
  const chosen = (await ClientSocial.findOne({ client: post.client }).lean())?.profiles?.[post.platform]?.account
  const account = chosen && await SocialAccount.findById(chosen).lean()
  if (!account) throw new SocialError(post.platform + ' is not connected for this client. Connect it in the client’s social profiles.')
  const app = await appFor(providerOf(post.platform)), secret = unseal(account.secret)
  if (!app || !secret) throw new SocialError(post.platform + ' must be connected again in Social accounts.', { reconnect: true })
  const progress = { ...post.progress }
  const filter = { _id: post._id, state: 'working' }
  const save = async values => {
    Object.assign(progress, values)
    for (const key of Object.keys(progress)) if (progress[key] === undefined) delete progress[key]
    await SocialPost.updateOne(filter, { $set: { progress, sending: false } })
  }
  // From here until an answer arrives, the post may already be public.
  const send = async action => {
    const marked = await SocialPost.updateOne(filter, { $set: { sending: true } })
    if (!marked.matchedCount) throw new SocialError('This post was changed while it was going out.')
    try { return await action() } catch (error) { if (error.unknown || !(error instanceof SocialError)) error.unclear = true; throw error }
  }
  const saveSignIn = (value, expiresAt) => SocialAccount.updateOne({ _id: account._id }, { $set: { secret: seal(value), expiresAt } })
  try {
    const token = await freshToken({ platform: post.platform, account, secret, app, save: saveSignIn })
    const thumbnail = post.thumbnail ? (await SocialImage.findById(post.thumbnail))?.bytes : null
    return await publishers[post.platform]({ post, files, account, token, app, progress, save, send, thumbnail, note: text => SocialPost.updateOne(filter, { $set: { note: text } }) })
  } catch (error) {
    if (error.reconnect) await SocialAccount.updateOne({ _id: account._id }, { $set: { problem: 'Connect this account again.' } })
    throw error
  }
}

const retryAfter = [1, 3, 10, 30]
async function handle(post) {
  const filter = { _id: post._id, state: 'working' }
  const finish = values => SocialPost.updateOne(filter, { $set: { lease: null, ...values } })
  const heartbeat = setInterval(() => { SocialPost.updateOne(filter, { $set: { lease: new Date(Date.now() + 5 * minute) } }).catch(() => {}) }, minute)
  try {
    const result = await publish(post)
    if (result.wait) {
      if (Date.now() - new Date(post.started) > 60 * minute) throw new SocialError(post.platform + ' is still preparing this file after an hour. Try again.')
      await finish({ runAt: new Date(Date.now() + Math.min(result.wait, 120) * 1000) })
      return
    }
    await finish({ state: 'published', sending: false, publishedAt: new Date(), externalId: result.id, url: result.url, error: '' })
    await markPosted(post)
  } catch (error) {
    if (!(error instanceof SocialError)) console.error('Posting failed', post.platform, error.code || error.name, error.message)
    const message = error instanceof SocialError ? error.message : 'Something went wrong while preparing the files.'
    if (error.unclear) await finish({ state: 'check', error: post.platform + ' did not confirm this post. Open the profile and check whether it is there.' })
    else if ((error.again || !(error instanceof SocialError)) && !error.reconnect && post.attempts < retryAfter.length) await finish({ sending: false, attempts: post.attempts + 1, error: message, runAt: new Date(Date.now() + retryAfter[post.attempts] * minute) })
    else await finish({ state: 'failed', sending: false, error: message })
  } finally { clearInterval(heartbeat) }
}

let running = 0
export async function runDuePosts() {
  while (running < 3) {
    running++
    try {
      const now = new Date()
      // The server stopped at the moment of posting. A person has to look before it is sent again.
      await SocialPost.updateMany({ state: 'working', sending: true, lease: { $lt: now } }, { $set: { state: 'check', lease: null, error: 'The CRM stopped while posting this. Open the profile and check whether it is there.' } })
      await SocialPost.updateMany({ state: 'scheduled', runAt: { $lt: new Date(now - lateLimit) } }, { $set: { state: 'failed', error: 'The CRM was not running at this time, so this was not posted. Try again to post it now.' } })
      const post = await SocialPost.findOneAndUpdate({ $or: [{ state: 'scheduled' }, { state: 'working', $or: [{ lease: null }, { lease: { $lt: now } }] }], runAt: { $lte: now } },
        [{ $set: { state: 'working', lease: new Date(now.getTime() + 5 * minute), started: { $ifNull: ['$started', now] } } }], { sort: { runAt: 1 }, new: true, updatePipeline: true }).lean()
      if (!post) return
      await handle(post)
    } catch (error) { console.error('Scheduled posts could not be checked', error.code || error.name); return } finally { running-- }
  }
}
let timer
export function startPosting() {
  timer ??= setInterval(() => { void runDuePosts() }, 20_000)
  timer.unref()
  void runDuePosts()
}
export const stopPosting = () => { clearInterval(timer); timer = undefined }
