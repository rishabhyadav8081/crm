import React, { useEffect, useRef, useState } from 'react'
import { ExternalLink, Paperclip, Upload } from 'lucide-react'
import { isDriveLink } from '../../shared/drive-links.js'
import { api } from './ui.jsx'

const maxAttachments = 25

export function DriveFiles({ files }) {
  if (!files?.length) return null
  return <details className="handoff-attachments">
    <summary><Paperclip size={15} aria-hidden="true" />{files.length} {files.length === 1 ? 'file' : 'files'}</summary>
    <ul className="handoff-file-list">{files.map(file => <li key={file.url}>
      <a href={file.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" /><span title={file.name}>{file.name}</span></a>
    </li>)}</ul>
  </details>
}

async function sendChunk(path, file, row, offset, size, signal) {
  const response = await fetch('/api' + path + '/' + row.session, {
    method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'X-Upload-Offset': String(offset) },
    body: file.slice(offset, offset + size), signal
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Drive upload failed.')
  return data
}

export function HandoffFiles({ project, attachments, setAttachments, setPending, disabled }) {
  const [settings, setSettings] = useState(null)
  const [queue, setQueue] = useState([])
  const [uploading, setUploading] = useState(false)
  const [link, setLink] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const picker = useRef(null)
  const controller = useRef(null)

  useEffect(() => {
    let mounted = true
    api('/handoff-drive').then(value => { if (mounted) setSettings(value) })
      .catch(() => { if (mounted) setSettings({ enabled: false }) })
    return () => { mounted = false; controller.current?.abort() }
  }, [])
  const updateRow = (id, changes) => setQueue(rows => rows.map(row => row.id === id ? { ...row, ...changes } : row))
  function removeRow(id) {
    setQueue(rows => rows.filter(row => row.id !== id))
  }
  useEffect(() => { setPending(queue.length > 0 || uploading || Boolean(link.trim())) }, [queue.length, uploading, link, setPending])

  function addFiles(list) {
    const files = Array.from(list)
    if (!files.length) return
    if (files.length + queue.length + attachments.length > maxAttachments) {
      setError('Attach up to 25 files or links per handoff.')
      return
    }
    if (files.some(file => !file.size || file.size > settings.uploadLimit || file.name.length > 255)) {
      setError('Choose non-empty files up to 20 GB each with names up to 255 characters.')
      return
    }
    setError('')
    setQueue(rows => [...rows, ...files.map(file => ({ id: crypto.randomUUID(), file, percent: 0 }))])
  }

  function addLink() {
    const url = link.trim()
    const label = name.trim()
    if (!label || !isDriveLink(url) || url.length > 1000) return setError('Enter a name and a valid Google Drive file or folder link.')
    if (attachments.length + queue.length >= maxAttachments) return setError('Attach up to 25 files or links per handoff.')
    if (attachments.some(file => file.url === url)) return setError('This Drive link is already attached.')
    setAttachments(files => [...files, { name: label, url }])
    setName('')
    setLink('')
    setError('')
  }

  async function upload() {
    if (controller.current || !settings?.enabled) return
    const abort = new AbortController()
    controller.current = abort
    setUploading(true)
    setError('')
    const path = '/projects/' + project._id + '/drive-uploads'
    try {
      for (const queued of queue) {
        const row = { ...queued }
        const { file, id } = row
        if (abort.signal.aborted) break
        let result
        if (!row.session) {
          const { key } = await api(path, 'POST', { name: file.name, size: file.size,
            type: file.type || 'application/octet-stream', version: project.updatedAt })
          row.session = key
          updateRow(id, { session: key })
          result = { offset: 0 }
        } else {
          result = await sendChunk(path, file, row, 0, 0, abort.signal)
        }
        while (!result.attachment) {
          const previous = result.offset
          if (!Number.isSafeInteger(previous) || previous < 0 || previous >= file.size) throw new Error('Drive returned an invalid upload offset.')
          result = await sendChunk(path, file, row, previous, settings.chunkSize, abort.signal)
          if (!result.attachment && result.offset <= previous) throw new Error('Drive paused the upload. Click Upload to Drive to resume.')
          updateRow(id, { percent: result.attachment ? 100 : Math.floor(result.offset * 100 / file.size) })
        }
        if (abort.signal.aborted) break
        setAttachments(files => files.some(file => file.url === result.attachment.url) ? files : [...files, result.attachment])
        removeRow(id)
      }
    } catch (problem) {
      if (!abort.signal.aborted) setError(problem.message || 'Upload interrupted. Click Upload to Drive to retry.')
    } finally {
      controller.current = null
      if (!abort.signal.aborted) setUploading(false)
    }
  }

  const locked = disabled || uploading
  return <div className="handoff-uploads">
    <div className="handoff-files-head">
      <strong>Handoff files</strong>
      {settings?.folderUrl && <a href={settings.folderUrl} target="_blank" rel="noopener noreferrer">Open team Drive folder <ExternalLink size={14} /></a>}
    </div>
    {settings?.enabled && <>
      <div className="handoff-drop" onDragOver={event => event.preventDefault()} onDrop={event => {
        event.preventDefault()
        if (!locked) addFiles(event.dataTransfer.files)
      }}>
        <input type="file" multiple hidden ref={picker} onChange={event => {
          addFiles(event.target.files)
          event.target.value = ''
        }} />
        <button type="button" className="button secondary" disabled={locked} onClick={() => picker.current.click()}><Upload size={15} />Choose files</button>
        <span>or drop footage and other files here</span>
      </div>
      {!!queue.length && <ul className="handoff-file-list">{queue.map(row => <li key={row.id}>
        <span>{row.file.name}</span>
        <progress value={row.percent} max="100" aria-label={'Upload progress for ' + row.file.name} />
        <span>{row.percent}%</span>
        <button type="button" className="text-button" disabled={locked} onClick={() => removeRow(row.id)}>Remove</button>
      </li>)}</ul>}
      {!!queue.length && <button type="button" className="button secondary" disabled={locked} onClick={upload}>{uploading ? 'Uploading…' : 'Upload to Drive'}</button>}
    </>}
    <details open={settings?.enabled === false ? true : undefined}>
      <summary>Attach an existing Drive link</summary>
      <div className="handoff-link-fields">
        <label>File or folder name<input value={name} maxLength={200} disabled={locked} onChange={event => setName(event.target.value)} placeholder="Raw footage" /></label>
        <label>Google Drive link<input type="text" inputMode="url" value={link} maxLength={1000} disabled={locked} onChange={event => setLink(event.target.value)} placeholder="https://drive.google.com/…" /></label>
        <button type="button" className="button secondary" onClick={addLink} disabled={locked || !link.trim()}>Add link</button>
      </div>
    </details>
    {!!attachments.length && <ul className="handoff-file-list">{attachments.map(file => <li key={file.url}>
      <a href={file.url} target="_blank" rel="noopener noreferrer">{file.name}</a>
      <button type="button" className="text-button" disabled={locked} onClick={() => setAttachments(files => files.filter(item => item.url !== file.url))}>Remove</button>
    </li>)}</ul>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>
}
