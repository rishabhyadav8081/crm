import express from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { hasActiveProjectWork } from '../../shared/workspace.js'
import { must } from './access.js'
import { DriveUpload, records } from './db.js'
import { DriveConnection } from './social-models.js'
import { unseal } from './social-secrets.js'

const chunkSize = 4 * 1024 * 1024
const id = z.string().regex(/^[a-f\d]{24}$/)
export const driveFile = z.object({
  name: z.string().trim().min(1).max(255),
  size: z.number().int().nonnegative(),
  type: z.string().regex(/^[\w.+-]+\/[\w.+-]+$/).max(100)
})
const uploadDetails = driveFile.extend({ version: z.iso.datetime() })
const sessions = new Map()
let token
let tokenRequest

// A connection made in the CRM comes first. Without one, the keys in the server settings are used.
export async function driveSettings() {
  const { DRIVE_FOLDER_ID: folderId, DRIVE_CLIENT_ID, DRIVE_CLIENT_SECRET, DRIVE_REFRESH_TOKEN } = process.env
  const saved = await DriveConnection.findOne({ key: 'drive' }).lean(), secret = saved && unseal(saved.secret)
  const keys = secret ? { clientId: secret.clientId, clientSecret: secret.clientSecret, refreshToken: secret.refresh } : { clientId: DRIVE_CLIENT_ID, clientSecret: DRIVE_CLIENT_SECRET, refreshToken: DRIVE_REFRESH_TOKEN }
  return { folderId, ...keys, inCrm: Boolean(secret), enabled: /^[\w-]+$/.test(folderId || '') && Boolean(keys.clientId && keys.clientSecret && keys.refreshToken) }
}
export const forgetDriveToken = () => { token = null }
// A problem that retrying cannot solve. The detail goes to the server log, never to the browser.
const needsAdmin = (message, detail = '') => Object.assign(new Error(message), { status: 503, written: true, setup: true, detail })
export async function refusal(response) {
  const answer = await response.json().catch(() => ({}))
  const error = answer.error || {}, reason = typeof error === 'string' ? error : error.errors?.[0]?.reason || error.status || ''
  return { reason, detail: [response.status, reason, error.message || answer.error_description].filter(Boolean).join(' ') }
}
async function driveRefused(response) {
  const { reason, detail } = await refusal(response)
  if (/storageQuota|teamDriveFileLimit/i.test(reason)) return needsAdmin('Google Drive is full. Free up space, or ask your admin to add storage.', detail)
  if (response.status === 401) { token = null; return needsAdmin('Google Drive did not accept the CRM’s sign-in. An admin has to connect Google Drive again.', detail) }
  if (response.status === 404) return needsAdmin('The CRM’s Google Drive folder was not found. An admin has to check the folder and its sharing.', detail)
  if (/rateLimit|userRateLimit/i.test(reason) || response.status === 429 || response.status >= 500) return Object.assign(new Error('Google Drive is busy. Retry in a minute.'), { status: 503, written: true, detail })
  return needsAdmin('Google Drive refused the upload. An admin has to check the Drive folder and its permissions.', detail)
}
async function googleToken(config) {
  // Another server may have connected a different account, so a token belongs to one sign-in.
  if (token?.expires > Date.now() && token.of === config.refreshToken) return token.value
  tokenRequest ??= (async () => {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret,
        refresh_token: config.refreshToken, grant_type: 'refresh_token' })
    }).catch(() => null)
    must(response, 503, 'Google did not respond. Retry in a minute.')
    if (!response.ok) {
      const { reason, detail } = await refusal(response)
      must(response.status < 500, 503, 'Google did not respond. Retry in a minute.')
      throw needsAdmin(reason === 'invalid_grant' ? 'The CRM’s Google Drive sign-in has expired. An admin has to connect Google Drive again.' : 'Google did not accept the CRM’s Drive keys. An admin has to check them.', detail)
    }
    const result = await response.json()
    must(result.access_token, 503, 'Google Drive did not return an access token.')
    token = { of: config.refreshToken, value: result.access_token, expires: Date.now() + (result.expires_in - 60) * 1000 }
    return token.value
  })().finally(() => { tokenRequest = null })
  return tokenRequest
}

