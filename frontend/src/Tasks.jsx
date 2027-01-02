import { management } from '../../shared/workspace.js'
import { assignsWork, duration, extraPosts, fileKinds, filesNeeded, isCombined, isCameraWorker, isLate, isRunning, needsFiles, taskKinds, taskStatuses as statuses, timeSpent } from '../../shared/work.js'
import { useSelectDelete } from './SelectDelete.jsx'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, Flag, Pause, Pencil, Play, Plus, RefreshCw, Upload } from 'lucide-react'
import { ClientRequests } from './ClientRequests.jsx'
import { BulkUpload } from './BulkUpload.jsx'
import { TransferRequests, TransferWork } from './Transfers.jsx'
import { DropDialog } from './ContentBox.jsx'
import { contentState } from './ContentCalendarGrid.jsx'
import { MediaCollage } from './ContentMedia.jsx'
import { api, Badge, Dialog, InlinePanel, Empty, formatDate, Person, today, RowNumber } from './ui.jsx'
import { FolderFiles } from './CameraFiles.jsx'
import { BoardFilters, LineUp, WeekBoard } from './WorkBoard.jsx'
import { MyWork } from './MyWork.jsx'
import { FixedWork, WorkReport } from './WorkReport.jsx'
import { dueLabel, SentCount, useNow } from './WorkCard.jsx'
import './people.css'
import './content-calendar.css'
import './work.css'

