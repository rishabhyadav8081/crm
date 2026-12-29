import React, { useEffect, useRef, useState } from 'react'
import { Check, Download, Eye, File, FileAudio, FileImage, FileText, FileVideo, Trash2, UploadCloud, X } from 'lucide-react'
import { uploadProgress } from './upload-progress.js'
import './upload-test.css'

const mb = 1024 ** 2
const chunkSize = 4 * mb
const types = {
  'image/png': ['image', FileImage], 'image/jpeg': ['image', FileImage],
  'image/webp': ['image', FileImage], 'image/gif': ['image', FileImage],
  'video/mp4': ['video', FileVideo], 'video/webm': ['video', FileVideo],
  'audio/mpeg': ['audio', FileAudio], 'audio/wav': ['audio', FileAudio],
  'audio/ogg': ['audio', FileAudio], 'audio/mp4': ['audio', FileAudio],
  'application/pdf': ['pdf', FileText], 'text/plain': ['text', FileText]
}

function sizeLabel(size) {
  if (size < 1024) return size + ' B'
  const unit = Math.min(4, Math.floor(Math.log2(size) / 10))
  return (size / 1024 ** unit).toFixed(1) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][unit]
}

function Preview({ row, close }) {
  const dialog = useRef(null)
  const [failed, setFailed] = useState(false)
  const [text, setText] = useState('')
  const [kind] = types[row.type] || []
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  useEffect(() => {
    if (kind !== 'text') return
    let active = true
    row.blob.slice(0, 256 * 1024).text().then(value => {
      if (active) setText(value + (row.size > 256 * 1024 ? '\n\nPreview limited to the first 256 KB.' : ''))
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [kind, row])
  return <dialog ref={dialog} className="ut-preview" aria-labelledby="ut-title" onCancel={close}>
    <div className="dialog-head">
      <h2 id="ut-title">{row.name}</h2>
      <button type="button" className="icon-button" onClick={close} aria-label="Close preview"><X size={20} /></button>
    </div>
    <div className="ut-media">
      {failed || !kind ? <p>This file can’t be previewed here. Download it to open it on your device.</p>
        : kind === 'image' ? <img src={row.url} alt={row.name} onError={() => setFailed(true)} />
        : kind === 'video' ? <video src={row.url} controls playsInline onError={() => setFailed(true)} />
        : kind === 'audio' ? <audio src={row.url} controls onError={() => setFailed(true)} />
        : kind === 'pdf' ? <iframe src={row.url} title={row.name} />
        : <pre>{text}</pre>}
    </div>
    <div className="ut-foot">
      <span>{sizeLabel(row.size)}</span>
      <a className="button primary" href={row.url} download={row.name}><Download size={16} />Download</a>
    </div>
  </dialog>
}

// Read one chunk at a time and keep only the original file reference for preview and download.
export function UploadTest() {
  const [rows, setRows] = useState([])
  const [preview, setPreview] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [role, setRole] = useState('uploader')
  const picker = useRef(null)
  const files = useRef(new Map())
  const running = useRef(false)
  const canUpload = role !== 'outside'
  useEffect(() => {
    const current = files.current
    return () => {
      for (const row of current.values()) if (row.url) URL.revokeObjectURL(row.url)
      current.clear()
    }
  }, [])

  function update(row, patch) {
    if (!files.current.has(row.id)) return
    Object.assign(row, patch)
    setRows(previous => previous.map(item => item.id === row.id ? { ...row } : item))
  }
  async function processQueue() {
    if (running.current) return
    running.current = true
    try {
      for (const row of files.current.values()) {
        if (!row.queued) continue
        const start = performance.now()
        update(row, { queued: false, eta: 'Estimating…' })
        try {
          let offset = 0
          while (offset < row.size) {
            const part = row.file.slice(offset, offset + chunkSize)
            const bytes = (await part.arrayBuffer()).byteLength
            if (!files.current.has(row.id)) break
            if (!bytes || bytes !== part.size) throw new Error('Incomplete read')
            offset += bytes
            const progress = uploadProgress(row.size, offset, offset, performance.now() - start)
            if (row.percent !== progress.percent || row.eta !== progress.eta) update(row, progress)
          }
          if (!files.current.has(row.id)) continue
          // Unknown types are downloadable, never interpreted as active page content.
          const blob = types[row.type] ? row.file : row.file.slice(0, row.size, 'application/octet-stream')
          update(row, { blob, url: URL.createObjectURL(blob), percent: 100, eta: '' })
        } catch {
          update(row, { error: 'Could not read this file. Remove it and try again.' })
        }
      }
    } finally {
      running.current = false
    }
  }
  function add(list) {
    if (!canUpload || !list.length) return
    const batch = Array.from(list, file => ({
      id: crypto.randomUUID(), file, name: file.name, size: file.size,
      type: Object.hasOwn(types, file.type) ? file.type : 'application/octet-stream',
      percent: 0, queued: true, eta: 'Waiting…'
    }))
    for (const row of batch) files.current.set(row.id, row)
    setRows(previous => [...batch.map(row => ({ ...row })), ...previous])
    void processQueue()
  }
  function remove(row) {
    files.current.delete(row.id)
    if (row.url) URL.revokeObjectURL(row.url)
    setRows(previous => previous.filter(item => item.id !== row.id))
  }

  return <section className="ut panel" aria-label="Upload test"
    onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
    <div className="ut-heading">
      <div><h2>Upload test</h2><p>Local test only. Times reflect file reading, not a transfer to Drive.</p></div>
      <label>Test as
        <select value={role} onChange={event => setRole(event.target.value)}>
          <option value="uploader">Assigned uploader</option>
          <option value="viewer">Project member</option>
          <option value="outside">No project access</option>
        </select>
      </label>
    </div>
    {canUpload && <div className={'ut-drop' + (dragging ? ' dragging' : '')}
      onDragOver={event => { event.preventDefault(); setDragging(true) }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
      onDrop={event => { event.preventDefault(); setDragging(false); add(event.dataTransfer.files) }}>
      <UploadCloud size={32} aria-hidden="true" />
      <strong>Drop files here</strong>
      <p>or choose files to start automatically</p>
      <input type="file" multiple hidden ref={picker} onChange={event => {
        add(event.target.files)
        event.target.value = ''
      }} />
      <button type="button" className="button primary" onClick={() => picker.current.click()}>Choose files</button>
      <small>Multiple files · Any size or format</small>
    </div>}
    {role === 'outside' ? <p className="ut-message" role="status">You don’t have access to this project’s files.</p>
      : <div className="ut-list">
        <div className="ut-list-head"><h2>Handoff files</h2><span>{rows.length} {rows.length === 1 ? 'file' : 'files'}</span></div>
        {!rows.length && <p className="ut-message">No files added yet.</p>}
        <ul>{rows.map(row => {
          const [, Icon = File] = types[row.type] || []
          return <li key={row.id}>
            <span className="tile orange"><Icon size={20} /></span>
            <div className="ut-info">
              <strong>{row.name}</strong>
              <small>{sizeLabel(row.size)} <span aria-hidden="true">·</span> {row.error
                ? <span className="ut-error" role="alert">{row.error}</span>
                : row.url ? <span className="ut-ready"><Check size={14} />Ready{!types[row.type] && ' · Download only'}</span>
                : row.queued ? 'Queued' : 'Uploading'}</small>
              <div className="ut-progress">
                <progress value={row.percent} max="100" aria-label={'Upload progress for ' + row.name} />
                <strong>{row.percent}%</strong>
                {!row.error && row.eta && <span>{row.eta}</span>}
              </div>
            </div>
            <div className="ut-actions">
              {row.url && <>
                {types[row.type] && <button type="button" className="button secondary" onClick={() => setPreview(row)}><Eye size={16} />Preview</button>}
                <a className="button secondary" href={row.url} download={row.name}><Download size={16} />Download</a>
              </>}
              {canUpload && <button type="button" className="icon-button" title={row.url || row.error ? 'Remove' : 'Cancel'} aria-label={(row.url || row.error ? 'Remove ' : 'Cancel ') + row.name} onClick={() => remove(row)}><Trash2 size={17} /></button>}
            </div>
          </li>
        })}</ul>
      </div>}
    {preview && <Preview row={preview} close={() => setPreview(null)} />}
  </section>
}
