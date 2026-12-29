import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus, FileText, Files, Image, Inbox, Layers, Plus, Trash2, Upload } from 'lucide-react'
import { contentKinds, contentPlatforms, itemClients } from '../../shared/content-calendar.js'
import { calendarPath, fileProblem, uploadContentFile } from './content-upload.js'
import { kindIcons } from './ContentCalendarGrid.jsx'
import { api, Dialog, today } from './ui.jsx'

export const kindLabels = { video: 'Video', graphic: 'Graphic', other: 'Other' }
const kindOf = file => file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'graphic' : 'other'
const cleanName = name => name.replace(/\.[a-z\d]{1,12}$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 160) || 'Untitled'

export function DropBox({ choose, label }) {
  const picker = useRef(null)
  const [over, setOver] = useState(false)
  return <div className={'cc-drop' + (over ? ' cc-drop-over' : '')} onDragOver={event => { event.preventDefault(); setOver(true) }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false) }}
    onDrop={event => { event.preventDefault(); setOver(false); choose(event.dataTransfer.files) }}>
    <input type="file" multiple hidden ref={picker} onChange={event => { choose(event.target.files); event.target.value = '' }} />
    <Upload size={22} aria-hidden="true" /><strong>{label}</strong>
    <button type="button" className="button secondary" onClick={() => picker.current.click()}>Choose files</button>
  </div>
}

// Drive needs a little time to create a thumbnail, so fall back to an icon.
export function Thumbnail({ item, file, large }) {
  const [failed, setFailed] = useState(false)
  const Icon = kindIcons[item.kind] || FileText
  return <span className={'cc-thumb' + (large ? ' cc-thumb-large' : '')} aria-hidden="true">
    {failed || !file || file.link ? <Icon size={large ? 30 : 20} />
      : <img alt="" loading="lazy" draggable={false} src={'/api' + calendarPath + '/' + item.id + '/files/' + file.index + '/thumbnail' + (large ? '?size=large' : '')} onError={() => setFailed(true)} />}
  </span>
}

function LocalPreview({ file }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const kind = kindOf(file)
  useEffect(() => {
    if (kind === 'other') return
    const value = URL.createObjectURL(file)
    setUrl(value)
    return () => URL.revokeObjectURL(value)
  }, [file, kind])
  const Icon = kindIcons[kind]
  return <span className="cc-thumb" aria-hidden="true">{url && !failed ? kind === 'video'
    ? <video src={url + '#t=0.1'} muted playsInline preload="metadata" onError={() => setFailed(true)} />
    : <img alt="" src={url} onError={() => setFailed(true)} /> : <Icon size={20} />}</span>
}

