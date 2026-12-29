import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Download, ExternalLink, Pencil, Plus, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react'
import { contentKinds, contentPlatforms, isSocialManager, maxContentFiles, postingSummary } from '../../shared/content-calendar.js'
import { isDriveLink } from '../../shared/drive-links.js'
import { management } from '../../shared/workspace.js'
import { ContentCalendarGrid, contentState } from './ContentCalendarGrid.jsx'
import { uploadProgress } from './upload-progress.js'
import { api, Badge, Dialog, Empty, formatDate, formatMonth, MonthPicker, Person, today } from './ui.jsx'
import './content-calendar.css'

const base = '/content-calendar'
const kindLabels = { video: 'Video', graphic: 'Graphic', other: 'Other' }
const states = [['planned', 'Preparing'], ['ready', 'Ready to post'], ['partial', 'Partly posted'], ['posted', 'All posted']]
const badgeFor = item => ({ planned: 'Preparing', ready: 'Ready to post', partial: contentState(item).label, posted: 'All posted' })[contentState(item).key]
const shiftMonth = (month, by) => {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}

function ContentForm({ item, date, projects, clients, names, socialManagers, manage, go, close, save }) {
  const [projectId, setProjectId] = useState(item?.projectId || '')
  const [picked, setPicked] = useState(() => {
    const chosen = {}
    for (const { clientId, platform } of item?.destinations || []) (chosen[clientId] ||= []).push(platform)
    return chosen
  })
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const title = id => clients.find(client => client._id === id)?.title || names[id] || 'Unknown client'
  const posted = (clientId, platform) => item?.destinations.some(value =>
    value.clientId === clientId && value.platform === platform && value.status === 'posted')

  function chooseProject(id) {
    setProjectId(id)
    const client = projects.find(project => project._id === id)?.client
    // Keep clients that already have platforms chosen and add this project's own client.
    if (client) setPicked(current => ({ ...Object.fromEntries(Object.entries(current).filter(([, list]) => list.length)), [client]: current[client] || [] }))
  }
  const toggle = (clientId, platform) => setPicked(current => ({ ...current, [clientId]: current[clientId].includes(platform)
    ? current[clientId].filter(value => value !== platform) : [...current[clientId], platform] }))

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const missing = Object.keys(picked).find(clientId => !picked[clientId].length)
    if (!Object.keys(picked).length) return setError('Add at least one client.')
    if (missing) return setError('Choose a platform for ' + title(missing) + ', or remove that client.')
    setWorking(true)
    setError('')
    const locked = item?.locked
    const details = {
      title: locked ? item.title : form.get('title'), date: locked ? item.date : form.get('date'), kind: locked ? item.kind : form.get('kind'),
      destinations: Object.entries(picked).flatMap(([clientId, list]) => list.map(platform => ({ clientId, platform })))
    }
    try { await save(item ? details : { ...details, projectId }, form.getAll('social')) }
    catch (problem) { setError(problem.message); setWorking(false) }
  }

  const others = clients.filter(client => !picked[client._id])
  return <Dialog title={item ? 'Edit content' : 'Plan content'} close={close} busy={working} className="cc-dialog">
    <form className="form-grid" onSubmit={submit}>
      {item?.locked && <p className="cc-note wide">The title, date and type are fixed because this content has posting history.</p>}
      <label className="wide">Title<input name="title" required maxLength={160} disabled={item?.locked} defaultValue={item?.title} placeholder="e.g. Diwali launch reel" /></label>
      <label>Posting date<input name="date" type="date" required disabled={item?.locked} defaultValue={item?.date || date} /></label>
      <label>Type<select name="kind" disabled={item?.locked} defaultValue={item?.kind || 'video'}>{contentKinds.map(kind => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}</select></label>
      {!item && <label className="wide">Project<select required value={projectId} onChange={event => chooseProject(event.target.value)}>
        <option value="">Select project</option>{projects.map(project => <option key={project._id} value={project._id}>{project.title}</option>)}</select>
        {manage && <small>Not listed? <button type="button" className="text-button" onClick={() => go('projects/new')}>Create a project</button></small>}
      </label>}
      <fieldset className="wide cc-destinations"><legend>Where it will be posted</legend>
        {Object.entries(picked).map(([clientId, list]) => <div className="cc-client" key={clientId}>
          <div className="cc-client-head"><strong>{title(clientId)}</strong>
            {!list.some(platform => posted(clientId, platform)) && <button type="button" className="text-button" onClick={() => setPicked(({ [clientId]: _removed, ...rest }) => rest)}>Remove</button>}</div>
          <div className="cc-platforms">{[...new Set([...contentPlatforms, ...list])].map(platform => <label key={platform}>
            <input type="checkbox" checked={list.includes(platform)} disabled={posted(clientId, platform)} onChange={() => toggle(clientId, platform)} />{platform}</label>)}</div>
        </div>)}
        {!!others.length && <select aria-label="Add a client" value="" onChange={event => setPicked(current => ({ ...current, [event.target.value]: [] }))}>
          <option value="">{Object.keys(picked).length ? 'Add another client' : 'Add a client'}</option>
          {others.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select>}
      </fieldset>
      {manage && !item && <SocialManagerOptions people={socialManagers} />}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>{working ? 'Saving…' : item ? 'Save changes' : 'Add to calendar'}</button></div>
    </form>
  </Dialog>
}

function SocialManagerOptions({ people, chosen = [] }) {
  return <fieldset className="wide assignee-options cc-social"><legend>Social media managers</legend>
    {people.length ? people.map(person => <label key={person._id}><input type="checkbox" name="social" value={person._id} defaultChecked={chosen.includes(person._id)} />
      <Person team={people} id={person._id} /></label>) : <p>No one has this job title yet. An admin can set “Social Media Manager” on the Team page.</p>}
  </fieldset>
}

function FileUploader({ item, reload, setBusy }) {
  const [settings, setSettings] = useState(null)
  const [upload, setUpload] = useState(null)
  const [error, setError] = useState('')
  const picker = useRef(null)
  const controller = useRef(null)
  const path = base + '/' + item.id + '/drive-uploads'
  useEffect(() => {
    let mounted = true
    api('/handoff-drive').then(value => { if (mounted) setSettings(value) }).catch(() => { if (mounted) setSettings({ enabled: false }) })
    return () => { mounted = false; controller.current?.abort() }
  }, [])

  async function sendChunk(file, session, offset, size, signal) {
    const response = await fetch('/api' + path + '/' + session, { method: 'PUT', signal,
      headers: { 'Content-Type': 'application/octet-stream', 'X-Upload-Offset': String(offset) }, body: file.slice(offset, offset + size) })
    const data = await response.json()
    if (!response.ok) throw Object.assign(new Error(data.error || 'Upload failed.'), { status: response.status })
    return data
  }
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
        setUpload({ files: remaining, session, percent: 0, eta: 'Starting…', active: true })
        let result
        if (session) result = await sendChunk(file, session, 0, 0, abort.signal)
        else {
          const type = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) && file.type.length <= 100 ? file.type : 'application/octet-stream'
          result = await api(path, 'POST', { name: file.name, size: file.size, type })
          session = result.key
          if (session) result = { offset: 0 }
        }
        const initial = result.offset
        const start = performance.now()
        while (!result.attached) {
          if (abort.signal.aborted) return
          const previous = result.offset
          setUpload({ files: remaining, session, active: true, ...uploadProgress(file.size, previous, previous - initial, performance.now() - start) })
          result = await sendChunk(file, session, previous, settings.chunkSize, abort.signal)
          if (!result.attached && result.offset <= previous) throw new Error('Drive paused the upload. Select Retry to resume.')
        }
        session = undefined
        remaining = remaining.slice(1)
        await reload()
      }
      setUpload(null)
    } catch (problem) {
      if (abort.signal.aborted) return
      setError(problem.message || 'Upload interrupted. Select Retry to resume.')
      setUpload({ files: remaining, session: problem.status === 404 ? undefined : session, active: false })
    } finally { if (!abort.signal.aborted) setBusy(false) }
  }
  function choose(list) {
    const files = Array.from(list)
    if (!files.length || upload) return
    if (files.length + item.attachments.length > maxContentFiles) return setError('Attach up to ' + maxContentFiles + ' files per item.')
    if (files.some(file => file.name.length > 255)) return setError('Use filenames up to 255 characters.')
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
    {settings?.enabled && !upload && <div className="handoff-drop" onDragOver={event => event.preventDefault()}
      onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files) }}>
      <input type="file" multiple hidden ref={picker} onChange={event => { choose(event.target.files); event.target.value = '' }} />
      <button type="button" className="button secondary" onClick={() => picker.current.click()}><Upload size={15} />Upload files</button>
      <span>or drop them here</span>
    </div>}
    {upload && <div className="cc-upload" role="status">
      <span><strong>{upload.files[0].name}</strong>{upload.files.length > 1 && <small> and {upload.files.length - 1} more</small>}</span>
      {upload.active ? <><progress max="100" value={upload.percent} aria-label="Upload progress" /><span>{upload.percent}% · {upload.eta}</span></>
        : <div className="cc-upload-actions"><button type="button" className="button secondary" onClick={() => send(upload.files, upload.session)}>Retry</button>
          <button type="button" className="text-button" onClick={() => { setUpload(null); setError('') }}>Cancel upload</button></div>}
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

function ContentDetail({ item, project, names, team, socialManagers, user, manage, close, edit, reload }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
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
  const canChangeFiles = item.canSubmit && !item.ready
  return <Dialog title={item.title} context={project} status={badgeFor(item)} close={close} busy={busy} className="cc-dialog">
    <div className="detail-body cc-detail">
      <p>{kindLabels[item.kind]} · {formatDate(item.date)} · Planned by {team.find(person => person._id === item.createdBy)?.name || 'a former team member'}</p>

      <section><h3>Files</h3>
        {item.attachments.length ? <ul className="cc-files">{item.attachments.map(file => <li key={file.index + file.name}>
          <span>{file.name}</span>
          {file.link ? <a className="button secondary" href={'/api' + path + '/files/' + file.index} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Open in Drive</a>
            : <a className="button secondary" href={'/api' + path + '/files/' + file.index} download><Download size={15} />Download</a>}
          {canChangeFiles && <button type="button" className="icon-button" disabled={busy} aria-label={'Remove ' + file.name}
            onClick={() => run(() => api(path + '/files/' + file.index, 'DELETE', { version: item.version }))}><Trash2 size={16} /></button>}
        </li>)}</ul> : <p>No files yet. Add the finished file, then mark this content ready.</p>}
        {canChangeFiles && <FileUploader item={item} reload={reload} setBusy={setBusy} />}
      </section>

      {item.canSubmit && <div className="cc-ready-action">
        {item.ready ? <button type="button" className="button secondary" disabled={busy || posted > 0} onClick={() => ready(false)}><RotateCcw size={15} />Move back to preparing</button>
          : <button type="button" className="button primary" disabled={busy || !item.attachments.length} onClick={() => ready(true)}><Check size={16} />Mark ready to post</button>}
        {item.ready && posted > 0 && <small>Undo the posted platforms first to change the files.</small>}
      </div>}

      <section><h3>Posting <span>{posted} of {total} posted</span></h3>
        <ul className="cc-posting">{item.destinations.map(value => <li key={value.clientId + value.platform}>
          <span><strong>{value.platform}</strong><small>{names[value.clientId] || 'Unknown client'}
            {value.postedAt && ' · ' + (team.find(person => person._id === value.postedBy)?.name || 'Former team member') + ', ' + formatDate(value.postedAt)}</small></span>
          {item.canMark ? value.status === 'posted'
            ? <button type="button" className="text-button" disabled={busy} aria-label={'Undo posted on ' + value.platform + ' for ' + names[value.clientId]} onClick={() => mark(value, 'pending')}><Check size={15} />Posted · Undo</button>
            : <button type="button" className="button secondary" disabled={busy} aria-label={'Mark posted on ' + value.platform + ' for ' + names[value.clientId]} onClick={() => mark(value, 'posted')}>Mark posted</button>
            : <Badge status={value.status === 'posted' ? 'Posted' : 'Not posted'} />}
        </li>)}</ul>
        {!item.ready && <p>Platforms can be marked as posted once this content is ready.</p>}
      </section>

      {manage && <form className="cc-assign" key={item.socialManagerIds.join()} onSubmit={event => {
        event.preventDefault()
        const socialManagerIds = new FormData(event.currentTarget).getAll('social')
        void run(() => api(path + '/social-managers', 'PUT', { version: item.version, socialManagerIds }))
      }}>
        <SocialManagerOptions people={socialManagers} chosen={item.socialManagerIds} />
        {!!socialManagers.length && <button className="button secondary" disabled={busy}>Save assignment</button>}
      </form>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {user.role === 'admin' && (confirming ? <><span className="cc-confirm">Delete this content and its posting history?</span>
          <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirming(false)}>Keep</button>
          <button type="button" className="button project-delete-confirm" disabled={busy} onClick={() => run(() => api(path, 'DELETE', { version: item.version }), async () => { close(); await reload() })}>Delete</button></>
          : <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirming(true)}><Trash2 size={15} />Delete</button>)}
        {item.canEdit && !confirming && <button type="button" className="button secondary" disabled={busy} onClick={edit}><Pencil size={15} />Edit details</button>}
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

export function ContentCalendar({ user, team, data: workspace, go }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [client, setClient] = useState('')
  const [state, setState] = useState('')
  const [dialog, setDialog] = useState(null)
  const manage = management(user)
  const current = useRef(month)
  current.current = month
  const load = useCallback(async () => {
    const result = await api(base + '?month=' + month)
    // Ignore a slow response for a month that is no longer shown.
    if (current.current === month) { setData({ ...result, month }); setError('') }
  }, [month])
  const refresh = useCallback(() => load().catch(problem => setError(problem.message)), [load])
  useEffect(() => {
    void refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  const shown = data?.month === month ? data : null
  const projects = useMemo(() => workspace.projects.filter(project => project.status !== 'Complete' &&
    (manage || workspace.assignedProjectIds.includes(project._id))), [workspace, manage])
  // Staff can only post for the clients of projects they work on. The server applies the same rule.
  const clients = useMemo(() => {
    if (manage) return workspace.clients
    const allowed = new Set(workspace.projects.filter(project => workspace.assignedProjectIds.includes(project._id)).map(project => project.client))
    return workspace.clients.filter(entry => allowed.has(entry._id))
  }, [workspace, manage])
  const names = { ...Object.fromEntries(workspace.clients.map(entry => [entry._id, entry.title])), ...shown?.clients }
  const socialManagers = team.filter(person => (person.role ? person.role === 'staff' && person.active : true) && isSocialManager(person.specialty))
  const canPlan = manage || (user.role === 'staff' && projects.length > 0)
  const items = (shown?.items || []).filter(item => !client || item.destinations.some(value => value.clientId === client))
  const visible = items.filter(item => !state || contentState(item).key === state)
  const filterClients = [...new Set([...clients.map(entry => entry._id), ...(shown?.items || []).flatMap(item => item.destinations.map(value => value.clientId))])]
    .sort((a, b) => (names[a] || '').localeCompare(names[b] || ''))
  const selected = dialog?.id ? shown?.items.find(item => item.id === dialog.id) : null

  async function save(details, social) {
    if (dialog.id) await api(base + '/' + dialog.id, 'PATCH', { version: selected.version, data: details })
    else {
      const created = await api(base, 'POST', details)
      // The content is already saved here, so report an assignment problem without asking for a second save.
      if (social.length) await api(base + '/' + created.id + '/social-managers', 'PUT', { version: created.version, socialManagerIds: social })
        .catch(problem => setError('The content was added, but the social media manager was not assigned: ' + problem.message))
    }
    setDialog(dialog.id ? { id: dialog.id } : null)
    if (details.date.slice(0, 7) !== month) { setDialog(null); setMonth(details.date.slice(0, 7)) }
    else await load()
  }

  return <>
    <div className="page-head"><div><h1>Content calendar</h1><p>Plan content, hand over finished files and track what has been posted.</p></div>
      {canPlan && <button className="button primary" onClick={() => setDialog({ mode: 'form', date: today().startsWith(month) ? today() : month + '-01' })}><Plus size={17} />Plan content</button>}</div>
    {error && <div className="error" role="alert">{error} <button className="text-button" onClick={refresh}>Refresh</button></div>}
    {manage && client && <Targets key={client + month} clientId={client} name={names[client]} month={month} items={shown?.items} />}
    <section className="panel cc-panel">
      <div className="toolbar cc-toolbar">
        <div className="cc-month"><button type="button" className="icon-button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={19} /></button>
          <MonthPicker label="Calendar month" value={month} onChange={setMonth} />
          <button type="button" className="icon-button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={19} /></button></div>
        <select aria-label="Filter by client" value={client} onChange={event => setClient(event.target.value)}>
          <option value="">All clients</option>{filterClients.map(id => <option key={id} value={id}>{names[id] || 'Unknown client'}</option>)}</select>
        <select aria-label="Filter by status" value={state} onChange={event => setState(event.target.value)}>
          <option value="">All statuses</option>{states.map(([key, label]) => <option key={key} value={key}>{label} ({items.filter(item => contentState(item).key === key).length})</option>)}</select>
        <button type="button" className="button secondary" onClick={refresh}><RefreshCw size={15} />Refresh</button>
      </div>
      {!shown ? !error && <div className="empty" role="status">Loading calendar…</div> : <>
        {!visible.length && <Empty title={shown.items.length ? 'No content matches these filters' : 'Nothing planned for ' + formatMonth(month)}
          text={shown.items.length ? '' : canPlan ? 'Select Plan content to add the first item.' : 'Content appears here once it is ready and assigned to you.'} />}
        <ContentCalendarGrid month={month} items={visible} clientNames={names} today={today()}
          onSelect={item => setDialog({ id: item.id })} onAdd={canPlan ? date => setDialog({ mode: 'form', date }) : undefined} />
      </>}
    </section>
    {dialog?.mode === 'form' && (!dialog.id || selected) && <ContentForm item={selected} date={dialog.date} projects={projects} clients={clients} names={names}
      socialManagers={socialManagers} manage={manage} go={go} save={save} close={() => setDialog(dialog.id ? { id: dialog.id } : null)} />}
    {dialog?.id && !dialog.mode && selected && <ContentDetail item={selected} project={shown.projects[selected.projectId]} names={names} team={team}
      socialManagers={socialManagers} user={user} manage={manage} reload={load} close={() => setDialog(null)} edit={() => setDialog({ id: selected.id, mode: 'form' })} />}
  </>
}
