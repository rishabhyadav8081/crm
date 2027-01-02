import { Readable } from 'node:stream'
import { z } from 'zod'
import { isSocialManager } from '../../shared/content-calendar.js'
import { management, must } from './access.js'
import { CalendarItem } from './content-calendar-model.js'
import { appFor, clientVideos } from './social-posts.js'
import { ClientSocial, SocialAccount, SocialPost } from './social-models.js'
import { instagramLook, SocialError } from './social-platforms.js'
import { unseal } from './social-secrets.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const fresh = 5 * 60_000
const looks = new Map()
// Pictures are only collected from the platforms' own picture servers.
const pictureHosts = /(^|\.)(cdninstagram\.com|fbcdn\.net|ggpht\.com|googleusercontent\.com)$/

async function accountOf(client, platform) {
  const profile = (await ClientSocial.findOne({ client }).lean())?.profiles?.[platform]
  return profile?.account ? SocialAccount.findById(profile.account).lean() : null
}
// The newest posts on the client's Instagram, kept for five minutes so the preview does not use up Instagram's limits.
async function lookOf(account) {
  const key = String(account._id), saved = looks.get(key)
  if (saved?.until > Date.now()) return saved.look
  const app = await appFor('meta'), secret = unseal(account.secret)
  if (!app || !secret) throw new SocialError('Instagram must be connected again in Social accounts.')
  const look = await instagramLook({ account, token: secret.token, app })
  if (looks.size > 200) looks.clear()
  looks.set(key, { look, until: Date.now() + fresh })
  return look
}
async function sendPicture(res, address) {
  const url = URL.canParse(address || '') ? new URL(address) : null
  if (url?.protocol !== 'https:' || !pictureHosts.test(url.hostname)) return res.sendStatus(404)
  const answer = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => null)
  const type = answer?.headers.get('content-type')?.split(';')[0]
  if (!answer?.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type) || Number(answer.headers.get('content-length')) > 15_000_000) { await answer?.body?.cancel().catch(() => {}); return res.sendStatus(404) }
  res.set('Cache-Control', 'private, max-age=3600').type(type)
  Readable.fromWeb(answer.body).on('error', () => res.destroy()).pipe(res)
}

// What the preview needs to look like the client's real profile. For everyone who schedules posts.
export function mountSocialLook(app) {
  const allow = req => must(req.user.role !== 'client' && (management(req.user) || isSocialManager(req.user)), 403, 'Access denied.')
  app.get('/api/social/grid/:client', async (req, res) => {
    allow(req)
    const client = id.parse(req.params.client), account = await accountOf(client, 'Instagram')
    const posts = await SocialPost.find({ client, platform: 'Instagram', type: { $ne: 'story' }, state: { $in: ['scheduled', 'working'] } }).sort({ at: 1 }).limit(60).lean()
    const items = new Map((await CalendarItem.find({ _id: { $in: posts.map(post => post.item) } }).select('attachments title').lean()).map(item => [String(item._id), item]))
    const planned = posts.flatMap(post => { const file = items.get(post.item)?.attachments?.[post.files[0]]; return file ? [{ id: String(post._id), item: post.item, title: items.get(post.item).title, index: post.files[0], name: file.name, several: post.files.length > 1, thumbnail: post.thumbnail || '', reel: Boolean(post.video), at: post.at }] : [] })
    if (!account) return res.json({ connected: false, planned, media: [] })
    try {
      const { media, picture, ...profile } = await lookOf(account)
      res.json({ connected: true, planned, profile, media: media.map(({ image: _image, ...entry }) => entry) })
    } catch (error) {
      if (!(error instanceof SocialError)) throw error
      res.json({ connected: true, planned, media: [], problem: 'The posts that are already on Instagram could not be loaded: ' + error.message })
    }
  })
  app.get('/api/social/videos/:client', async (req, res) => { allow(req); res.json(await clientVideos(id.parse(req.params.client))) })
  app.get('/api/social/grid/:client/:media', async (req, res) => {
    allow(req)
    const account = await accountOf(id.parse(req.params.client), 'Instagram')
    const entry = account && (await lookOf(account).catch(() => null))?.media.find(value => value.id === req.params.media)
    await sendPicture(res, entry?.image)
  })
  app.get('/api/social/avatars/:client/:platform', async (req, res) => {
    allow(req)
    const account = await accountOf(id.parse(req.params.client), z.enum(['Instagram', 'Facebook', 'YouTube', 'LinkedIn', 'X']).parse(req.params.platform))
    const current = account?.platform === 'Instagram' && (await lookOf(account).catch(() => null))?.picture
    await sendPicture(res, current || account?.picture)
  })
}