export function driveUploadName(project, original, key) {
  const clean = value => String(value).normalize('NFC').replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, '-').trim()
  const file = clean(original)
  const extension = file.match(/\.[a-z\d]{1,12}$/i)?.[0] || ''
  const base = extension ? file.slice(0, -extension.length) : file
  return [clean(project.title).slice(0, 45), clean(project.status).slice(0, 32), key.slice(0, 8), base.slice(0, 76)]
    .filter(Boolean).join(' - ') + extension
}

async function driveRequest(url, options) {
  const response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(60000) }).catch(() => null)
  must(response, 503, 'Google Drive did not respond. Retry the upload.')
  return response
}
async function checkOwner(projectId, user, version) {
  const project = await records.projects.findById(id.parse(projectId)).lean()
  must(project && hasActiveProjectWork(project, user.id), 403,
    'Only staff with active work on this stage can upload handoff files.')
  must(project.updatedAt?.toISOString() === version, 409, 'This step changed. Reopen the project to upload files.')
  return project
}

const driveView = fileId => 'https://drive.google.com/file/d/' + fileId + '/view'

// A session is bound to one person and one target, so its key cannot be used elsewhere.
export async function createDriveFolder(name) {
  const config = await driveSettings()
  must(config.enabled, 503, 'Google Drive is not connected. Ask your admin to check the Drive connection.')
  const response = await driveRequest('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id', {
    method: 'POST', headers: { Authorization: 'Bearer ' + await googleToken(config), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, '-').slice(0, 180), parents: [config.folderId], mimeType: 'application/vnd.google-apps.folder' })
  })
  const saved = response.ok ? await response.json() : {}
  must(/^[\w-]+$/.test(saved.id || ''), 503, 'Drive could not create a folder. Ask your admin to check the Drive connection.')
  return saved.id
}
export async function beginDriveUpload({ file, target, owner, nameFor, parent }) {
  const config = await driveSettings()
  must(config.enabled, 503, 'Automatic Drive uploads are not configured. Upload in Drive and attach its link.')
  for (const [key, session] of sessions) if (session.expires < Date.now() && !session.busy) sessions.delete(key)
  must(sessions.size < 100, 429, 'The Drive upload queue is full. Try again later.')
  const key = randomUUID()
  const name = nameFor(key)
  const session = { file, target, owner, name, expires: Date.now() + 86_400_000, offset: 0, busy: true }
  sessions.set(key, session)
  try {
    const accessToken = await googleToken(config)
    // A zero-byte file has no chunks. Create it with metadata only.
    if (file.size === 0) {
      const response = await driveRequest('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id', {
        method: 'POST', headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, parents: [parent || config.folderId], mimeType: file.type })
      })
      must(response.ok, 503, 'Drive could not create the empty file.')
      const saved = await response.json()
      must(/^[\w-]+$/.test(saved.id || ''), 503, 'Drive did not confirm the saved file.')
      sessions.delete(key)
      return { saved: { name, fileId: saved.id, url: driveView(saved.id) } }
    }
    const response = await driveRequest('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,webViewLink', {
      method: 'POST', headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json',
        'X-Upload-Content-Type': file.type, 'X-Upload-Content-Length': String(file.size) },
      body: JSON.stringify({ name, parents: [parent || config.folderId] })
    })
    if (!response.ok) throw await driveRefused(response)
    const location = response.headers.get('location') || ''
    must(location.startsWith('https://www.googleapis.com/upload/drive/v3/files?'),
      503, 'Drive could not start the upload. Ask your admin to check the folder and its permissions.')
    session.url = location
    return { key }
  } catch (error) {
    sessions.delete(key)
    throw error
  } finally { session.busy = false }
}

