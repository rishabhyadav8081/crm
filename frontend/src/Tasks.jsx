import { management } from '../../shared/workspace.js'
import { useSelectDelete } from './SelectDelete.jsx'
import React, { useCallback, useEffect, useState } from 'react'
import { Flag, Plus, RefreshCw, Upload } from 'lucide-react'
import { isContentMaker } from '../../shared/content-calendar.js'
import { ClientRequests } from './ClientRequests.jsx'
import { DropDialog } from './ContentBox.jsx'
import { contentState } from './ContentCalendarGrid.jsx'
import { MediaCollage } from './ContentMedia.jsx'
import { api, Badge, InlinePanel, Empty, formatDate, Person, today, RowNumber } from './ui.jsx'

const statuses = ['Assigned', 'In progress', 'Blocked', 'Complete']

// Finished files go to the content box under the task's name, ready for the social media team.
function TaskContent({ task, reload }) {
  const [data, setData] = useState(null)
  const [settings, setSettings] = useState(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(() => api('/content-calendar/source/task/' + task._id).then(value => { setData(value); setError('') })
    .catch(problem => setError(problem.message)), [task._id])
  useEffect(() => { void load() }, [load])
  useEffect(() => { api('/handoff-drive').then(setSettings).catch(() => setSettings({ enabled: false })) }, [])
  return <section className="task-content">
    <div className="task-content-head"><div><h3>Finished files</h3><p>Send approved work to the content box for posting.</p></div>
      <button type="button" className="button primary" disabled={!data || !settings} onClick={() => setOpen(true)}><Upload size={16} />Send files</button></div>
    {!!data?.items.length && <ul>{data.items.map(item => <li key={item.id}><MediaCollage item={item} /><strong>{item.title}</strong>
      <span>{item.date ? formatDate(item.date) + ' · ' : 'In the content box · '}{contentState(item).label}</span></li>)}</ul>}
    {error && <p className="error" role="alert">{error}</p>}
    {open && <DropDialog task={task} clients={data.clients} settings={settings} close={() => setOpen(false)}
      saved={async () => { setOpen(false); await Promise.all([load(), reload()]) }} />}
  </section>
}

function TaskForm({ task, clients, team, close, save }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const assignees = form.getAll('assignees')
    if (!assignees.length) {
      setError('Select at least one employee.')
      return
    }
    setWorking(true)
    setError('')
    try { await save({ title: form.get('title'), description: form.get('description'), deadline: form.get('deadline'), client: form.get('client'), assignees }) }
    catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  return <InlinePanel title={task ? 'Edit task' : 'Assign task'} close={close} busy={working}>
    <form className="form-grid" onSubmit={submit}>
      <label>Task name<input name="title" required maxLength={160} defaultValue={task?.title} /></label>
      <label>Deadline<input name="deadline" type="date" required defaultValue={task?.deadline} /></label>
      <label className="wide">Client (optional)<select name="client" defaultValue={task?.client || ''}><option value="">No client</option>
        {clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>
      <label className="wide">Instructions<textarea name="description" maxLength={4000} rows={3} defaultValue={task?.description} /></label>
      <fieldset className="wide assignee-options"><legend>Assigned employees</legend>
        {team.filter(person => person.active).map(person => <label key={person._id}>
          <input name="assignees" type="checkbox" value={person._id} defaultChecked={task?.assignees.includes(person._id)} />
          <Person team={[person]} id={person._id} />
        </label>)}
      </fieldset>
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>Save task</button></div>
    </form>
  </InlinePanel>
}

function TaskDetail({ task, user, team, manage, admin, close, edit, save, reload }) {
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
      <div className="task-meta"><Badge status={task.status} /><span>Due {formatDate(task.deadline)}</span>{task.request && <span>Requested by the client, who can follow its status</span>}</div>
      {task.description && <p className="preserve-lines">{task.description}</p>}
      <div className="task-people">{task.assignees.map(id => <Person key={id} team={team} id={id} />)}</div>
      <div className="task-meta">
        {(manage || task.status !== 'Complete') && <label className="task-status">Status<select disabled={busy} value={task.status}
          onChange={event => update({ action: 'status', revision: task.revision, status: event.target.value })}>
          {statuses.map(status => <option key={status}>{status}</option>)}
        </select></label>}
        {manage && <button className="button secondary" disabled={busy} onClick={edit}>Edit task</button>}
      </div>
      {(manage || (task.assignees.includes(user._id) && isContentMaker(user))) && <TaskContent task={task} reload={reload} />}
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

export function Tasks({ requests, refreshRequests, clients, team, user, taskId, go }) {
  const [tasks, setTasks] = useState(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState(null)
  const manage = management(user)
  const load = useCallback(async () => {
    try { setTasks(await api('/tasks')); setError('') }
    catch (problem) { setError(problem.message) }
  }, [])
  useEffect(() => { void load() }, [load])
  const selected = tasks?.find(task => task._id === taskId)
  const close = () => {
    if (dialog?.mode === 'form' && taskId) setDialog({ mode: 'detail' })
    else { setDialog(null); go('tasks') }
  }
  async function save(method, body, keepOpen) {
    const result = await api('/tasks' + (selected ? '/' + selected._id : ''), method, body)
    setTasks(previous => selected ? previous.map(task => task._id === result._id ? result : task) : [result, ...(previous || [])])
    if (!keepOpen) { setDialog(null); go('tasks/' + result._id) }
  }
  const visible = tasks?.filter(task => (!status || task.status === status) && task.title.toLowerCase().includes(query.trim().toLowerCase()))
  const selection = useSelectDelete({ enabled: user.role === 'admin', items: visible || [],
    path: item => '/tasks/' + item._id, refresh: removed => {
      setTasks(previous => previous.filter(item => !removed.includes(item._id)))
      return load()
    } })
  if (dialog?.mode === 'form') return <TaskForm task={selected} clients={clients} team={team} close={close}
    save={details => selected ? save('PATCH', { action: 'edit', details, revision: selected.revision }) : save('POST', details)} />
  if (taskId) {
    if (error) return <p className="error" role="alert">{error} <button className="text-button" onClick={load}>Retry</button></p>
    if (!tasks) return <p role="status">Loading task…</p>
    if (!selected) return <Empty title="Task unavailable" />
    return <TaskDetail task={selected} user={user} team={team} manage={manage} admin={user.role === 'admin'} reload={load} close={close}
      edit={() => setDialog({ mode: 'form' })} save={change => save('PATCH', change, true)} />
  }
  return <>
    <div className="page-head"><div><h1>Tasks</h1><p>Assignments, deadlines and updates from your team.</p></div>
      {manage && <button className="button primary" onClick={() => setDialog({ mode: 'form' })}><Plus size={17} />Assign task</button>}</div>
    {error && <p className="error" role="alert">{error}</p>}
    {manage && <ClientRequests requests={requests} team={team} refresh={refreshRequests} reloadTasks={load} />}
    <section className="panel">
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
          <td role="cell" data-label="Assigned employees"><div className="task-people">{task.assignees.map(id => <Person key={id} team={team} id={id} />)}</div></td>
          <td role="cell" data-label="Deadline" className={task.status !== 'Complete' && task.deadline < today() ? 'overdue' : ''}>{formatDate(task.deadline)}</td>
          <td role="cell" data-label="Status"><Badge status={task.status} /></td>
        </tr>)}</tbody></table></div>
        : tasks ? <Empty title="No matching tasks" /> : !error && <div className="empty" role="status">Loading tasks…</div>}
    </section>

  </>
}