export function DropDialog({ initialFiles = [], client, clients, settings, close, saved }) {
  const [files, setFiles] = useState(() => initialFiles.map(file => ({ file, title: cleanName(file.name) })))
  const [mode, setMode] = useState('')
  const [title, setTitle] = useState('')
  const [clientId, setClientId] = useState(client || '')
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const jobs = useRef(null)
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])
  const several = files.length > 1
  const separate = several && mode === 'single'
  const working = Boolean(progress?.active)

  function add(list) {
    const added = Array.from(list)
    const problem = fileProblem(added, files.length)
    setError(problem)
    if (!problem) setFiles(current => [...current, ...added.map(file => ({ file, title: cleanName(file.name) }))])
  }
  // Each job is one item in the box. Finished steps are remembered, so Retry never adds content twice.
  async function run() {
    const abort = new AbortController()
    controller.current = abort
    setError('')
    const total = jobs.current.reduce((count, job) => count + job.files.length, 0)
    const report = value => setProgress({ active: true, total, done: jobs.current.reduce((count, job) => count + job.uploaded, 0), ...value })
    try {
      for (const job of jobs.current) {
        if (job.complete) continue
        report({ name: job.details.title, percent: 0, eta: 'Starting…' })
        if (!job.id) job.id = (await api(calendarPath + '/box', 'POST', job.details)).id
        while (job.uploaded < job.files.length) {
          const file = job.files[job.uploaded]
          await uploadContentFile({ itemId: job.id, file, session: job.session, chunkSize: settings.chunkSize, signal: abort.signal,
            onSession: session => { job.session = session }, onProgress: value => report({ name: file.name, ...value }) })
          job.session = undefined
          job.uploaded++
        }
        await api(calendarPath + '/' + job.id + '/box-ready', 'PUT')
        job.complete = true
      }
      await saved(jobs.current.length)
    } catch (problem) {
      if (abort.signal.aborted) return
      const current = jobs.current.find(job => !job.complete)
      if (problem.status === 404 && current) current.session = undefined
      setError(problem.message || 'Upload interrupted.')
      setProgress(value => ({ ...value, active: false }))
    }
  }
  function submit(event) {
    event.preventDefault()
    if (!files.length) return setError('Drop at least one file.')
    if (several && !mode) return setError('Choose whether these files are a set or single posts.')
    const make = (rows, name, isSet) => ({ files: rows.map(row => row.file), uploaded: 0,
      details: { title: name.trim(), clientId, kind: kindOf(rows[0].file), isSet } })
    jobs.current = separate ? files.map(row => make([row], row.title, false)) : [make(files, title, several)]
    void run()
  }
  return <Dialog title="Drop content" close={() => jobs.current?.some(job => job.id) ? saved(0) : close()} busy={working} className="cc-dialog">
    {progress ? <div className="detail-body cc-detail">
      <div className="cc-upload" role="status"><strong>{progress.name}</strong>
        <progress max="100" value={progress.percent || 0} aria-label="Upload progress" />
        <span>{progress.active ? progress.percent + '% · ' + progress.eta : 'Paused'} · File {Math.min(progress.done + 1, progress.total)} of {progress.total}</span></div>
      {error && <p className="error" role="alert">{error}</p>}
      {progress.active ? <p>Keep this page open until the upload finishes.</p>
        : <div className="dialog-actions"><button type="button" className="button primary" onClick={run}>Retry</button></div>}
    </div> : <form className="form-grid" onSubmit={submit}>
      <label className="wide">Client<select required value={clientId} onChange={event => setClientId(event.target.value)}>
        <option value="">Select client</option>{clients.map(entry => <option key={entry._id} value={entry._id}>{entry.title}</option>)}</select></label>
      {!separate && <label className="wide">{several ? 'Title for the set' : 'Title'}<input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} placeholder="e.g. Diwali offer" /></label>}
      <div className="wide cc-form-files">
        {settings?.enabled ? <DropBox choose={add} label={files.length ? 'Drop more files here' : 'Drop your finished files here'} />
          : settings && <p className="error">Google Drive uploads are not connected. Ask your admin to check the Drive connection.</p>}
      </div>
      {several && <fieldset className="wide cc-mode"><legend>How should these {files.length} files be posted?</legend>
        <label><input type="radio" name="mode" checked={mode === 'set'} onChange={() => { setMode('set'); setError('') }} /><span><strong><Layers size={16} aria-hidden="true" />Set of posts</strong>They go out together and always move as one.</span></label>
        <label><input type="radio" name="mode" checked={mode === 'single'} onChange={() => { setMode('single'); setError('') }} /><span><strong><Files size={16} aria-hidden="true" />Single posts</strong>Each file is its own post with its own date.</span></label>
      </fieldset>}
      {!!files.length && <ul className="cc-files wide">{files.map((row, index) => <li key={index}>
        <LocalPreview file={row.file} />
        {separate ? <input aria-label={'Title for ' + row.file.name} required maxLength={160} value={row.title}
          onChange={event => setFiles(current => current.map((value, position) => position === index ? { ...value, title: event.target.value } : value))} />
          : <span>{row.file.name}</span>}
        <button type="button" className="icon-button" aria-label={'Remove ' + row.file.name} onClick={() => setFiles(current => current.filter((_row, position) => position !== index))}><Trash2 size={16} /></button>
      </li>)}</ul>}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={!settings?.enabled}>{separate ? 'Add ' + files.length + ' posts to the box' : several && mode === 'set' ? 'Add set to the box' : 'Add to the box'}</button></div>
    </form>}
  </Dialog>
}

// Used when content is dropped on a date, and to change the caption or date later.
export function ScheduleDialog({ item, date, names, close, save }) {
  const clients = itemClients(item)
  const single = clients.length === 1
  const existing = item.destinations.map(value => value.platform)
  const [platforms, setPlatforms] = useState(existing.length ? [...new Set(existing)] : ['Instagram'])
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const isPosted = platform => item.destinations.some(value => value.platform === platform && value.status === 'posted')
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (!platforms.length) return setError('Choose at least one platform.')
    setWorking(true)
    setError('')
    try { await save({ date: item.locked ? item.date : form.get('date'), description: form.get('description'), ...(single ? { platforms } : {}) }) }
    catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={item.date ? 'Edit schedule' : 'Schedule content'} context={clients.map(id => names[id] || 'Unknown client').join(', ')} close={close} busy={working} className="cc-dialog">
    <form className="form-grid" onSubmit={submit}>
      <div className="wide cc-schedule-head"><Thumbnail item={item} file={item.attachments[0]} /><span><strong>{item.title}</strong>
        {item.isSet && <small><Layers size={14} aria-hidden="true" />Set of {item.attachments.length}. All of them are posted together.</small>}</span></div>
      <label className="wide">Posting date<input name="date" type="date" required disabled={item.locked} defaultValue={date || item.date || today()} /></label>
      <label className="wide">Description<textarea name="description" rows={5} maxLength={5000} defaultValue={item.description} placeholder="Caption, hashtags and any notes for the post" /></label>
      {single && <fieldset className="wide cc-destinations"><legend>Platforms</legend><div className="cc-platforms">
        {[...new Set([...contentPlatforms, ...existing])].map(platform => <label key={platform}><input type="checkbox" checked={platforms.includes(platform)} disabled={isPosted(platform)}
          onChange={() => setPlatforms(current => current.includes(platform) ? current.filter(value => value !== platform) : [...current, platform])} />{platform}</label>)}</div></fieldset>}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>{working ? 'Saving…' : item.date ? 'Save changes' : 'Add to calendar'}</button></div>
    </form>
  </Dialog>
}