// authorize runs before every chunk. finish receives the file that Drive confirmed.
export async function continueDriveUpload(req, { target, authorize, finish }) {
  const key = z.uuid().parse(req.params.key)
  const session = sessions.get(key)
  must(session && session.owner === req.user.id && session.target === target && session.expires >= Date.now(),
    404, 'This upload session is unavailable. Remove the file and select it again.')
  must(!session.busy, 409, 'An upload request is already in progress. Retry in a moment.')
  must(Buffer.isBuffer(req.body), 415, 'Send a binary upload chunk.')
  const { file } = session
  const probe = req.body.length === 0
  const start = Number(req.get('X-Upload-Offset'))
  must(probe || (Number.isSafeInteger(start) && start >= 0 && start < file.size
    && req.body.length === Math.min(chunkSize, file.size - start)), 422, 'Invalid upload chunk.')
  session.busy = true
  try {
    await authorize(file, session)
    if (session.result) return session.result
    if (!session.saved) {
      if (!probe && start !== session.offset) return { offset: session.offset }
      const response = await driveRequest(session.url, { method: 'PUT', headers: {
        'Content-Type': file.type, 'Content-Length': String(req.body.length),
        'Content-Range': probe ? 'bytes */' + file.size : 'bytes ' + start + '-' + (start + req.body.length - 1) + '/' + file.size
      }, body: req.body })
      if (response.status === 308) {
        const range = response.headers.get('range')
        session.offset = range ? Number(range.split('-').at(-1)) + 1 : 0
        return { offset: session.offset }
      }
      const expired = response.status === 404 || response.status === 410
      if (expired) sessions.delete(key)
      must(response.ok, expired ? 404 : 503, expired
        ? 'The Drive upload expired. Remove the file and select it again.' : 'Drive did not accept the upload chunk. Retry the upload.')
      const saved = await response.json()
      must(/^[\w-]+$/.test(saved.id || ''), 503, 'Drive did not confirm the saved file.')
      session.saved = { name: session.name, fileId: saved.id, url: driveView(saved.id) }
    }
    session.result = await finish(session.saved)
    session.expires = Date.now() + 15 * 60_000
    return session.result
  } finally { session.busy = false }
}

// Checks with one access token that files can be added to the folder.
export async function checkFolder(accessToken) {
  const { folderId } = await driveSettings(), headers = { Authorization: 'Bearer ' + accessToken }
  const about = await driveRequest('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota', { headers })
  if (!about.ok) {
    const { reason, detail } = await refusal(about)
    console.error('Drive check:', detail)
    if (/accessNotConfigured|SERVICE_DISABLED/i.test(reason + detail) || /has not been used|is disabled/i.test(detail)) return { problem: 'Google Drive API is turned off in this Google project. Turn it on in Google Cloud, wait a few minutes, then connect again.' }
    return { problem: 'Google Drive did not accept this sign-in. Connect Google Drive again.' }
  }
  const { user, storageQuota: quota = {} } = await about.json(), email = user?.emailAddress || ''
  const response = await driveRequest('https://www.googleapis.com/drive/v3/files/' + folderId + '?supportsAllDrives=true&fields=capabilities(canAddChildren),trashed', { headers })
  if (response.status === 404) return { email, problem: 'This account cannot open the CRM’s Drive folder. Share the folder with it as an editor, or connect the account that owns the folder.' }
  if (!response.ok) { const error = await driveRefused(response); console.error('Drive check:', error.detail); return { email, problem: error.message } }
  const folder = await response.json()
  if (folder.trashed) return { email, problem: 'The CRM’s Drive folder is in the bin. Restore it in Google Drive.' }
  if (folder.capabilities?.canAddChildren === false) return { email, problem: 'This account cannot add files to the CRM’s Drive folder. Share the folder with it as an editor.' }
  if (quota.limit && Number(quota.usage) >= Number(quota.limit)) return { email, problem: 'Google Drive is full. Free up space or add storage.' }
  return { email, problem: '' }
}
// What is wrong with the connection in use, or nothing.
export async function checkDrive() {
  const config = await driveSettings()
  if (!config.enabled) return /^[\w-]+$/.test(config.folderId || '') ? 'Google Drive is not connected.' : 'The server has no Drive folder set.'
  try { return (await checkFolder(await googleToken(config))).problem } catch (error) {
    if (!error.written) throw error
    console.error('Drive check:', error.message, error.detail || '')
    return error.message
  }
}
export async function openDriveFile(fileId, range, signal) {
  const config = await driveSettings()
  must(config.enabled, 503, 'Google Drive is not connected. Ask your admin to check the Drive connection.')
  const accessToken = await googleToken(config)
  const response = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media&supportsAllDrives=true', {
    headers: { Authorization: 'Bearer ' + accessToken, ...(range ? { Range: range } : {}) }, redirect: 'manual', signal
  }).catch(() => null)
  must(response, 503, 'Google Drive did not respond. Try the download again.')
  must(response.status !== 404, 404, 'This file is no longer in Google Drive.')
  must(response.status !== 416, 416, 'That part of the file does not exist.')
  must(response.ok && response.body, 503, 'Google Drive could not provide this file. Try again shortly.')
  return response
}

