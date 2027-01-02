import { maxContentFiles } from '../../shared/content-calendar.js'
import { uploadProgress } from './upload-progress.js'
import { api } from './ui.jsx'

export const calendarPath = '/content-calendar'

export function fileProblem(files, existing = 0) {
  if (files.length + existing > maxContentFiles) return 'Attach up to ' + maxContentFiles + ' files per item.'
  return files.some(file => file.name.length > 255) ? 'Use filenames up to 255 characters.' : ''
}

async function sendChunk(path, file, session, offset, size, signal) {
  const response = await fetch('/api' + path + '/' + session, { method: 'PUT', signal,
    headers: { 'Content-Type': 'application/octet-stream', 'X-Upload-Offset': String(offset) }, body: file.slice(offset, offset + size) })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error || 'Upload failed.'), { status: response.status, setup: data.setup })
  return data
}

// Uploads one file. The session is reported as soon as it exists, so a retry can resume from it.
export async function uploadContentFile({ target, itemId, file, session, chunkSize, signal, onSession, onProgress }) {
  const path = (target || calendarPath + '/' + itemId) + '/drive-uploads'
  onProgress({ percent: 0, eta: 'Starting…' })
  let result
  if (session) result = await sendChunk(path, file, session, 0, 0, signal)
  else {
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) && file.type.length <= 100 ? file.type : 'application/octet-stream'
    result = await api(path, 'POST', { name: file.name, size: file.size, type })
    if (!result.key) return
    session = result.key
    onSession(session)
    result = { offset: 0 }
  }
  const initial = result.offset
  const start = performance.now()
  while (!result.attached) {
    signal.throwIfAborted()
    const previous = result.offset
    onProgress(uploadProgress(file.size, previous, previous - initial, performance.now() - start))
    result = await sendChunk(path, file, session, previous, chunkSize, signal)
    if (!result.attached && result.offset <= previous) throw new Error('Drive paused the upload. Select Retry to resume.')
  }
}
