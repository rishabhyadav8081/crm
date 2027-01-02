import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock, Check, ChevronLeft, ChevronRight, Copy, Pencil, Plus, RefreshCw, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { contentKinds, contentPlatforms, isScriptWriter, isSocialManager, itemClients, postingSummary } from '../../shared/content-calendar.js'
import { isDriveLink } from '../../shared/drive-links.js'
import { management } from '../../shared/workspace.js'
import { ContentCalendarGrid, contentState } from './ContentCalendarGrid.jsx'
import { BulkUpload } from './BulkUpload.jsx'
import { BoxEditDialog, ContentBox, DropBox, DropDialog, kindLabels, ScheduleDialog } from './ContentBox.jsx'
import { ReviewPanel } from './ReviewPanel.jsx'
import { PostStatus } from './PostStatus.jsx'
import { PublishDialog } from './PublishDialog.jsx'
import { LocalMedia, MediaGallery } from './ContentMedia.jsx'
import { calendarPath as base, fileProblem, uploadContentFile } from './content-upload.js'
import { api, Badge, Dialog, Empty, formatDate, formatMonth, MonthPicker, Person, today } from './ui.jsx'
import './content-calendar.css'

const states = [['planned', 'Not approved yet'], ['ready', 'Ready to post'], ['partial', 'Partly posted'], ['posted', 'All posted']]
const badgeFor = item => ({ planned: contentState(item).label, ready: 'Approved', partial: contentState(item).label, posted: 'All posted' })[contentState(item).key]
const shiftMonth = (month, by) => {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}

