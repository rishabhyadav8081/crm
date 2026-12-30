import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { must } from './access.js'
import { openDriveFile, openDriveThumbnail } from './drive-uploads.js'

const viewable = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/x-m4v', 'video/quicktime', 'video/webm',
  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'application/pdf']

// Streams from Drive. The caller has already checked access. Ranges let videos start quickly and seek.
async function sendFile(req, res, file, prepare) {
  const abort = new AbortController()
  res.once('close', () => abort.abort())
  const range = /^bytes=\d*-\d*$/.test(req.get('range') || '') ? req.get('range') : undefined
  const source = await openDriveFile(file.fileId, range, abort.signal)
  prepare(source)
  res.status(source.status === 206 ? 206 : 200)
  for (const header of ['content-length', 'content-range', 'accept-ranges']) {
    if (source.headers.get(header)) res.set(header, source.headers.get(header))
  }
  try { await pipeline(Readable.fromWeb(source.body), res) }
  catch (error) { if (!abort.signal.aborted) console.error('Drive file interrupted', error.code || error.name) }
}
export async function downloadFile(req, res, file) {
  if (!file.fileId) return res.redirect(file.url)
  await sendFile(req, res, file, () => res.attachment(file.name).type('application/octet-stream'))
}
export async function viewFile(req, res, file) {
  must(file.fileId, 404, 'Open this link in Google Drive.')
  await sendFile(req, res, file, source => {
    const type = source.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    // Never show types that can run code on the CRM's address, such as HTML or SVG.
    if (!viewable.includes(type)) { source.body.cancel().catch(() => {}); must(false, 415, 'This file cannot be previewed. Download it to open it.') }
    res.type(type).set({ 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=3600' })
  })
}
export async function showThumbnail(req, res, file) {
  const image = file.fileId && await openDriveThumbnail(file.fileId, req.query.size === 'large' ? 1000 : 320)
  if (!image) return res.sendStatus(404)
  res.set('Cache-Control', 'private, max-age=3600').type(image.type).send(image.bytes)
}