// Finished files go to the content box under the task's name, ready for the social media team.
function TaskContent({ task, user, reload }) {
  const combined = isCombined(task)
  const [data, setData] = useState(null)
  const [settings, setSettings] = useState(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(() => api('/content-calendar/source/task/' + task._id).then(value => { setData(value); setError('') })
    .catch(problem => setError(problem.message)), [task._id])
  useEffect(() => { void load() }, [load])
  useEffect(() => { api('/handoff-drive').then(setSettings).catch(() => setSettings({ enabled: false })) }, [])
  return <section className="task-content">
    <div className="task-content-head"><div><h3>Finished files</h3><p>{combined ? 'Upload them together as a ZIP or files, now or in parts. ' : ''}These go to a manager and admin for approval, then to posting.</p></div>
      <button type="button" className="button primary" disabled={!data || !settings} onClick={() => setOpen(true)}><Upload size={16} />{combined ? 'Bulk upload' : 'Send files'}</button></div>
    <SentCount task={task} />
    {!!data?.saved?.length && <SavedWork key={data.saved.map(item => item.id).join()} task={task} items={data.saved} done={async () => { await Promise.all([load(), reload()]) }} />}
    {!!data?.items.length && <ul>{data.items.map(item => <li key={item.id}><MediaCollage item={item} /><strong>{item.title}</strong>
      <span>{item.date ? formatDate(item.date) + ' · ' : ''}{contentState(item).label}</span>{item.review?.state === 'rejected' && <><p className="rv-comment">{item.review.comment}</p><a className="text-button" href={'#dropbox/' + item.id}>Change the files</a></>}</li>)}</ul>}
    {error && <p className="error" role="alert">{error}</p>}
    {open && combined && <BulkUpload user={user} task={task} clients={data.clients} settings={settings} close={() => setOpen(false)} saved={async () => { setOpen(false); await Promise.all([load(), reload()]) }} />}
    {open && !combined && <DropDialog user={user} task={task} clients={data.clients} settings={settings} close={() => setOpen(false)}
      saved={async () => { setOpen(false); await Promise.all([load(), reload()]) }} />}
  </section>
}

// Extra work from earlier. As much as this task still needs is already selected.
function SavedWork({ task, items, done }) {
  const needed = isCombined(task) ? filesNeeded(task) - (task.sent || 0) : 1
  const [chosen, setChosen] = useState(() => { const extra = extraPosts(items.map(item => item.attachments.length), needed); return items.filter((_item, index) => !extra[index]).map(item => item.id) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = items.filter(item => chosen.includes(item.id)), files = selected.reduce((total, item) => total + item.attachments.length, 0)
  async function use() {
    setBusy(true); setError('')
    try { await api('/content-calendar/source/task/' + task._id + '/saved', 'PUT', { items: selected.map(item => item.id) }); await done() } catch (problem) { setError(problem.message); setBusy(false) }
  }
  return <div className="tr-box sw-box"><p><strong>Saved work for this client.</strong> Select what belongs to this task. You do not have to upload it again.</p>
    <ul className="am-list">{items.map(item => <li key={item.id}><label><MediaCollage item={item} /><span className="am-title"><input type="checkbox" disabled={busy} checked={chosen.includes(item.id)} onChange={() => setChosen(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id])} /><span><strong>{item.title}</strong></span></span></label></li>)}</ul>
    {error && <p className="error" role="alert">{error}</p>}
    <div><button type="button" className="button primary" disabled={busy || !selected.length} onClick={use}><Check size={16} />{busy ? 'Sending…' : 'Mark ' + files + ' complete and send for approval'}</button></div>
  </div>
}

const contentKind = kind => fileKinds.includes(kind)
export function TaskForm({ title = 'Assign task', task, defaults, clients, projects, team, close, save }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [client, setClient] = useState(task?.client || defaults?.client || '')
  const [kind, setKind] = useState(task?.kind || defaults?.kind || (task ? 'other' : 'graphic'))
  const chosen = task?.assignees || defaults?.assignees || []
  const people = team.filter(person => person.active !== false && !isCameraWorker(person))
  const listed = projects.filter(project => !client || project.client === client)
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setWorking(true)
    setError('')
    try {
      await save({ title: form.get('title'), description: form.get('description'), deadline: form.get('deadline'), time: form.get('time'), client, project: form.get('project') || '',
        kind, priority: form.get('priority') === 'on', ...(fileKinds.includes(kind) && client ? { quantity: Number(form.get('quantity')) || 1 } : {}), assignees: form.getAll('assignees') })
    } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={task ? 'Edit task' : title} close={close} busy={working} className="cc-dialog">
    <form className="form-grid" onSubmit={submit}>
      <label className="wide">Task name<input name="title" required maxLength={160} defaultValue={task?.title || defaults?.title} /></label>
      <label>Client<select value={client} onChange={event => setClient(event.target.value)}><option value="">No client</option>
        {clients.map(entry => <option key={entry._id} value={entry._id}>{entry.title}</option>)}</select></label>
      <label>Type<select value={kind} onChange={event => setKind(event.target.value)}>{Object.entries(taskKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {contentKind(kind) && client && <label className="wide">{task?.setOf > 1 ? 'How many sets' : 'How many'}<small>More than one makes one combined task with its own progress</small><input name="quantity" type="number" min={1} max={100} required defaultValue={task?.quantity || 1} /></label>}
      <label>Deadline<input name="deadline" type="date" required defaultValue={task?.deadline || defaults?.deadline || today()} /></label>
      <label>Time<input name="time" type="time" required defaultValue={task?.time || '18:00'} /></label>
      {(listed.length > 0 || task?.project) && <label className="wide">Project<small>Optional</small><select name="project" key={client} defaultValue={task?.project || ''}><option value="">No project</option>
        {task?.project && !listed.some(project => project._id === task.project) && <option value={task.project}>Current project</option>}
        {listed.map(project => <option key={project._id} value={project._id}>{project.title}</option>)}</select></label>}
      <label className="wide">Instructions<textarea name="description" maxLength={4000} rows={3} defaultValue={task?.description || defaults?.description} /></label>
      <label className="wide ci-check"><input name="priority" type="checkbox" defaultChecked={task?.priority} />Priority: put this first in their line, in red</label>
      <fieldset className="wide people-choices"><legend>Give to</legend>
        {people.map(person => <label key={person._id}><input name="assignees" type="checkbox" value={person._id} defaultChecked={chosen.includes(person._id)} />{person.name}</label>)}
      </fieldset>
      <p className="wide wb-note">Choose nobody to put it in Unassigned.{contentKind(kind) && client ? ' It completes when the finished files are approved.' : ''}</p>
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>{working ? 'Saving…' : 'Save task'}</button></div>
    </form>
  </Dialog>
}
function DuplicateDialog({ task, team, close, save }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setWorking(true); setError('')
    try { await save({ title: form.get('title'), deadline: form.get('deadline'), time: form.get('time'), assignees: form.getAll('assignees') }) }
    catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title="Duplicate task" context={task.title} close={close} busy={working}><form className="form-grid" onSubmit={submit}>
    <label className="wide">Task name<input name="title" required maxLength={160} defaultValue={task.title} /></label>
    <label>Deadline<input name="deadline" type="date" required defaultValue={task.deadline < today() ? today() : task.deadline} /></label><label>Time<input name="time" type="time" required defaultValue={task.time || '18:00'} /></label>
    <fieldset className="wide people-choices"><legend>Give to</legend>{team.filter(person => person.active !== false && !isCameraWorker(person)).map(person => <label key={person._id}><input name="assignees" type="checkbox" value={person._id} />{person.name}</label>)}</fieldset>
    <p className="wide wb-note">The instructions, client{task.media?.length ? ', camera files' : ''} and type are copied.</p>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : 'Duplicate'}</button></div>
  </form></Dialog>
}
// Raw material from the camera team that belongs to this work.
function TaskMedia({ task }) {
  const [folders, setFolders] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api('/media?task=' + task._id).then(setFolders).catch(problem => setError(problem.message)) }, [task._id])
  return <section className="task-content"><div className="task-content-head"><div><h3>Camera files</h3><p>Download these to start.</p></div></div>
    {folders?.map(folder => <div key={folder._id}><strong>{folder.title}</strong><small className="wb-note"> by {folder.createdByName}</small><FolderFiles folder={folder} /></div>)}
    {error && <p className="error" role="alert">{error}</p>}</section>
}

function TaskDetail({ task, user, team, clients, projects, manage, admin, close, edit, duplicate, save, reload }) {
  const now = useNow()
  const mine = task.assignees.includes(user._id), handedIn = ['Complete', 'In review'].includes(task.status), running = isRunning(task, user._id)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function update(change, form) {
    setBusy(true)
    setError('')
    try { await save(change); form?.reset() }
    catch (problem) { setError(problem.message) }
    finally { setBusy(false) }
  }
  const messages = task.activity.filter(entry => ['Comment', 'Flag'].includes(entry.kind))
  const selection = useSelectDelete({ enabled: admin, items: messages,
    path: item => '/tasks/' + task._id + '/messages/' + item._id, describe: item => item.text,
    refresh: reload })
  return <InlinePanel title={task.title} close={close} busy={busy}>
    <div className="detail-body">
      <div className="task-meta"><Badge status={task.status} /><span>Due {dueLabel(task)}</span><span>{taskKinds[task.kind || 'other']}</span>{task.priority && <span className="wb-tag wb-tag-important">Priority</span>}{task.client && <span>{clients.find(client => client._id === task.client)?.title}</span>}{task.project && <span>Project: {projects.find(project => project._id === task.project)?.title || 'finished project'}</span>}{timeSpent(task, '', now) > 0 && <span>{duration(timeSpent(task, '', now))} spent</span>}{task.request && <span>Requested by the client, who can follow its status</span>}</div>
      {task.description && <p className="preserve-lines">{task.description}</p>}
      <div className="task-people">{task.assignees.length ? task.assignees.map(id => <Person key={id} team={team} id={id} />) : 'Nobody has this yet.'}</div>
      <div className="task-meta">
        {mine && !handedIn && <button type="button" className={'button ' + (running ? 'secondary' : 'primary')} disabled={busy} onClick={() => update({ action: 'timer', revision: task.revision, running: !running })}>{running ? <><Pause size={15} />Pause</> : <><Play size={15} />{timeSpent(task, user._id, now) ? 'Continue' : 'Start'}</>}</button>}
        {(manage || !handedIn) && <label className="task-status">Status<select disabled={busy} value={task.status}
          onChange={event => update({ action: 'status', revision: task.revision, status: event.target.value })}>
          {statuses.filter(status => manage || status === task.status || (status !== 'In review' && (status !== 'Complete' || !needsFiles(task)))).map(status => <option key={status}>{status}</option>)}
        </select></label>}
        {manage && <button className="button secondary" disabled={busy} onClick={edit}><Pencil size={15} />Edit task</button>}
        {manage && <button type="button" className="button secondary" disabled={busy} onClick={duplicate}><Copy size={15} />Duplicate</button>}
      </div>
      {mine && !handedIn && <TransferWork key={task._id} type="task" id={task._id} title={task.title} user={user} moved={async () => { await reload(); close() }} />}
      {!!task.media?.length && <TaskMedia task={task} />}
      {(manage || (mine && task.client)) && <TaskContent task={task} user={user} reload={reload} />}
      <div className="history"><h3>Activity</h3>{selection.controls}{selection.feedback}<ul>{[...task.activity].reverse().map(entry => <li key={entry._id}>
        {messages.includes(entry) && selection.checkbox(entry)}
        <strong>{entry.kind === 'Flag' && <Flag size={14} className="overdue" aria-label="Flag" />} {entry.kind}</strong>
        <p className="preserve-lines">{entry.text}</p>
        <span><Person team={team} id={entry.actor} fallback={entry.actorName} /> · {formatDate(entry.at)}</span>
      </li>)}</ul></div>
      <form className="task-message" onSubmit={event => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        update({ action: 'message', kind: form.get('kind'), text: form.get('text') }, event.currentTarget)
      }}>
        <label>Message<textarea name="text" required rows={2} maxLength={2000} /></label>
        <div className="dialog-actions"><select name="kind" aria-label="Message type"><option>Comment</option><option>Flag</option></select>
          <button className="button primary" disabled={busy}>Post message</button></div>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </InlinePanel>
}