function ContentForm({ item, date, client, settings, projects, clients, names, socialManagers, manage, close, save }) {
  const [projectId, setProjectId] = useState(item?.projectId || '')
  const [picked, setPicked] = useState(() => {
    const chosen = !item && client ? { [client]: ['Instagram'] } : {}
    for (const { clientId, platform } of item?.destinations || []) (chosen[clientId] ||= []).push(platform)
    return chosen
  })
  const [files, setFiles] = useState([])
  const [readyAfter, setReadyAfter] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const title = id => clients.find(client => client._id === id)?.title || names[id] || 'Unknown client'
  const posted = (clientId, platform) => item?.destinations.some(value =>
    value.clientId === clientId && value.platform === platform && value.status === 'posted')

  function chooseProject(id) {
    setProjectId(id)
    const client = projects.find(project => project._id === id)?.client
    if (client) addClient(client)
  }
  const addClient = id => setPicked(current => current[id] ? current : { ...current, [id]: ['Instagram'] })
  function addFiles(list) {
    const added = Array.from(list)
    const problem = fileProblem(added, files.length)
    setError(problem)
    if (!problem) setFiles(current => [...current, ...added])
  }
  const toggle = (clientId, platform) => setPicked(current => ({ ...current, [clientId]: current[clientId].includes(platform)
    ? current[clientId].filter(value => value !== platform) : [...current[clientId], platform] }))

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const missing = Object.keys(picked).find(clientId => !picked[clientId].length)
    if (!Object.keys(picked).length) return setError('Select a client.')
    if (missing) return setError('Choose a platform for ' + title(missing) + ', or remove that client.')
    setWorking(true)
    setError('')
    const locked = item?.locked
    const details = {
      title: locked ? item.title : form.get('title'), date: locked ? item.date : form.get('date'), kind: locked ? item.kind : form.get('kind'),
      description: form.get('description'),
      destinations: Object.entries(picked).flatMap(([clientId, list]) => list.map(platform => ({ clientId, platform })))
    }
    try { await save(item ? details : { ...details, ...(projectId ? { projectId } : {}) }, form.getAll('social'), files, readyAfter) }
    catch (problem) { setError(problem.message); setWorking(false) }
  }

  const others = clients.filter(client => !picked[client._id])
  return <Dialog title={item ? 'Edit content' : 'Add content'} close={close} busy={working} className="cc-dialog">
    <form className="form-grid" onSubmit={submit}>
      {item?.locked && <p className="cc-note wide">The title, date and type are fixed because this content has posting history.</p>}
      <label className="wide">Title<input name="title" required maxLength={160} disabled={item?.locked} defaultValue={item?.title} placeholder="e.g. Diwali launch reel" /></label>
      <label>Posting date<input name="date" type="date" required disabled={item?.locked} defaultValue={item?.date || date} /></label>
      <label>Type<select name="kind" disabled={item?.locked} defaultValue={item?.kind || 'video'}>{contentKinds.map(kind => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}</select></label>
      <fieldset className="wide cc-destinations"><legend>Client and platforms</legend>
        {Object.entries(picked).map(([clientId, list]) => <div className="cc-client" key={clientId}>
          <div className="cc-client-head"><strong>{title(clientId)}</strong>
            {!list.some(platform => posted(clientId, platform)) && <button type="button" className="text-button" onClick={() => setPicked(({ [clientId]: _removed, ...rest }) => rest)}>Remove</button>}</div>
          <div className="cc-platforms">{[...new Set([...contentPlatforms, ...list])].map(platform => <label key={platform}>
            <input type="checkbox" checked={list.includes(platform)} disabled={posted(clientId, platform)} onChange={() => toggle(clientId, platform)} />{platform}</label>)}</div>
        </div>)}
        {!!others.length && <select aria-label="Add a client" value="" onChange={event => addClient(event.target.value)}>
          <option value="">{Object.keys(picked).length ? 'Add another client' : 'Select client'}</option>
          {others.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select>}
      </fieldset>
      <label className="wide">Description<textarea name="description" rows={3} maxLength={5000} defaultValue={item?.description} placeholder="Caption, hashtags and any notes for the post" /></label>
      {!item && <div className="wide cc-form-files"><strong>Files</strong>
        {settings?.enabled ? <DropBox choose={addFiles} label="Drop videos, graphics or other files here" />
          : settings && <p>Uploads are not connected right now. Save this content, then add a Google Drive link.</p>}
        {!!files.length && <><ul className="cm-tiles">{files.map((file, index) => <li key={index}><LocalMedia file={file} /><span>{file.name}</span>
          <button type="button" className="icon-button" aria-label={'Remove ' + file.name} onClick={() => setFiles(current => current.filter((_file, position) => position !== index))}><Trash2 size={16} /></button></li>)}</ul>
          <label className="cc-check"><input type="checkbox" checked={readyAfter} onChange={event => setReadyAfter(event.target.checked)} />Send for approval once uploaded</label></>}
      </div>}
      {!item && !!projects.length && <label className="wide">Project (optional)<select value={projectId} onChange={event => chooseProject(event.target.value)}>
        <option value="">No project</option>{projects.map(project => <option key={project._id} value={project._id}>{project.title}</option>)}</select></label>}
      {manage && !item && <SocialManagerOptions people={socialManagers} />}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>{working ? 'Saving…' : item ? 'Save changes' : files.length ? 'Add and upload' : 'Add to calendar'}</button></div>
    </form>
  </Dialog>
}

function SocialManagerOptions({ people, chosen = [] }) {
  return <fieldset className="wide assignee-options cc-social"><legend>Assign to (optional)</legend>
    {!!people.length && <p>Leave empty so any social media manager can take it.</p>}
    {people.length ? people.map(person => <label key={person._id}><input type="checkbox" name="social" value={person._id} defaultChecked={chosen.includes(person._id)} />
      <Person team={people} id={person._id} /></label>) : <p>No one has this job title yet. An admin can set “Social Media Manager” on the Team page.</p>}
  </fieldset>
}

function FileUploader({ item, settings, queued, onUploaded, reload, setBusy }) {
  const [upload, setUpload] = useState(null)
  const [error, setError] = useState('')
  const controller = useRef(null)
  const started = useRef(false)
  const finishing = useRef(onUploaded)
  useEffect(() => {
    // Files chosen in the Add content form start uploading as soon as the content is saved.
    if (queued?.length && !started.current) { started.current = true; void send(queued) }
    return () => controller.current?.abort()
  }, [])

  // Files are sent one after another. A failed file keeps its session so Retry can resume it.
  async function send(files, session) {
    const abort = new AbortController()
    controller.current = abort
    setBusy(true)
    setError('')
    let remaining = files
    try {
      while (remaining.length) {
        const [file] = remaining
        await uploadContentFile({ itemId: item.id, file, session, chunkSize: settings.chunkSize, signal: abort.signal,
          onSession: value => { session = value }, onProgress: value => setUpload({ files: remaining, session, active: true, ...value }) })
        session = undefined
        remaining = remaining.slice(1)
        await reload()
      }
      setUpload(null)
      await finishing.current?.()
    } catch (problem) {
      if (abort.signal.aborted) return
      setError(problem.message || 'Upload interrupted. Select Retry to resume.')
      setUpload({ files: remaining, session: problem.status === 404 ? undefined : session, active: false })
    } finally { if (!abort.signal.aborted) setBusy(false) }
  }
  function choose(list) {
    const files = Array.from(list)
    if (!files.length || upload) return
    const problem = fileProblem(files, item.attachments.length)
    if (problem) return setError(problem)
    void send(files)
  }
  async function addLink(event) {
    event.preventDefault()
    const form = event.currentTarget
    const { name, url } = Object.fromEntries(new FormData(form))
    if (!isDriveLink(url.trim())) return setError('Enter a valid Google Drive file or folder link.')
    setBusy(true)
    setError('')
    try { await api(base + '/' + item.id + '/links', 'POST', { name, url }); form.reset(); await reload() }
    catch (problem) { setError(problem.message) }
    finally { setBusy(false) }
  }

  return <>
    {settings?.enabled && !upload && <DropBox choose={choose} label="Drop files here to upload" />}
    {upload && <div className="cc-upload" role="status">
      <span><strong>{upload.files[0].name}</strong>{upload.files.length > 1 && <small> and {upload.files.length - 1} more</small>}</span>
      {upload.active ? <><progress max="100" value={upload.percent} aria-label="Upload progress" /><span>{upload.percent}% · {upload.eta}</span></>
        : <div className="cc-upload-actions"><button type="button" className="button secondary" onClick={() => send(upload.files, upload.session)}>Retry</button>
          <button type="button" className="text-button" onClick={() => { finishing.current = undefined; setUpload(null); setError('') }}>Cancel upload</button></div>}
    </div>}
    {!upload && <details open={settings?.enabled === false ? true : undefined}><summary>Add a Google Drive link instead</summary>
      <form className="handoff-link-fields" onSubmit={addLink}>
        <label>File name<input name="name" required maxLength={200} placeholder="Final reel" /></label>
        <label>Google Drive link<input name="url" required maxLength={1000} inputMode="url" placeholder="https://drive.google.com/…" /></label>
        <button className="button secondary">Add link</button>
      </form>
      <small className="cc-hint">People need their own access to this link in Drive.</small>
    </details>}
    {error && <p className="error" role="alert">{error}</p>}
  </>
}

export function ContentDetail({ item, settings, queued, onUploaded, project, names, team, socialManagers, user, manage, close, edit, schedule, reload, viewOnly = false }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState(false)
  const path = base + '/' + item.id
  const { posted, total } = postingSummary(item.destinations)
  async function run(action, after = reload) {
    setBusy(true)
    setError('')
    try { await action(); await after() }
    catch (problem) { setError(problem.message); await reload().catch(() => {}) }
    finally { setBusy(false) }
  }
  const mark = ({ clientId, platform }, status) => run(() => api(path + '/destination', 'PUT', { version: item.version, data: { clientId, platform, status } }))
  const ready = value => run(() => api(path + '/ready', 'PUT', { version: item.version, ready: value }))
  const holders = item.socialManagerIds.map(id => id === user._id ? 'you' : team.find(person => person._id === id)?.name || 'a former team member')
  const claim = claimed => run(() => api(path + '/claim', 'PUT', { version: item.version, claimed }))
  const canChangeFiles = item.canSubmit && !item.ready
  return <Dialog title={item.title} context={project} status={badgeFor(item)} close={close} busy={busy} className="cc-dialog cc-detail-dialog">
    <div className="detail-body cc-detail">
      <p>{kindLabels[item.kind]} · {item.date ? formatDate(item.date) : 'In the content box'} · {itemClients(item).map(id => names[id] || 'Unknown client').join(', ')} · Added by {team.find(person => person._id === item.createdBy)?.name || 'a former team member'}{item.source && ' · From ' + item.source.type + ' “' + item.source.title + '”'}</p>

      <ReviewPanel item={item} busy={busy} act={details => run(() => api(path + '/review', 'PUT', { version: item.version, ...details }))} />

      <section><h3>{item.isSet ? 'Set of ' + item.attachments.length + ' posts' : 'Files'}{item.isSet && <span>{item.posts?.some(post => post.files.length < item.attachments.length) ? 'Posted one by one' : 'Post these together'}</span>}</h3>
        {item.attachments.length ? <MediaGallery item={item} canRemove={canChangeFiles} busy={busy}
          remove={file => run(() => api(path + '/files/' + file.index, 'DELETE', { version: item.version }))} />
          : <p>No files yet. Add the finished file, then send it for approval.</p>}
        {canChangeFiles && <FileUploader item={item} settings={settings} queued={queued} onUploaded={onUploaded} reload={reload} setBusy={setBusy} />}
      </section>

      {item.description && <section><h3>Description</h3><p className="cc-caption">{item.description}</p>
        <button type="button" className="text-button cc-copy" onClick={() => navigator.clipboard.writeText(item.description).then(() => setCopied(true), () => setError('Could not copy. Select the text instead.'))}><Copy size={15} />{copied ? 'Copied' : 'Copy description'}</button></section>}

      {item.awaitingApproval && !manage ? <p className="cc-note">This will be ready for the social media team when the project review is approved.</p> : item.canSubmit && <div className="cc-ready-action">
        {item.ready ? <button type="button" className="button secondary" disabled={busy || posted > 0} onClick={() => ready(false)}><RotateCcw size={15} />Move back to preparing</button>
          : <button type="button" className="button primary" disabled={busy || !item.attachments.length} onClick={() => ready(true)}><Check size={16} />{item.awaitingApproval ? 'Pass project review' : item.review?.state === 'rejected' ? 'Send again for approval' : 'Send for approval'}</button>}
        {item.ready && posted > 0 && <small>Undo the posted platforms first to change the files.</small>}
      </div>}

      {!viewOnly && item.canSchedule && (item.ready || manage) && <div className="cc-ready-action">
        <button type="button" className={'button ' + (item.date ? 'secondary' : 'primary')} disabled={busy} onClick={schedule}><CalendarClock size={16} />{item.date ? 'Change schedule' : 'Schedule on a date'}</button>
        {item.date && !item.locked && <button type="button" className="text-button" disabled={busy} onClick={() => run(() => api(path + '/schedule', 'PUT', { version: item.version, data: { date: null } }))}><Undo2 size={15} />Move back to the box</button>}
      </div>}

      <PostStatus posts={item.posts} canAct={item.canMark} busy={busy} act={(id, action) => run(() => api(path + '/posts/' + id + '/' + action, 'POST'))} />

      {!viewOnly && !!item.date && <section><h3>Posting <span>{posted} of {total} posted</span></h3>
        <ul className="cc-posting">{item.destinations.map(value => <li key={value.clientId + value.platform}>
          <span><strong>{value.platform}</strong><small>{names[value.clientId] || 'Unknown client'}
            {value.postedAt && ' · ' + (team.find(person => person._id === value.postedBy)?.name || 'Former team member') + ', ' + formatDate(value.postedAt)}</small></span>
          {item.canMark ? value.status === 'posted'
            ? <button type="button" className="text-button" disabled={busy} aria-label={'Undo posted on ' + value.platform + ' for ' + names[value.clientId]} onClick={() => mark(value, 'pending')}><Check size={15} />Posted · Undo</button>
            : item.posts?.some(post => post.platform === value.platform && ['scheduled', 'working'].includes(post.state)) ? <Badge status="Posts automatically" />
            : <button type="button" className="button secondary" disabled={busy} aria-label={'Mark posted on ' + value.platform + ' for ' + names[value.clientId]} onClick={() => mark(value, 'posted')}>Mark posted</button>
            : <Badge status={value.status === 'posted' ? 'Posted' : 'Not posted'} />}
        </li>)}</ul>
        {item.ready && <div className="cc-take">
          <span>{holders.length ? 'Taken by ' + holders.join(', ') : 'Not taken yet'}</span>
          {item.canClaim && <button type="button" className="button primary" disabled={busy} onClick={() => claim(true)}>Take this content</button>}
          {item.canRelease && <button type="button" className="text-button" disabled={busy} onClick={() => claim(false)}>Give it back</button>}
        </div>}
        {(!item.ready || (item.canPublish && !item.canMark)) && <p>Platforms can be marked as posted once this content is approved.</p>}
      </section>}

      {manage && !viewOnly && <form className="cc-assign" key={item.socialManagerIds.join()} onSubmit={event => {
        event.preventDefault()
        const socialManagerIds = new FormData(event.currentTarget).getAll('social')
        void run(() => api(path + '/social-managers', 'PUT', { version: item.version, socialManagerIds }))
      }}>
        <SocialManagerOptions people={socialManagers} chosen={item.socialManagerIds} />
        {!!socialManagers.length && <button className="button secondary" disabled={busy}>Save assignment</button>}
      </form>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {item.canRemove && (confirming ? <><span className="cc-confirm">{item.date ? 'Delete this content and its posting history?' : 'Delete this content from the box?'}</span>
          <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirming(false)}>Keep</button>
          <button type="button" className="button project-delete-confirm" disabled={busy} onClick={() => run(() => api(path, 'DELETE', { version: item.version }), async () => { close(); await reload() })}>Delete</button></>
          : <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirming(true)}><Trash2 size={15} />Delete</button>)}
        {!viewOnly && item.canEdit && !confirming && <button type="button" className="button secondary" disabled={busy} onClick={edit}><Pencil size={15} />Edit details</button>}
      </div>
    </div>
  </Dialog>
}

