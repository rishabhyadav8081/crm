import React, { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileAudio, FileText, Image, Play, Trash2, Clapperboard } from 'lucide-react'
import { displayFileName as displayName, previewType } from '../../shared/content-calendar.js'
import { calendarPath } from './content-upload.js'

const icons = { image: Image, video: Clapperboard, audio: FileAudio }
const fileUrl = (item, file, view = '') => '/api' + (item.path || calendarPath + '/' + item.id) + '/files/' + file.index + view

// Drive creates thumbnails a little after upload. Until then, show the file itself.
// `backdrop` fills the space around a picture with a blurred copy, so any shape fits a tile without being cut.
export function MediaThumb({ item, file, backdrop = false }) {
  const type = previewType(file.name)
  const steps = file.link ? [] : ['thumbnail', ...(type === 'image' || type === 'video' ? ['original'] : [])]
  const [step, setStep] = useState(0)
  const next = () => setStep(value => value + 1)
  const Icon = icons[type] || FileText
  const source = steps[step] && fileUrl(item, file, steps[step] === 'thumbnail' ? '/thumbnail' : '/view')
  const picture = source && !(steps[step] === 'original' && type === 'video')
  return <span className="cm-thumb">
    {backdrop && picture && <img className="cm-backdrop" alt="" loading="lazy" draggable={false} src={source} />}
    {!steps[step] ? <span className="cm-icon"><Icon size={24} aria-hidden="true" /></span>
      : steps[step] === 'original' && type === 'video' ? <video src={fileUrl(item, file, '/view') + '#t=0.1'} muted playsInline preload="metadata" tabIndex={-1} onError={next} />
        : <img alt="" loading="lazy" draggable={false} src={source} onError={next} />}
    {type === 'video' && steps[step] && <span className="cm-play"><Play size={16} fill="currentColor" aria-hidden="true" /></span>}
  </span>
}

// One file is shown whole. A set is shown as a grid, so it is clear that the posts belong together.
export function MediaCollage({ item, compact }) {
  const files = item.attachments
  if (!files.length) return null
  const limit = compact ? 3 : 4
  const shown = files.slice(0, limit)
  const extra = files.length - shown.length
  return <span className={'cm-collage cm-collage-' + shown.length + (compact ? ' cm-compact' : '')} aria-hidden="true">
    {shown.map((file, index) => <span className="cm-cell" key={file.index + file.name}><MediaThumb item={item} file={file} />
      {extra > 0 && index === shown.length - 1 && <span className="cm-more">+{extra + 1}</span>}</span>)}
  </span>
}

function Stage({ item, file }) {
  const type = previewType(file.name)
  const [failed, setFailed] = useState(0)
  const fail = () => setFailed(value => value + 1)
  const name = displayName(file.name)
  if (file.link) return <div className="cm-message"><ExternalLink size={26} aria-hidden="true" /><p>This is a Google Drive link. Open it in Drive to see the content.</p></div>
  const url = fileUrl(item, file, '/view')
  if (!failed) {
    if (type === 'image') return <img src={url} alt={name} onError={fail} />
    if (type === 'video') return <video src={url} controls playsInline preload="metadata" aria-label={name} onError={fail} />
    if (type === 'audio') return <audio src={url} controls aria-label={name} onError={fail} />
    if (type === 'pdf') return <iframe src={url} title={name} />
  }
  // Formats such as PSD and HEIC do not open in a browser, but Drive can usually picture them.
  if (type !== 'video' && type !== 'audio' && failed < 2) return <img src={fileUrl(item, file, '/thumbnail?size=large')} alt={name} onError={() => setFailed(2)} />
  return <div className="cm-message"><FileText size={26} aria-hidden="true" /><p>{type === 'video' ? 'This browser cannot play this video format. Download it to watch it.' : 'This file cannot be previewed here. Download it to open it.'}</p></div>
}

export function MediaGallery({ item, canRemove, busy, remove }) {
  const files = item.attachments
  const [selected, setSelected] = useState(0)
  const position = Math.min(selected, files.length - 1)
  const file = files[position]
  const several = files.length > 1
  const move = by => setSelected((position + by + files.length) % files.length)
  return <div className="cm-gallery">
    <div className="cm-stage">
      <Stage key={file.index + file.name} item={item} file={file} />
    </div>
    <div className="cm-bar">
      {several && <div className="cm-nav"><button type="button" className="icon-button" aria-label="Previous file" onClick={() => move(-1)}><ChevronLeft size={18} /></button>
        <span>{position + 1} / {files.length}</span>
        <button type="button" className="icon-button" aria-label="Next file" onClick={() => move(1)}><ChevronRight size={18} /></button></div>}
      <span className="cm-name" title={file.name}>{displayName(file.name)}</span>
      {file.link ? <a className="button secondary" href={fileUrl(item, file)} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Open in Drive</a>
        : <a className="button secondary" href={fileUrl(item, file)} download><Download size={15} />Download</a>}
      {canRemove && <button type="button" className="icon-button" disabled={busy} aria-label={'Remove ' + displayName(file.name)} onClick={() => remove(file)}><Trash2 size={16} /></button>}
    </div>
    {several && <ul className="cm-grid">{files.map((entry, index) => <li key={entry.index + entry.name}>
      <button type="button" aria-label={'Show ' + displayName(entry.name)} aria-pressed={index === position} onClick={() => setSelected(index)}>
        <MediaThumb item={item} file={entry} /><span className="cm-number">{index + 1}</span></button></li>)}</ul>}
  </div>
}

// Shows a chosen file before it is uploaded.
export function LocalMedia({ file }) {
  const type = previewType(file.name)
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (type !== 'image' && type !== 'video') return
    const value = URL.createObjectURL(file)
    setUrl(value)
    setFailed(false)
    return () => URL.revokeObjectURL(value)
  }, [file, type])
  const Icon = icons[type] || FileText
  return <span className="cm-local">{!url || failed ? <span className="cm-icon"><Icon size={26} aria-hidden="true" /></span>
    : type === 'video' ? <video src={url} controls playsInline preload="metadata" aria-label={file.name} onError={() => setFailed(true)} />
      : <img src={url} alt={file.name} onError={() => setFailed(true)} />}</span>
}
