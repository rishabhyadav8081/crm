import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ClipboardPlus, Download, FolderOpen, FolderPlus, Pencil, Trash2 } from 'lucide-react'
import { displayFileName } from '../../shared/content-calendar.js'
import { DropBox } from './ContentBox.jsx'
import { MediaGallery, MediaThumb } from './ContentMedia.jsx'
import { uploadContentFile } from './content-upload.js'
import { TaskForm } from './Tasks.jsx'
import { api, Badge, Dialog, Empty, formatDate } from './ui.jsx'
import './content-calendar.css'
import './work.css'

const asItem = folder => ({ id: folder._id, path: '/media/' + folder._id, attachments: folder.files })
export function FolderFiles({ folder }) {
  const item = asItem(folder)
  if (!folder.files.length) return <p className="wb-note">No files yet.</p>
  return <ul className="cf-files">{folder.files.map(file => <li key={file.index}><span className="cf-thumb"><MediaThumb item={item} file={file} /></span><span title={displayFileName(file.name)}>{displayFileName(file.name)}</span>
    <a className="icon-button" href={'/api' + item.path + '/files/' + file.index} {...(file.link ? { target: '_blank', rel: 'noopener noreferrer' } : { download: true })} aria-label={(file.link ? 'Open ' : 'Download ') + displayFileName(file.name)}><Download size={16} /></a></li>)}</ul>
}
// Uploads one file after another. A failed file keeps its place, so Retry continues from there.
function FolderUploader({ folder, settings, reload, setBusy }) {
  const [upload, setUpload] = useState(null)
  const [error, setError] = useState('')
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])
  async function send(files, session) {
    const abort = new AbortController()
    controller.current = abort
    setBusy(true); setError('')
    let remaining = files
    try {
      while (remaining.length) {
        await uploadContentFile({ target: '/media/' + folder._id, file: remaining[0], session, chunkSize: settings.chunkSize, signal: abort.signal, onSession: value => { session = value }, onProgress: value => setUpload({ files: remaining, total: files.length, session, active: true, ...value }) })
        session = undefined
        remaining = remaining.slice(1)
        await reload()
      }
      setUpload(null)
    } catch (problem) { if (!abort.signal.aborted) { setError(problem.message || 'Upload interrupted.'); setUpload({ files: remaining, session: problem.status === 404 ? undefined : session, active: false }) } }
    finally { if (!abort.signal.aborted) setBusy(false) }
  }
  async function link(event) {
    event.preventDefault()
    const form = event.currentTarget
    setError('')
    try { await api('/media/' + folder._id + '/links', 'POST', Object.fromEntries(new FormData(form))); form.reset(); await reload() } catch (problem) { setError(problem.message) }
  }
  return <>{!upload && settings?.enabled && <DropBox choose={list => { const files = Array.from(list); if (files.length) void send(files) }} label="Drop photos and videos here" />}
    {upload && <div className="cc-upload" role="status"><span><strong>{upload.files[0].name}</strong>{upload.files.length > 1 && <small> and {upload.files.length - 1} more</small>}</span>
      {upload.active ? <><progress max="100" value={upload.percent || 0} aria-label="Upload progress" /><span>{upload.percent || 0}% · {upload.eta}. Keep this page open.</span></>
        : <div className="cc-upload-actions"><button type="button" className="button secondary" onClick={() => send(upload.files, upload.session)}>Retry</button><button type="button" className="text-button" onClick={() => { setUpload(null); setError('') }}>Cancel upload</button></div>}</div>}
    {!upload && <details open={settings?.enabled === false ? true : undefined}><summary>Add a Google Drive link instead</summary><form className="handoff-link-fields" onSubmit={link}><label>Name<input name="name" required maxLength={200} /></label><label>Google Drive link<input name="url" required maxLength={1000} placeholder="https://drive.google.com/…" /></label><button className="button secondary">Add link</button></form></details>}
    {error && <p className="error" role="alert">{error}</p>}</>
}
function FolderForm({ folder, shoots, close, save }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true)
    try { await save(form) } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={folder ? 'Rename folder' : 'New folder'} close={close} busy={working}><form className="form-grid" onSubmit={submit}>
    <label className="wide">Folder name<input name="title" required maxLength={120} defaultValue={folder?.title} placeholder="e.g. Site walkthrough" /></label>
    {!folder && !!shoots?.length && <label className="wide">Shoot<small>Optional</small><select name="shoot"><option value="">No shoot</option>{shoots.map(shoot => <option key={shoot._id} value={shoot._id}>{shoot.title}, {formatDate(shoot.date)}</option>)}</select></label>}
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" onClick={close}>Cancel</button><button className="button primary" disabled={working}>Save</button></div></form></Dialog>
}

