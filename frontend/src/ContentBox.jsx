import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus, ClipboardList, Clapperboard, Files, FolderUp, FolderKanban, Image, Inbox, Layers, Plus, Trash2, Upload } from 'lucide-react'
import { cleanFileName, contentKinds, contentPlatforms, itemClients, previewType } from '../../shared/content-calendar.js'
import { BulkUpload } from './BulkUpload.jsx'
import { isZip } from './unzip.js'
import { calendarPath, fileProblem, uploadContentFile } from './content-upload.js'
import { LocalMedia, MediaCollage, MediaThumb } from './ContentMedia.jsx'
import { contentApproved } from '../../shared/work.js'
import { api, Dialog, today } from './ui.jsx'

export const kindLabels = { video: 'Video', graphic: 'Graphic', other: 'Other' }
export const kindOf = file => file.type.startsWith('video/') || previewType(file.name) === 'video' ? 'video' : file.type.startsWith('image/') ? 'graphic' : 'other'
const cleanName = (name, task) => ((task ? task.title.slice(0, 100) + ' - ' : '') + cleanFileName(name)).slice(0, 160)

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

export function PostMode({ count, mode, setMode }) {
  return <fieldset className="wide cc-mode"><legend>How should these {count} files be posted?</legend>
    <label><input type="radio" name="mode" checked={mode === 'set'} onChange={() => setMode('set')} /><span><strong><Layers size={16} aria-hidden="true" />Set of posts</strong>They go out together and always move as one.</span></label>
    <label><input type="radio" name="mode" checked={mode === 'single'} onChange={() => setMode('single')} /><span><strong><Files size={16} aria-hidden="true" />Single posts</strong>Each file is its own post with its own date.</span></label>
  </fieldset>
}

// Sends files to the content box. Each job is one item there: { files, details, uploaded: 0 }.
// Finished steps are remembered, so Retry never adds content twice.
export function useUploads(settings, saved) {
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const jobs = useRef(null)
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])
  async function retry() {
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
          // A short network or Drive problem is waited out, so one slip does not stop a long upload.
          for (let attempt = 0; ; attempt++) {
            try {
              await uploadContentFile({ itemId: job.id, file, session: job.session, chunkSize: settings.chunkSize, signal: abort.signal,
                onSession: session => { job.session = session }, onProgress: value => report({ name: file.name, ...value }) })
              break
            } catch (problem) {
              if (abort.signal.aborted || problem.setup || attempt >= 3 || (problem.status && problem.status < 500 && problem.status !== 404)) throw problem
              if (problem.status === 404) job.session = undefined
              report({ name: file.name, percent: 0, eta: 'Trying again…' })
              await new Promise(resolve => setTimeout(resolve, [1500, 4000, 9000][attempt]))
            }
          }
          job.session = undefined
          job.uploaded++
        }
        await api(calendarPath + '/' + job.id + (job.later ? '/box-save' : '/box-ready'), 'PUT')
        job.complete = true
      }
      await saved(jobs.current.filter(job => !job.later).length, jobs.current.filter(job => job.later).length)
    } catch (problem) {
      if (abort.signal.aborted) return
      const current = jobs.current.find(job => !job.complete)
      if (problem.status === 404 && current) current.session = undefined
      setError(problem.message || 'Upload interrupted.')
      setProgress(value => ({ ...value, active: false }))
    }
  }
  // Closing after a problem takes away the post that has no files yet. Everything that was sent stays.
  async function leave(close) {
    if (!jobs.current) return close()
    const empty = jobs.current.filter(job => job.id && !job.complete && !job.uploaded)
    for (const job of empty) await api(calendarPath + '/' + job.id, 'DELETE', { version: 0 }).catch(() => {})
    const sent = jobs.current.filter(job => job.complete && !job.later).length, kept = jobs.current.filter(job => job.complete && job.later).length
    return saved(sent, kept)
  }
  const start = list => { jobs.current = list; void retry() }
  return { jobs, progress, error, setError, working: Boolean(progress?.active), start, retry, leave }
}
// What to tell people after an upload.
export const sentNotice = (sent, kept = 0) => [sent && (sent === 1 ? 'Sent for approval.' : sent + ' posts sent for approval.'), kept && (kept === 1 ? '1 extra post is saved for a later task.' : kept + ' extra posts are saved for a later task.')].filter(Boolean).join(' ')
export function UploadProgress({ progress, error, retry }) {
  return <div className="detail-body cc-detail">
    <div className="cc-upload" role="status"><strong>{progress.name}</strong>
      <progress max={progress.total} value={progress.done + (progress.percent || 0) / 100} aria-label="Upload progress" />
      <span>{progress.active ? progress.percent + '% · ' + progress.eta : 'Paused'} · File {Math.min(progress.done + 1, progress.total)} of {progress.total}</span></div>
    {error && <p className="error" role="alert">{error}</p>}
    {progress.active ? <p>Keep this page open until the upload finishes.</p>
      : <div className="dialog-actions"><button type="button" className="button primary" onClick={retry}>Retry</button></div>}
  </div>
}