// Small thumbnails are shown many times, so keep the most recent ones instead of asking Drive again.
const thumbnails = new Map()
export async function openDriveThumbnail(fileId, size) {
  const key = fileId + ':' + size
  const saved = thumbnails.get(key)
  if (saved) { thumbnails.delete(key); thumbnails.set(key, saved); return saved }
  const image = await loadDriveThumbnail(fileId, size)
  if (image && image.bytes.length < 150_000) {
    thumbnails.set(key, image)
    if (thumbnails.size > 300) thumbnails.delete(thumbnails.keys().next().value)
  }
  return image
}
// Drive creates thumbnails for images and videos shortly after upload. Returns null until one exists.
async function loadDriveThumbnail(fileId, size) {
  const config = await driveSettings()
  if (!config.enabled) return null
  const headers = { Authorization: 'Bearer ' + await googleToken(config) }
  const details = await driveRequest('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?fields=thumbnailLink&supportsAllDrives=true', { headers })
  if (!details.ok) return null
  const { thumbnailLink } = await details.json()
  // The access token must only ever be sent to Google.
  if (!URL.canParse(thumbnailLink || '')) return null
  const url = new URL(thumbnailLink)
  if (url.protocol !== 'https:' || !/(^|\.)(googleusercontent|google)\.com$/.test(url.hostname)) return null
  const image = await driveRequest(url.href.replace(/=s\d+$/, '=s' + size), { headers })
  const type = image.headers.get('content-type')?.split(';')[0]
  if (!image.ok || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(type)) return null
  return { type, bytes: Buffer.from(await image.arrayBuffer()) }
}

export const driveChunk = express.raw({ type: 'application/octet-stream', limit: chunkSize })

export function mountDriveUploads(app) {
  const path = '/api/projects/:id/drive-uploads'
  app.get('/api/handoff-drive', async (_req, res) => {
    const { enabled, folderId } = await driveSettings()
    res.json({ enabled, folderUrl: /^[\w-]+$/.test(folderId || '') ? 'https://drive.google.com/drive/folders/' + folderId : null,
      chunkSize })
  })
  async function attached(req, { name, url, fileId }) {
    await DriveUpload.updateOne({ fileId }, { $setOnInsert: { target: 'project:' + req.params.id, owner: req.user.id } }, { upsert: true })
    return { attachment: { name, url } }
  }
  app.post(path, async (req, res) => {
    must((await driveSettings()).enabled, 503, 'Automatic Drive uploads are not configured. Upload in Drive and attach its link.')
    const file = uploadDetails.parse(req.body)
    const project = await checkOwner(req.params.id, req.user, file.version)
    const started = await beginDriveUpload({ file, target: 'project:' + req.params.id, owner: req.user.id,
      nameFor: key => driveUploadName(project, file.name, key) })
    res.status(201).json(started.saved ? await attached(req, started.saved) : started)
  })
  app.put(path + '/:key', driveChunk, async (req, res) => {
    res.json(await continueDriveUpload(req, { target: 'project:' + req.params.id,
      authorize: file => checkOwner(req.params.id, req.user, file.version), finish: saved => attached(req, saved) }))
  })
}