function Targets({ clientId, name, month, items }) {
  const [data, setData] = useState(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const path = base + '/targets/' + clientId + '/' + month
  const load = useCallback(async () => {
    try { setData(await api(path)); setError('') } catch (problem) { setError(problem.message) }
  }, [path])
  useEffect(() => { void load() }, [load, items])
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    try {
      await api(path, 'PUT', { video: Number(form.get('video')), graphic: Number(form.get('graphic')), expectedVersion: data.target?.version ?? null })
      setEditing(false)
      await load()
    } catch (problem) { setError(problem.message) }
    finally { setBusy(false) }
  }
  return <section className="panel cc-targets">
    <div className="cc-targets-head"><h2>{name}: {formatMonth(month)} targets</h2>
      {data && !editing && <button type="button" className="text-button" onClick={() => setEditing(true)}>{data.target ? 'Change targets' : 'Set targets'}</button>}</div>
    {editing ? <form onSubmit={submit}>
      <label>Videos<input name="video" type="number" required min={0} max={10000} defaultValue={data.target?.video ?? 0} /></label>
      <label>Graphics<input name="graphic" type="number" required min={0} max={10000} defaultValue={data.target?.graphic ?? 0} /></label>
      <button className="button primary" disabled={busy}>Save</button><button type="button" className="button secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
    </form> : data?.progress ? <div className="cc-target-rows">{[['video', 'Videos'], ['graphic', 'Graphics']].map(([kind, label]) => {
      const value = data.progress[kind]
      return <div key={kind}><span><strong>{label}</strong>{value.posted} of {value.target} posted</span>
        <progress max={Math.max(value.target, 1)} value={Math.min(value.posted, value.target)} aria-label={label + ' posted'} />
        <small>{value.scheduled} planned · {value.ready} ready · {value.remainingToTarget} left to post</small></div>
    })}</div> : data && <p>No targets set for this month.</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}

export function ContentCalendar({ user, team, data: workspace }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [client, setClient] = useState('')
  const [boxClient, setBoxClient] = useState('')
  const [dragging, setDragging] = useState(null)
  const [notice, setNotice] = useState('')
  const [state, setState] = useState('')
  const [dialog, setDialog] = useState(null)
  const [settings, setSettings] = useState(null)
  useEffect(() => { api('/handoff-drive').then(setSettings).catch(() => setSettings({ enabled: false })) }, [])
  const manage = management(user)
  const current = useRef(month)
  current.current = month
  const load = useCallback(async () => {
    const result = await api(base + '?month=' + month)
    // Ignore a slow response for a month that is no longer shown.
    if (current.current === month) { setData({ ...result, month }); setError('') }
    return result
  }, [month])
  const refresh = useCallback(() => load().catch(problem => setError(problem.message)), [load])
  useEffect(() => {
    void refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  // New files from projects and tasks appear on their own. Wait while someone is using the box, so cards do not move under the pointer.
  const [inBox, setInBox] = useState(false)
  const posting = (data?.items || []).some(item => item.posts?.some(post => post.state === 'working'))
  useEffect(() => {
    if (dragging || inBox) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, posting ? 8000 : 30_000)
    return () => clearInterval(timer)
  }, [refresh, dragging, inBox, posting])

  const shown = data?.month === month ? data : null
  const projects = useMemo(() => workspace.projects.filter(project => project.status !== 'Complete' &&
    (manage || workspace.assignedProjectIds.includes(project._id))), [workspace, manage])
  const clients = data?.clientOptions || []
  const names = { ...Object.fromEntries(clients.map(entry => [entry._id, entry.title])), ...shown?.clients }
  const socialManagers = team.filter(person => (person.role ? ['staff', 'manager'].includes(person.role) && person.active : true) && isSocialManager(person))
  const box = data?.box || []
  const canPlan = manage || (user.role === 'staff' && !isScriptWriter(user))
  const canArrange = manage || (user.role === 'staff' && isSocialManager(user))
  const countFor = id => (shown?.items || []).filter(item => item.destinations.some(value => value.clientId === id)).length
  const items = (shown?.items || []).filter(item => !client || item.destinations.some(value => value.clientId === client))
  const stuck = items.filter(item => item.posts?.some(post => ['failed', 'check'].includes(post.state)))
  const visible = items.filter(item => !state || contentState(item).key === state)
  const filterClients = [...new Set([...clients.map(entry => entry._id), ...(shown?.items || []).flatMap(item => item.destinations.map(value => value.clientId))])]
    .sort((a, b) => (names[a] || '').localeCompare(names[b] || ''))
  const selected = dialog?.id ? [...(shown?.items || []), ...box].find(item => item.id === dialog.id) : null

  async function markReady(id) {
    const item = (await load()).items.find(value => value.id === id)
    if (item && !item.ready) await api(base + '/' + id + '/ready', 'PUT', { version: item.version, ready: true })
    await load()
  }
  async function save(details, social, files = [], readyAfter = false) {
    let id = dialog.id
    if (dialog.id) await api(base + '/' + dialog.id, 'PATCH', { version: selected.version, data: details })
    else {
      const created = await api(base, 'POST', details)
      id = created.id
      // The content is already saved here, so report an assignment problem without asking for a second save.
      if (social.length) await api(base + '/' + created.id + '/social-managers', 'PUT', { version: created.version, socialManagerIds: social })
        .catch(problem => setError('The content was added, but the social media manager was not assigned: ' + problem.message))
    }
    // Opening the saved content starts the queued uploads and shows their progress.
    const next = dialog.id || files.length ? { id, files, readyAfter: readyAfter && files.length > 0 } : null
    if (details.date.slice(0, 7) !== month) setMonth(details.date.slice(0, 7))
    else await load()
    setDialog(next)
  }

  function startDrag(event, item) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', item.title)
    setDragging(item)
  }
  const endDrag = () => setDragging(null)
  async function place(item, details) {
    setError('')
    try { await api(base + '/' + item.id + '/schedule', 'PUT', { version: item.version, data: details }); await load() }
    catch (problem) { await refresh(); setError(problem.message) }
  }
  // Box content needs a caption and platforms first. Scheduled content moves straight to its new date.
  function dropOnDate(date) {
    const item = dragging
    setDragging(null)
    if (!item || item.date === date) return
    if (item.date) void place(item, { date })
    else setDialog({ id: item.id, mode: 'schedule', date })
  }
  // Automatic posting needs finished files, one client and someone who may post. Other content only gets a date.
  const publishable = selected?.ready && selected.canPublish && itemClients(selected).length === 1 && selected.attachments.length > 0
  async function savePosts(details) {
    const result = await api(base + '/' + selected.id + '/publish', 'PUT', { version: selected.version, ...details })
    setDialog(details.now ? { id: selected.id } : null)
    setNotice(details.now ? 'Posting started. Videos can take a few minutes.' : result.scheduled ? 'Scheduled. The CRM posts it at the time you chose.' : 'Added to the calendar.')
    if (details.date.slice(0, 7) !== month) setMonth(details.date.slice(0, 7))
    else await load()
  }
  async function saveSchedule(details) {
    await api(base + '/' + selected.id + '/schedule', 'PUT', { version: selected.version, data: details })
    setDialog(null)
    if (details.date.slice(0, 7) !== month) setMonth(details.date.slice(0, 7))
    else await load()
  }

  return <>
    <div className="page-head"><div><h1>Content calendar</h1><p>Drop finished content in the box, schedule it on a date and track what has been posted.</p></div>
      {canPlan && <button className="button secondary" onClick={() => setDialog({ mode: 'form', date: today().startsWith(month) ? today() : month + '-01' })}><Plus size={17} />Plan by date</button>}</div>
    {error && <div className="error" role="alert">{error} <button className="text-button" onClick={refresh}>Refresh</button></div>}
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {!!stuck.length && <div className="sp-problems cc-stuck" role="alert"><strong>{stuck.length === 1 ? '1 item was not posted' : stuck.length + ' items were not posted'}</strong>{stuck.slice(0, 5).map(item => <button type="button" className="text-button" key={item.id} onClick={() => setDialog({ id: item.id })}>{item.title}, {formatDate(item.date)}</button>)}</div>}
    {manage && client && <Targets key={client + month} clientId={client} name={names[client]} month={month} items={shown?.items} />}
    <div className="cc-layout"><section className="panel cc-panel">
      <div className="toolbar cc-toolbar">
        <div className="cc-month"><button type="button" className="icon-button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={19} /></button>
          <MonthPicker label="Calendar month" value={month} onChange={setMonth} />
          <button type="button" className="icon-button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={19} /></button>
          <button type="button" className="icon-button" aria-label="Refresh calendar" title="Refresh" onClick={refresh}><RefreshCw size={16} /></button></div>
        <label className="cc-filter">Client<select value={client} onChange={event => { setClient(event.target.value); setBoxClient(event.target.value) }}>
          <option value="">All clients</option>{filterClients.map(id => <option key={id} value={id}>{names[id] || 'Unknown client'} ({countFor(id)})</option>)}</select></label>
        <label className="cc-filter">Status<select value={state} onChange={event => setState(event.target.value)}>
          <option value="">All statuses</option>{states.map(([key, label]) => <option key={key} value={key}>{label} ({items.filter(item => contentState(item).key === key).length})</option>)}</select></label>
      </div>
      {!shown ? !error && <div className="empty" role="status">Loading calendar…</div> : <>
        {!visible.length && <Empty title={shown.items.length ? 'No content matches these filters' : 'Nothing planned for ' + formatMonth(month)}
          text={shown.items.length ? '' : canPlan ? 'Schedule content from the box, or select Plan by date.' : ''} />}
        <ContentCalendarGrid month={month} items={visible} clientNames={names} today={today()} dragging={dragging} startDrag={startDrag} endDrag={endDrag} onDropDate={dropOnDate}
          onSelect={item => setDialog({ id: item.id })} onAdd={canPlan ? date => setDialog({ mode: 'form', date }) : undefined} />
      </>}
    </section>
    {data && <ContentBox team={team} setInBox={setInBox} items={box} names={names} client={boxClient} setClient={setBoxClient} canAdd={canPlan} canArrange={canArrange}
      dragging={dragging} startDrag={startDrag} endDrag={endDrag} returnItem={item => { setDragging(null); void place(item, { date: null }) }}
      addBulk={() => { setNotice(''); setDialog({ mode: 'bulk' }) }} addFiles={files => { setNotice(''); setDialog({ mode: 'drop', files }) }} onSelect={item => setDialog({ id: item.id })} onSchedule={item => setDialog({ id: item.id, mode: 'schedule' })} />}
    </div>
    {dialog?.mode === 'bulk' && <BulkUpload user={user} client={boxClient} clients={clients} settings={settings} close={() => setDialog(null)} saved={async count => { setDialog(null); if (count) setNotice(count === 1 ? 'Sent for approval.' : count + ' posts sent for approval.'); await refresh() }} />}
    {dialog?.mode === 'drop' && <DropDialog user={user} initialFiles={dialog.files} client={boxClient} clients={clients} settings={settings} close={() => setDialog(null)}
      saved={async count => { setDialog(null); if (count) setNotice(count === 1 ? 'Sent for approval. It is in the content box.' : count + ' posts sent for approval. They are in the content box.'); await refresh() }} />}
    {dialog?.mode === 'schedule' && selected && publishable && <PublishDialog key={selected.id} item={selected} date={dialog.date} connections={data?.connections?.[itemClients(selected)[0]]} clientName={names[itemClients(selected)[0]]} canManage={manage} save={savePosts} close={() => setDialog(null)} />}
    {dialog?.mode === 'schedule' && selected && !publishable && <ScheduleDialog item={selected} date={dialog.date} names={names} save={saveSchedule} close={() => setDialog(null)} />}
    {dialog?.mode === 'form' && selected && !selected.date && <BoxEditDialog item={selected} clients={clients} close={() => setDialog({ id: selected.id })}
      save={async details => { await api(base + '/' + selected.id, 'PATCH', { version: selected.version, data: details }); await load(); setDialog({ id: selected.id }) }} />}
    {dialog?.mode === 'form' && (!dialog.id || selected?.date) && <ContentForm item={selected} date={dialog.date} client={client} settings={settings} projects={projects} clients={clients} names={names}
      socialManagers={socialManagers} manage={manage} save={save} close={() => setDialog(dialog.id ? { id: dialog.id } : null)} />}
    {dialog?.id && !dialog.mode && selected && <ContentDetail key={selected.id} item={selected} settings={settings} queued={dialog.files} onUploaded={dialog.readyAfter ? () => markReady(selected.id) : undefined}
      project={shown.projects[selected.projectId]} names={names} team={team}
      socialManagers={socialManagers} user={user} manage={manage} reload={load} close={() => setDialog(null)} edit={() => setDialog({ id: selected.id, mode: 'form' })} schedule={() => setDialog({ id: selected.id, mode: 'schedule' })} />}
  </>
}