// The camera team's folders. People who assign work can turn a folder into a task.
export function CameraFiles({ user, shoots, assign, team = [], options, go }) {
  const [folders, setFolders] = useState(null)
  const [settings, setSettings] = useState(null)
  const [selected, setSelected] = useState('')
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [person, setPerson] = useState('')
  const load = useCallback(() => api('/media').then(value => { setFolders(value); setError('') }).catch(problem => setError(problem.message)), [])
  useEffect(() => { void load(); api('/handoff-drive').then(setSettings).catch(() => setSettings({ enabled: false })) }, [load])
  const folder = folders?.find(entry => entry._id === selected)
  const owners = [...new Map((folders || []).map(entry => [entry.createdBy, entry.createdByName]))]
  const visible = (folders || []).filter(entry => !person || entry.createdBy === person)
  const canAdd = folder && (folder.createdBy === user._id || assign)
  async function remove() {
    try { await api('/media/' + folder._id, 'DELETE'); setSelected(''); await load() } catch (problem) { setError(problem.message) }
  }
  return <>
    <div className="cf-bar">{assign && owners.length > 1 ? <label className="cc-filter">Camera person<select value={person} onChange={event => setPerson(event.target.value)}><option value="">Everyone</option>{owners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label> : <span />}
      <button type="button" className="button primary" onClick={() => setDialog({ mode: 'new' })}><FolderPlus size={17} />New folder</button></div>
    {error && !folder && <p className="error" role="alert">{error}</p>}
    {!folders ? !error && <p role="status">Loading folders…</p> : visible.length ? <ul className="cf-grid">{visible.map(entry => <li key={entry._id}><button type="button" className="panel" onClick={() => { setError(''); setSelected(entry._id) }}>
      <span className="cf-cover">{entry.files.slice(0, 4).map(file => <span key={file.index}><MediaThumb item={asItem(entry)} file={file} /></span>)}{!entry.files.length && <FolderOpen size={28} aria-hidden="true" />}</span>
      <strong>{entry.title}</strong><span className="wb-note">{entry.files.length === 1 ? '1 file' : entry.files.length + ' files'} · {formatDate(entry.createdAt)}</span>
      {assign && <span className="wb-note">By {entry.createdByName}</span>}{!!entry.tasks?.length && <span className="wb-tags"><i className="wb-tag wb-tag-working">{entry.tasks.length === 1 ? '1 task' : entry.tasks.length + ' tasks'}</i></span>}</button></li>)}</ul>
      : <section className="panel"><Empty title="No camera folders yet" text={assign ? 'Camera people upload their shoots here.' : 'Make a folder for each part of a shoot, then drop the files in it.'} /></section>}
    {folder && dialog?.mode !== 'task' && <Dialog title={folder.title} context={'By ' + folder.createdByName + ', ' + formatDate(folder.createdAt)} close={() => { setSelected(''); setError('') }} busy={busy} className="cc-dialog cc-detail-dialog"><div className="detail-body cc-detail">
      {!!folder.files.length && <MediaGallery item={asItem(folder)} />}
      {canAdd && <FolderUploader folder={folder} settings={settings} reload={load} setBusy={setBusy} />}
      {!!folder.files.length && <section><h3>All files <span>{folder.files.length}</span></h3><FolderFiles folder={folder} /></section>}
      {assign && !!folder.tasks?.length && <section><h3>Tasks using these files</h3><ul className="cc-posting">{folder.tasks.map(task => <li key={task._id}><span><strong>{task.title}</strong><small>{task.assignees.map(id => team.find(entry => entry._id === id)?.name || 'Former team member').join(', ') || 'Unassigned'}</small></span><Badge status={task.status} /><a className="text-button" href={'#tasks/' + task._id}>Open</a></li>)}</ul></section>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">{canAdd && !folder.files.length && <button type="button" className="button secondary" disabled={busy} onClick={remove}><Trash2 size={15} />Delete</button>}
        {canAdd && <button type="button" className="button secondary" disabled={busy} onClick={() => setDialog({ mode: 'rename' })}><Pencil size={15} />Rename</button>}
        {assign && <button type="button" className="button primary" disabled={busy || !folder.files.length} onClick={() => setDialog({ mode: 'task' })}><ClipboardPlus size={16} />Create task</button>}</div>
    </div></Dialog>}
    {dialog?.mode === 'new' && <FolderForm shoots={shoots} close={() => setDialog(null)} save={async form => { const saved = await api('/media', 'POST', { title: form.title, shoot: form.shoot || '' }); await load(); setDialog(null); setSelected(saved._id) }} />}
    {dialog?.mode === 'rename' && folder && <FolderForm folder={folder} close={() => setDialog(null)} save={async form => { await api('/media/' + folder._id, 'PATCH', { title: form.title }); await load(); setDialog(null) }} />}
    {dialog?.mode === 'task' && folder && <TaskForm title="Create task from camera files" defaults={{ title: folder.title, kind: 'video', client: dialog.client }} clients={options.clients} projects={options.projects} team={team} close={() => setDialog(null)}
      save={async details => { const task = await api('/tasks', 'POST', { ...details, media: [folder._id] }); setDialog(null); setSelected(''); go('tasks/' + task._id) }} />}
  </>
}