export function BoxEditDialog({ item, clients, close, save }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    setWorking(true)
    try { await save(Object.fromEntries(new FormData(event.currentTarget))) }
    catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title="Edit content" close={close} busy={working} className="cc-dialog">
    <form className="form-grid" onSubmit={submit}>
      <label className="wide">Title<input name="title" required maxLength={160} defaultValue={item.title} /></label>
      <label>Client<select name="clientId" required defaultValue={itemClients(item)[0]}>{clients.map(entry => <option key={entry._id} value={entry._id}>{entry.title}</option>)}</select></label>
      <label>Type<select name="kind" defaultValue={item.kind}>{contentKinds.map(kind => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}</select></label>
      <label className="wide">Description<textarea name="description" rows={4} maxLength={5000} defaultValue={item.description} /></label>
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>Save changes</button></div>
    </form>
  </Dialog>
}

export function ContentBox({ items, names, client, setClient, canAdd, canArrange, dragging, startDrag, endDrag, returnItem, addFiles, onSelect, onSchedule }) {
  const [over, setOver] = useState(false)
  const counts = useMemo(() => {
    const result = {}
    for (const item of items) for (const id of itemClients(item)) result[id] = (result[id] || 0) + 1
    return Object.entries(result).sort(([a], [b]) => (names[a] || '').localeCompare(names[b] || ''))
  }, [items, names])
  const visible = items.filter(item => !client || itemClients(item).includes(client))
  // Accept files from the computer, and scheduled content that is dragged back.
  const accepts = event => dragging ? Boolean(dragging.date) : canAdd && event.dataTransfer.types.includes('Files')
  return <aside className={'panel cc-box' + (over ? ' cc-box-over' : '')} aria-label="Content box"
    onDragOver={event => { if (accepts(event)) { event.preventDefault(); setOver(true) } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false) }}
    onDrop={event => {
      setOver(false)
      if (!accepts(event)) return
      event.preventDefault()
      if (dragging) returnItem(dragging)
      else addFiles(Array.from(event.dataTransfer.files))
    }}>
    <div className="cc-box-head"><h2><Inbox size={18} aria-hidden="true" />Content box <span>{items.length}</span></h2>
      {canAdd && <button type="button" className="button primary" onClick={() => addFiles([])}><Plus size={16} />Drop content</button>}</div>
    <label className="cc-filter">Client<select value={client} onChange={event => setClient(event.target.value)}>
      <option value="">All clients ({items.length})</option>
      {client && !counts.some(([id]) => id === client) && <option value={client}>{names[client] || 'Unknown client'} (0)</option>}
      {counts.map(([id, count]) => <option key={id} value={id}>{names[id] || 'Unknown client'} ({count})</option>)}</select></label>
    {visible.length ? <>{canArrange && <p className="cc-box-hint"><span className="cc-hint-mouse">Drag content onto a date to schedule it.</span><span className="cc-hint-touch">Tap the calendar button to schedule content.</span></p>}
      <ul className="cc-box-list">{visible.map(item => <li key={item.id} className={'cc-box-item' + (item.isSet ? ' cc-box-set' : '') + (dragging?.id === item.id ? ' cc-dragging' : '')}
        draggable={item.canSchedule && item.ready} onDragStart={event => startDrag(event, item)} onDragEnd={endDrag}>
        <Thumbnail item={item} file={item.attachments[0]} />
        <button type="button" className="cc-box-open" onClick={() => onSelect(item)}>
          <strong>{item.title}</strong><span>{itemClients(item).map(id => names[id] || 'Unknown client').join(', ')}</span>
          <small>{item.isSet ? <><Layers size={13} aria-hidden="true" />Set of {item.attachments.length}</> : kindLabels[item.kind]}{!item.ready && ' · Not ready yet'}</small></button>
        {item.canSchedule && item.ready && <button type="button" className="icon-button" aria-label={'Schedule ' + item.title} title="Schedule" onClick={() => onSchedule(item)}><CalendarPlus size={18} /></button>}
      </li>)}</ul></>
      : <div className="cc-box-empty"><Image size={22} aria-hidden="true" /><p>{items.length ? 'Nothing here for this client.' : canAdd ? 'Nothing is waiting. Drop finished files here.' : 'Nothing is waiting.'}</p></div>}
  </aside>
}