// A task fills in the title and client, so its files arrive in the box under the task's name.
// `options` are the person's own projects and open tasks, so work can be filed under one of them.
export function DropDialog({ user, initialFiles = [], task, client, clients, options, settings, close, saved }) {
  const [bulk, setBulk] = useState(() => initialFiles.some(isZip) ? initialFiles : null)
  const [files, setFiles] = useState(() => initialFiles.map(file => ({ file, title: cleanName(file.name, task) })))
  const [mode, setMode] = useState('')
  const [title, setTitle] = useState(task?.title || '')
  const [clientId, setClientId] = useState(task?.client || client || '')
  const [under, setUnder] = useState('')
  const { progress, error, setError, working, start, retry, leave } = useUploads(settings, saved)
  const several = files.length > 1
  const separate = several && mode === 'single'
  const tasks = (options?.tasks || []).filter(entry => entry.client === clientId), projects = (options?.projects || []).filter(entry => entry.client === clientId)

  function add(list) {
    const added = Array.from(list)
    // A ZIP is opened and arranged in Bulk upload, with the files that are already here.
    if (added.some(isZip)) return setBulk([...files.map(row => row.file), ...added])
    const problem = fileProblem(added, files.length)
    setError(problem)
    if (!problem) setFiles(current => [...current, ...added.map(file => ({ file, title: cleanName(file.name, task) }))])
  }
  function submit(event) {
    event.preventDefault()
    if (!files.length) return setError('Drop at least one file.')
    if (several && !mode) return setError('Choose whether these files are a set or single posts.')
    const make = (rows, name, isSet) => ({ files: rows.map(row => row.file), uploaded: 0,
      details: { title: name.trim(), clientId, kind: kindOf(rows[0].file), isSet, ...(task ? { taskId: task._id } : under ? { [under.startsWith('task:') ? 'taskId' : 'projectId']: under.slice(under.indexOf(':') + 1) } : {}) } })
    start(separate ? files.map(row => make([row], row.title, false)) : [make(files, title, several)])
  }
  if (bulk) return <BulkUpload user={user} initialFiles={bulk} task={task} client={clientId} clients={clients} settings={settings} close={close} saved={saved} />
  return <Dialog title={task ? 'Send finished files' : 'Drop finished work'} context={task?.title} close={() => leave(close)} busy={working} className="cc-dialog">
    {progress ? <UploadProgress progress={progress} error={error} retry={retry} /> : <form className="form-grid" onSubmit={submit}>
      <label className="wide">Client<select required disabled={Boolean(task?.client)} value={clientId} onChange={event => { setClientId(event.target.value); setUnder('') }}>
        <option value="">Select client</option>{clients.map(entry => <option key={entry._id} value={entry._id}>{entry.title}</option>)}</select></label>
      {!task && clientId && (tasks.length > 0 || projects.length > 0) && <label className="wide">What is this for?<select value={under} onChange={event => { setUnder(event.target.value); const chosen = tasks.find(entry => 'task:' + entry._id === event.target.value); if (chosen && !title) setTitle(chosen.title) }}>
        <option value="">Something else</option>{!!tasks.length && <optgroup label="Your tasks">{tasks.map(entry => <option key={entry._id} value={'task:' + entry._id}>{entry.title}</option>)}</optgroup>}
        {!!projects.length && <optgroup label="Projects">{projects.map(entry => <option key={entry._id} value={'project:' + entry._id}>{entry.title}</option>)}</optgroup>}</select></label>}
      {!separate && <label className="wide">{several ? 'Title for the set' : 'Title'}<input required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} placeholder="e.g. Diwali offer" /></label>}
      <div className="wide cc-form-files">
        {settings?.enabled ? <DropBox choose={add} label={files.length ? 'Drop more files here' : 'Drop your finished files here'} />
          : settings && <p className="error">Google Drive uploads are not connected. Ask your admin to check the Drive connection.</p>}
      </div>
      {several && <PostMode count={files.length} mode={mode} setMode={value => { setMode(value); setError('') }} />}
      {!!files.length && <ul className="cm-tiles wide">{files.map((row, index) => <li key={index}>
        <LocalMedia file={row.file} />
        {separate ? <input aria-label={'Title for ' + row.file.name} required maxLength={160} value={row.title}
          onChange={event => setFiles(current => current.map((value, position) => position === index ? { ...value, title: event.target.value } : value))} />
          : <span>{row.file.name}</span>}
        <button type="button" className="icon-button" aria-label={'Remove ' + row.file.name} onClick={() => setFiles(current => current.filter((_row, position) => position !== index))}><Trash2 size={16} /></button>
      </li>)}</ul>}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={!settings?.enabled}>{separate ? 'Send ' + files.length + ' posts for approval' : several && mode === 'set' ? 'Send set for approval' : 'Send for approval'}</button></div>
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
      <div className="wide cc-schedule-head"><MediaCollage item={item} /><span><strong>{item.title}</strong>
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

export function ContentBox({ team = [], setInBox, items, names, client, setClient, canAdd, canArrange, dragging, startDrag, endDrag, returnItem, addFiles, addBulk, onSelect, onSchedule }) {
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
    onPointerEnter={event => { if (event.pointerType === 'mouse') setInBox(true) }} onPointerLeave={() => setInBox(false)}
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
      </div>
    {canAdd && <div className="cc-box-add"><button type="button" className="button primary" onClick={() => addFiles([])}><Plus size={16} />Drop content</button><button type="button" className="button secondary" onClick={addBulk}><FolderUp size={16} />Bulk upload</button></div>}
    <select className="cc-box-filter" aria-label="Filter by client" value={client} onChange={event => setClient(event.target.value)}>
      <option value="">All clients ({items.length})</option>
      {client && !counts.some(([id]) => id === client) && <option value={client}>{names[client] || 'Unknown client'} (0)</option>}
      {counts.map(([id, count]) => <option key={id} value={id}>{names[id] || 'Unknown client'} ({count})</option>)}</select>
    {visible.length ? <>{canArrange && <p className="cc-box-hint"><span className="cc-hint-mouse">Drag content onto a date to schedule it.</span><span className="cc-hint-touch">Tap the calendar button to schedule content.</span></p>}
      <ul className="cc-box-list">{visible.map(item => <li key={item.id} className={'cc-box-item' + (item.isSet ? ' cc-box-set' : '') + (dragging?.id === item.id ? ' cc-dragging' : '')}
        draggable={item.canSchedule && item.ready} onDragStart={event => startDrag(event, item)} onDragEnd={endDrag}>
        <div className="cc-box-action">{item.canSchedule && item.ready && <button type="button" className="icon-button" aria-label={'Schedule ' + item.title} title="Schedule" onClick={() => onSchedule(item)}><CalendarPlus size={16} /></button>}</div>
        <button type="button" className="cc-box-open" onClick={() => onSelect(item)}>
          <span className="cc-cover">{item.attachments[0] && <MediaThumb item={item} file={item.attachments[0]} backdrop />}
            {item.isSet && <span className="cc-count"><Layers size={12} aria-hidden="true" />Set of {item.attachments.length}</span>}</span>
          <strong title={item.title}>{item.title}</strong><span className="cc-box-client">{itemClients(item).map(id => names[id] || 'Unknown client').join(', ')}</span>
          <span className="cc-source">By {team.find(person => person._id === item.createdBy)?.name || 'a former team member'}</span>
          {!item.ready ? <small>{item.awaitingApproval ? 'In project review' : item.review?.state === 'rejected' ? 'Sent back' : 'Not ready yet'}</small> : !contentApproved(item) && <small>Waiting for approval</small>}
          {!!item.usedIn?.length && <span className="cc-source"><Clapperboard size={13} aria-hidden="true" />{item.usedIn[0].posted ? 'Posted with ' : 'Goes out with '}“{item.usedIn[0].title}”</span>}
          {item.source && <span className="cc-source">{item.source.type === 'task' ? <ClipboardList size={13} aria-hidden="true" /> : <FolderKanban size={13} aria-hidden="true" />}{item.source.type === 'task' ? 'From task' : 'From project'}{!item.title.startsWith(item.source.title) && ': ' + item.source.title}</span>}</button>
      </li>)}</ul></>
      : <div className="cc-box-empty"><Image size={22} aria-hidden="true" /><p>{items.length ? 'Nothing here for this client.' : canAdd ? 'Nothing is waiting. Drop finished files here.' : 'Nothing is waiting.'}</p></div>}
  </aside>
}
