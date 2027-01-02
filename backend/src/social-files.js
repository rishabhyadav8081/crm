import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { isVideo } from '../../shared/social.js'
import { CalendarItem } from './content-calendar-model.js'
import { openDriveFile } from './drive-uploads.js'
import { SocialImage, SocialPost } from './social-models.js'
import { openMedia, signMedia } from './social-secrets.js'

const videoTypes = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }
export const videoType = file => videoTypes[file.name.toLowerCase().split('.').pop()] || 'video/mp4'
// Loaded when it is first needed, so a server without it can still run the rest of the CRM.
let imageTool
async function sharp(bytes) {
  imageTool ??= (await import('sharp')).default
  return imageTool(bytes, { failOn: 'none', limitInputPixels: 120_000_000 }).rotate()
}
export async function readFile(file, range) {
  const response = await openDriveFile(file.fileId, range, AbortSignal.timeout(180_000))
  return Buffer.from(await response.arrayBuffer())
}
export async function fileSize(file) {
  const response = await openDriveFile(file.fileId, 'bytes=0-0', AbortSignal.timeout(60_000))
  await response.body.cancel().catch(() => {})
  const size = Number(response.headers.get('content-range')?.split('/')[1] || response.headers.get('content-length'))
  if (!(size > 0)) throw new Error('The size of the video is unknown.')
  return size
}
// Every platform accepts JPEG. Large pictures are made smaller so they stay under the size limits.
export async function jpeg(bytes) {
  return (await sharp(bytes)).resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer()
}
// Instagram posts must be between 4:5 and 1.91:1. Taller or wider pictures are shown whole on a blurred copy, never cut.
const feedRatio = ratio => Math.min(1.91, Math.max(0.8, ratio))
async function ratioOf(bytes) {
  const { width, height, orientation } = await (await sharp(bytes)).metadata()
  return orientation >= 5 ? height / width : width / height
}
export async function feedPicture(bytes, target) {
  const own = await ratioOf(bytes)
  const ratio = feedRatio(target ?? own)
  if (Math.abs(own - ratio) < 0.01) return jpeg(bytes)
  const width = 1080, height = Math.round(width / ratio)
  const back = await (await sharp(bytes)).resize({ width, height, fit: 'cover' }).flatten({ background: '#ffffff' }).blur(36).modulate({ brightness: 0.92 }).toBuffer()
  const front = await (await sharp(bytes)).resize({ width, height, fit: 'inside' }).toBuffer()
  return imageTool(back).composite([{ input: front, gravity: 'centre' }]).jpeg({ quality: 90 }).toBuffer()
}

// A creative that becomes the cover of a reel. Instagram shows the middle 3:4 of a cover in the profile grid, so the creative fills exactly
// that part, cut the same way as the pictures next to it. A blurred copy fills the rest of the tall cover.
export async function reelCover(bytes) {
  const width = 1080, height = 1920, middle = 1440
  if (await ratioOf(bytes) <= 0.6) return (await sharp(bytes)).resize({ width, height, fit: 'cover' }).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer()
  const feed = await feedPicture(bytes)
  const back = await imageTool(feed).resize({ width, height, fit: 'cover' }).blur(36).modulate({ brightness: 0.92 }).toBuffer()
  const front = await imageTool(feed).resize({ width, height: middle, fit: 'cover' }).toBuffer()
  return imageTool(back).composite([{ input: front, gravity: 'centre' }]).jpeg({ quality: 90 }).toBuffer()
}

const origin = () => (process.env.APP_ORIGIN || '').replace(/\/$/, '')
// Instagram and Facebook collect files themselves, so they get a signed link that works for a few hours.
export const publicFile = (post, index, { feed = false, video = false } = {}) => origin() + '/social-media/' + signMedia({ p: String(post._id), i: index, ...(feed ? { f: 1 } : {}) }) + (video ? '/video.mp4' : '/picture.jpg')
export const publicThumbnail = post => origin() + '/social-media/' + signMedia({ p: String(post._id), t: 1 }) + '/cover.jpg'

export const publicVideo = post => origin() + '/social-media/' + signMedia({ p: String(post._id), v: 1 }) + '/video.mp4'

export function mountSocialFiles(app) {
  app.get('/social-media/:token/:name', async (req, res) => {
    const value = openMedia(req.params.token)
    const post = value && await SocialPost.findById(value.p).lean()
    if (!post || post.state === 'published') return res.sendStatus(404)
    res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' })
    if (value.t && post.video) {
      const picture = (await CalendarItem.findById(post.item).lean())?.attachments[post.files[0]]
      return picture?.fileId ? res.type('jpeg').send(await reelCover(await readFile(picture))) : res.sendStatus(404)
    }
    if (value.t) {
      const image = await SocialImage.findById(post.thumbnail)
      return image ? res.type('jpeg').send(image.bytes) : res.sendStatus(404)
    }
    const item = await CalendarItem.findById(value.v ? post.video?.item : post.item).lean()
    const file = value.v ? item?.attachments.find(entry => entry.fileId === post.video.fileId) : post.files.includes(value.i) && item?.attachments[value.i]
    if (!file?.fileId) return res.sendStatus(404)
    if (!isVideo(file)) {
      const bytes = await readFile(file)
      // Carousel pictures all take the shape of the first one, because Instagram would cut them otherwise.
      let ratio
      const first = item.attachments[post.files[0]]
      if (value.f && value.i !== post.files[0] && !isVideo(first)) ratio = await ratioOf(await readFile(first))
      return res.type('jpeg').send(value.f ? await feedPicture(bytes, ratio) : await jpeg(bytes))
    }
    const range = /^bytes=\d*-\d*$/.test(req.get('range') || '') ? req.get('range') : undefined
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const source = await openDriveFile(file.fileId, range, abort.signal)
    res.status(source.status === 206 ? 206 : 200).type(videoType(file))
    for (const header of ['content-length', 'content-range', 'accept-ranges']) if (source.headers.get(header)) res.set(header, source.headers.get(header))
    try { await pipeline(Readable.fromWeb(source.body), res) } catch (error) { if (!abort.signal.aborted) console.error('Social file interrupted', error.code || error.name) }
  })
}