const views = [['week', 'Week'], ['lineup', 'Line-up'], ['mine', 'My work'], ['report', 'Productivity'], ['fixed', 'Fixed monthly'], ['all', 'All tasks']]
export function Tasks({ refreshCounts, requests, refreshRequests, team, user, taskId, go }) {
  const [tasks, setTasks] = useState(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState(null)
  const manage = assignsWork(user), reviews = management(user)
  const [options, setOptions] = useState({ clients: [], projects: [] })
  const [filters, setFilters] = useState({ person: '', client: '', kind: '' })
  const now = useNow()
  const { clients, projects } = options
  const allowed = views.filter(([key]) => key === 'mine' ? user.role !== 'admin' : key === 'all' || (['report', 'fixed'].includes(key) ? reviews : manage))
  const view = allowed.some(([key]) => key === taskId) ? taskId : ''
  const shown = view || (taskId ? '' : allowed[0][0])
  const load = useCallback(async () => {
    try { setTasks(await api('/tasks')); setError('') }
    catch (problem) { setError(problem.message) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { api('/work/options').then(setOptions).catch(problem => setError(problem.message)) }, [])
  // Other people's changes appear on their own, but never while a card is being dragged.
  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible' && !document.querySelector('.wb-dropping, dialog[open]')) void load() }
    const timer = setInterval(check, 30_000)
    window.addEventListener('focus', check)
    return () => { clearInterval(timer); window.removeEventListener('focus', check) }
  }, [load])
  const [busy, setBusy] = useState(false)
  // Cards change at once and go back if the server refuses.
  async function update(task, change) {
    setBusy(true)
    try {
      const saved = await api('/tasks/' + task._id, 'PATCH', { ...change, revision: task.revision })
      setTasks(previous => previous.map(entry => entry._id === saved._id ? saved : entry))
      setError('')
      if (change.action === 'timer') await load()
    } catch (problem) { await load(); setError(problem.message) }
    finally { setBusy(false) }
  }
  async function move(task, { from, to, deadline, rank }) {
    if (from === to && (!deadline || deadline === task.deadline) && rank === undefined) return
    setTasks(previous => previous.map(entry => entry._id === task._id ? { ...entry, assignees: from ? [...new Set(entry.assignees.map(id => id === from ? to : id))].filter(Boolean) : [to].filter(Boolean), ...(deadline ? { deadline } : {}), ...(rank !== undefined ? { rank } : deadline && deadline !== entry.deadline ? { rank: null } : {}) } : entry))
    await update(task, { action: 'move', from, to, ...(deadline ? { deadline } : {}), ...(rank === undefined ? {} : { rank }) })
  }
  const setPriority = (task, priority) => { setTasks(previous => previous.map(entry => entry._id === task._id ? { ...entry, priority } : entry)); void update(task, { action: 'priority', priority }) }
  const selected = tasks?.find(task => task._id === taskId)
  const back = useRef('tasks')
  if (!selected) back.current = shown ? 'tasks/' + shown : back.current
  const close = () => dialog ? setDialog(null) : go(back.current)
  async function save(method, body, keepOpen) {
    const result = await api('/tasks' + (selected ? '/' + selected._id : ''), method, body)
    setTasks(previous => selected ? previous.map(task => task._id === result._id ? result : task) : [result, ...(previous || [])])
    if (!keepOpen) setDialog(null)
  }
  const visible = tasks?.filter(task => (!status || task.status === status) && task.title.toLowerCase().includes(query.trim().toLowerCase()))
  const selection = useSelectDelete({ enabled: user.role === 'admin', items: visible || [],
    path: item => '/tasks/' + item._id, refresh: removed => {
      setTasks(previous => previous.filter(item => !removed.includes(item._id)))
      return load()
    } })
  const form = dialog?.mode === 'form' ? <TaskForm task={selected} clients={clients} projects={projects} team={team} close={close}
    save={details => selected ? save('PATCH', { action: 'edit', details, revision: selected.revision }) : save('POST', details)} />
    : dialog?.mode === 'duplicate' && selected ? <DuplicateDialog task={selected} team={team} close={close} save={async details => { const copy = await api('/tasks/' + selected._id + '/duplicate', 'POST', details); setTasks(previous => [copy, ...previous]); setDialog(null); go('tasks/' + copy._id) }} /> : null
  if (taskId && !view) {
    if (error && !selected) return <p className="error" role="alert">{error} <button className="text-button" onClick={load}>Retry</button></p>
    if (!tasks) return <p role="status">Loading task…</p>
    if (!selected) return <Empty title="Task unavailable" />
    return <><TaskDetail task={selected} user={user} team={team} clients={clients} projects={projects} manage={manage} admin={user.role === 'admin'} reload={load} close={close} duplicate={() => setDialog({ mode: 'duplicate' })}
      edit={() => setDialog({ mode: 'form' })} save={change => save('PATCH', change, true)} />{form}</>
  }
  const board = ['week', 'lineup'].includes(shown), open = task => go('tasks/' + task._id)
  const filtered = (tasks || []).filter(task => (!filters.client || task.client === filters.client) && (!filters.kind || (task.kind || 'other') === filters.kind))
  const boardProps = { team, tasks: filtered, allTasks: tasks || [], clients, filters, now, open, move, setPriority, canArrange: manage }
  return <>
    <div className="page-head"><div><h1>{manage ? 'Work board' : 'My work'}</h1><p>{manage ? 'Who does what, in which order, and by when.' : 'Your work in the order to do it.'}</p></div>
      {manage && <button className="button primary" onClick={() => setDialog({ mode: 'form' })}><Plus size={17} />Assign task</button>}</div>
    {allowed.length > 1 && <div className="people-tabs wb-tabs" role="group" aria-label="View">{allowed.map(([key, label]) => <button type="button" key={key} aria-pressed={shown === key} onClick={() => go('tasks/' + key)}>{label}</button>)}</div>}
    {error && <p className="error" role="alert">{error}</p>}
    {form}
    {reviews && ['week', 'all'].includes(shown) && <ClientRequests requests={requests} team={team} refresh={refreshRequests} reloadTasks={load} />}
    {reviews && ['week', 'lineup', 'all'].includes(shown) && <TransferRequests go={go} changed={async () => { await Promise.all([load(), refreshCounts()]) }} />}
    {board && <div className="wb-filters"><BoardFilters team={team} tasks={tasks || []} clients={clients} filters={filters} setFilters={setFilters} /></div>}
    {!tasks && shown !== 'all' && !error && <p role="status">Loading work…</p>}
    {tasks && shown === 'week' && <WeekBoard {...boardProps} showLineUp={person => { setFilters({ ...filters, person }); go('tasks/lineup') }} />}
    {tasks && shown === 'lineup' && <LineUp {...boardProps} />}
    {tasks && shown === 'mine' && <MyWork user={user} tasks={tasks} clients={clients} now={now} open={open} update={update} busy={busy} />}
    {shown === 'report' && <WorkReport showPerson={person => { setFilters({ person, client: '', kind: '' }); go('tasks/lineup') }} />}
    {shown === 'fixed' && <FixedWork clients={clients} team={team} reload={load} />}
    {shown === 'all' && <section className="panel">
      <div className="toolbar"><input type="search" aria-label="Search tasks" placeholder="Search tasks" value={query} onChange={event => setQuery(event.target.value)} />
        <select aria-label="Task status" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">All statuses</option>{statuses.map(value => <option key={value}>{value}</option>)}</select>
        <button className="button secondary" onClick={load}><RefreshCw size={15} />Refresh</button>{selection.controls}</div>{selection.feedback}
      {visible?.length ? <div className="table-scroll mobile-records"><table role="table"><thead role="rowgroup"><tr role="row">{selection.active && <th role="columnheader" scope="col">Select</th>}<th role="columnheader" scope="col" className="row-number-column">No.</th><th role="columnheader">Task</th><th role="columnheader">Assigned employees</th><th role="columnheader">Deadline</th><th role="columnheader">Status</th></tr></thead>
        <tbody role="rowgroup">{visible.map((task, index) => <tr role="row" key={task._id}>
          {selection.active && <td role="cell" className="mobile-record-select">{selection.checkbox(task)}</td>}
            <td role="cell" className="row-number-column"><RowNumber index={index} /></td>
          <th role="rowheader" scope="row"><button className="row-title" onClick={() => go('tasks/' + task._id)}>{task.title}</button>
            {task.activity.some(entry => entry.kind === 'Flag') && <small className="overdue">Flagged updates</small>}</th>
          <td role="cell" data-label="Assigned employees"><div className="task-people">{task.assignees.length ? task.assignees.map(id => <Person key={id} team={team} id={id} />) : 'Unassigned'}</div></td>
          <td role="cell" data-label="Deadline" className={isLate(task) ? 'overdue' : ''}>{dueLabel(task)}</td>
          <td role="cell" data-label="Status"><Badge status={task.status} /></td>
        </tr>)}</tbody></table></div>
        : tasks ? <Empty title="No matching tasks" /> : !error && <div className="empty" role="status">Loading tasks…</div>}
    </section>}
  </>
}
