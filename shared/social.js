import { previewType } from './content-calendar.js'

// Platforms the CRM can post to by itself. Any other platform is a reminder that someone marks as posted.
export const autoPlatforms = ['Instagram', 'Facebook', 'YouTube', 'LinkedIn', 'X']
// Instagram and Facebook share one Meta sign-in.
export const providers = {
  meta: { label: 'Facebook and Instagram', platforms: ['Instagram', 'Facebook'] }, google: { label: 'YouTube', platforms: ['YouTube'] },
  linkedin: { label: 'LinkedIn', platforms: ['LinkedIn'] }, x: { label: 'X', platforms: ['X'] }
}
export const providerOf = platform => Object.keys(providers).find(key => providers[key].platforms.includes(platform))
export const textLimits = { Instagram: 2200, Facebook: 5000, YouTube: 5000, LinkedIn: 3000, X: 280 }
export const titleLimit = 100
const hosts = { Instagram: ['instagram.com'], Facebook: ['facebook.com', 'fb.com'], YouTube: ['youtube.com', 'youtu.be'], LinkedIn: ['linkedin.com'], X: ['x.com', 'twitter.com'] }
const handlePaths = { Instagram: 'https://www.instagram.com/', Facebook: 'https://www.facebook.com/', YouTube: 'https://www.youtube.com/@', X: 'https://x.com/' }

// Accepts a full link or a handle such as @brand, and returns the profile link. Returns null when it is neither.
export function profileLink(platform, value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (/^@?[\w.-]{2,60}$/.test(text) && !/\.(com|in|org|net|be)$/i.test(text)) return handlePaths[platform] ? handlePaths[platform] + text.replace(/^@/, '') : null
  const address = /^https?:\/\//i.test(text) ? text : 'https://' + text
  if (!URL.canParse(address)) return null
  const url = new URL(address)
  const host = url.hostname.toLowerCase().replace(/^(www|m|in)\./, '')
  return hosts[platform].includes(host) && url.pathname.length > 1 ? 'https://' + url.host + url.pathname + url.search : null
}

// X counts every link as 23 characters, and emoji and non-Latin letters as two.
export function textLength(platform, text) {
  if (platform !== 'X') return text.length
  return [...text.replace(/https?:\/\/\S+/g, 'x'.repeat(23))].reduce((total, letter) => total + (letter.codePointAt(0) <= 0x10FF ? 1 : 2), 0)
}
export const isVideo = file => previewType(file.name) === 'video'
const isImage = file => previewType(file.name) === 'image'
const extension = file => file.name.toLowerCase().split('.').pop()

// YouTube takes only videos, so pictures that are posted separately are left out of it.
export const fitsPlatform = (platform, files) => platform !== 'YouTube' || files.some(isVideo)

// Returns the first reason a post cannot go out, so people see it before scheduling and not at posting time.
export function postProblem(platform, { files, title = '', text = '', type = 'post' }) {
  if (!files.length) return 'Add a file first.'
  if (files.some(file => file.link)) return 'Files added as a Drive link cannot be posted automatically. Upload the file instead.'
  const videos = files.filter(isVideo)
  if (files.some(file => !isVideo(file) && !isImage(file))) return 'Only pictures and videos can be posted automatically.'
  if (platform !== 'YouTube' && videos.some(file => extension(file) === 'webm')) return platform + ' does not accept WebM videos. Upload an MP4.'
  if (textLength(platform, text) > textLimits[platform]) return platform + ' allows up to ' + textLimits[platform] + ' characters. Shorten the description or write a separate one for ' + platform + '.'
  if (platform === 'Instagram') {
    if (type === 'story' && files.length > 1) return 'Post stories separately.'
    if (files.length > 10) return 'Instagram allows up to 10 files in one post.'
    if ((text.match(/#[\p{L}\p{N}_]+/gu) || []).length > 30) return 'Instagram allows up to 30 hashtags.'
  }
  if (platform === 'YouTube') {
    if (files.length > 1 || !videos.length) return 'YouTube needs one video at a time. Choose separate posts, or remove YouTube.'
    if (!title.trim()) return 'YouTube needs a title.'
    if (title.length > titleLimit) return 'YouTube titles can have up to ' + titleLimit + ' characters.'
    if (/[<>]/.test(title + text)) return 'YouTube does not allow < or > in the title or description.'
  }
  if (['Facebook', 'LinkedIn', 'X'].includes(platform)) {
    if (videos.length && files.length > 1) return platform + ' cannot mix a video with other files. Choose separate posts.'
    const most = { Facebook: 10, LinkedIn: 20, X: 4 }[platform]
    if (files.length > most) return platform + ' allows up to ' + most + ' pictures in one post.'
  }
  return ''
}
export const postTime = (date, time) => new Date(date + 'T' + time + ':00+05:30')
export const postStates = { scheduled: 'Scheduled', working: 'Posting now', published: 'Posted', failed: 'Not posted', check: 'Please check' }
