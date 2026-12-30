import { management } from '../../shared/workspace.js'
import { useSelectDelete } from './SelectDelete.jsx'
import React, { useEffect, useRef, useState } from 'react'
import { AlarmClock, ArrowUpRight, BellRing, MessageSquare, Plus } from 'lucide-react'
import { api, Badge, Dialog, Empty, formatDate, Person, RowNumber } from './ui.jsx'

export const isUnread = (alert, user) =>
  alert.status === 'open' && alert.assignee === user._id && !alert.acknowledgedAt

const alertTime = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const stamp = value => formatDate(value) + ', ' + alertTime.format(new Date(value))

export function useAlerts(user, enabled = true) {
  const [alerts, setAlerts] = useState([])
  const [alertNotice, setAlertNotice] = useState(null)
  const [alertsError, setAlertsError] = useState('')
  const previous = useRef(null)
  const sequence = useRef(0)
  const refresh = React.useCallback(async () => {
    const request = ++sequence.current
    try {
      const result = await api('/alerts')
      if (request !== sequence.current) return
      const unread = result.filter(alert => isUnread(alert, user))
      const fresh = unread.find(alert => previous.current?.has(alert._id) === false)
      if (fresh) setAlertNotice(fresh)
      previous.current = new Set(unread.map(alert => alert._id))
      setAlerts(result)
      setAlertsError('')
    } catch (error) {
      if (request === sequence.current) setAlertsError(error.message)
    }
  }, [user])

  useEffect(() => {
    if (!enabled) return
    const stream = new EventSource('/api/alerts/events')
    stream.addEventListener('alerts', refresh)
    const interval = setInterval(refresh, 30000)
    refresh()
    return () => {
      sequence.current++
      stream.close()
      clearInterval(interval)
    }
  }, [refresh, enabled])

  useEffect(() => {
    if (!alertNotice) return
    const timeout = setTimeout(() => setAlertNotice(null), 10000)
    return () => clearTimeout(timeout)
  }, [alertNotice])

  return { alerts, alertNotice, alertsError, refresh, dismissAlert: () => setAlertNotice(null) }
}

export function Alerts({ alerts, alertsError, user, team, refresh, focus }) {
  const [filter, setFilter] = useState('open')
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState(focus?.id || '')
  useEffect(() => { if (focus) setSelected(focus.id) }, [focus])
  const candidates = team.filter(person => person._id !== user._id && person.active !== false)
  const displayed = alerts.filter(alert => {
    if (filter === 'mine') return alert.assignee === user._id && alert.status === 'open'
    return alert.status === filter
  })
  const selection = useSelectDelete({
    enabled: user.role === 'admin', items: displayed,
    path: item => '/alerts/' + item._id, refresh: refresh
  })
  return <>
    <div className="page-head">
      <div><h1>Red Alerts</h1><p>Raise a blocker, notify the teammate who can help, and track the discussion.</p></div>
      <button className="button primary" onClick={() => setCreating(true)}><Plus size={18} />Raise an alert</button>
    </div>
    <section className="panel">
      <div className="toolbar alert-toolbar" aria-label="Filter Red Alerts">
        {[
          ['open', 'Open', alerts.filter(alert => alert.status === 'open').length],
          ['mine', 'Assigned to me', alerts.filter(alert => isUnread(alert, user)).length],
          ['resolved', 'Resolved', null]
        ].map(([value, label, count]) => <button key={value} className={'button ' + (filter === value ? 'primary' : 'secondary')}
          aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}{count !== null && <span className="alert-count">{count}</span>}</button>)}
        {selection.controls}
      </div>{selection.feedback}
      {alertsError && <div className="alert-list-error"><p className="error" role="alert">{alertsError}</p><button className="text-button" onClick={refresh}>Retry</button></div>}
      {displayed.length ? <ul className="alert-list">{displayed.map((alert, index) => <li key={alert._id} className={selection.active ? "selectable-list-row" : undefined}>
        {selection.checkbox(alert)}
        <button className="alert-row" onClick={() => setSelected(alert._id)}>
          <span className={'tile ' + (alert.status === 'open' ? 'red' : 'green')}><AlarmClock size={17} /></span>
          <span className="alert-row-copy"><strong><RowNumber index={index} />{alert.title}</strong>
            <small><span className="alert-author"><Person team={team} id={alert.author} fallback={alert.authorName} /> · </span><span className="alert-assignee">Assigned to <Person team={team} id={alert.assignee} fallback={alert.assigneeName} /></span><span className="alert-created"> · {stamp(alert.createdAt)}</span></small></span>
          {isUnread(alert, user) && <Badge status="Needs your attention" />}
          <span className="alert-replies"><MessageSquare size={15} />{alert.commentCount}</span>
          <ArrowUpRight className="alert-row-arrow" size={17} />
        </button>
      </li>)}</ul> : <Empty title={filter === 'resolved' ? 'No resolved alerts' : filter === 'mine' ? 'No open alerts assigned to you' : 'No open blockers'} />}
    </section>
    {creating && <NewAlert candidates={candidates} close={() => setCreating(false)} created={alert => {
      setCreating(false)
      setFilter('open')
      setSelected(alert._id)
      refresh()
    }} />}
    {selected && <AlertThread key={selected} alertId={selected} summary={alerts.find(alert => alert._id === selected)} user={user} team={team}
      close={() => setSelected('')} refresh={refresh} />}
  </>
}

function NewAlert({ candidates, close, created }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true)
    setError('')
    try { created(await api('/alerts', 'POST', data)) }
    catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  return <Dialog title="Raise a Red Alert" close={close} busy={working}>
    <form className="form-grid" onSubmit={submit}>
      <label className="wide">What is blocked?<input name="title" required minLength={3} maxLength={120} placeholder="e.g. Final footage needed for the launch edit" /></label>
      <label className="wide">Who can unblock it?<select name="assignee" required defaultValue="">
        <option value="" disabled>Select a teammate</option>
        {candidates.map(person => <option key={person._id} value={person._id}>{person.name}{person.specialty ? ' · ' + person.specialty : ''}</option>)}
      </select></label>
      <label className="wide">What do you need from them?<textarea name="description" rows={4} required maxLength={2000} placeholder="Include a deadline or where to find the relevant files, if helpful." /></label>
      {!candidates.length && <p className="wide">There are no other active teammates to notify yet.</p>}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide">
        <button type="button" className="button secondary" onClick={close} disabled={working}>Cancel</button>
        <button className="button primary" disabled={working || !candidates.length}>{working ? 'Sending…' : 'Raise alert and notify'}</button>
      </div>
    </form>
  </Dialog>
}

function AlertThread({ alertId, summary, user, team, close, refresh }) {
  const [alert, setAlert] = useState(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const updated = summary?.updatedAt
  useEffect(() => {
    let active = true
    api('/alerts/' + alertId).then(value => { if (active) setAlert(value) })
      .catch(problem => { if (active) setError(problem.message) })
    return () => { active = false }
  }, [alertId, updated])
  async function update(path, method, body, after) {
    setWorking(true)
    setError('')
    try {
      setAlert(await api('/alerts/' + alertId + path, method, body))
      after?.()
      refresh()
    } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  function comment(event) {
    event.preventDefault()
    const form = event.currentTarget
    update('/comments', 'POST', { text: new FormData(form).get('text') }, () => form.reset())
  }
  const selection = useSelectDelete({
    enabled: user.role === 'admin', items: alert?.comments || [],
    path: item => '/alerts/' + alertId + '/comments/' + item._id, describe: item => item.text,
    refresh: async removed => {
      setAlert(previous => ({ ...previous, comments: previous.comments.filter(item => !removed.includes(item._id)) }))
      setAlert(await api('/alerts/' + alertId))
      await refresh()
    }
  })
  const canResolve = alert && (management(user) || [alert.author, alert.assignee].includes(user._id))
  return <Dialog title={alert?.title || 'Red Alert'} close={close} busy={working}>
    <div className="detail-body alert-thread">
      {alert ? <>
        <div className="alert-meta"><Badge status={alert.status === 'open' ? 'Open blocker' : 'Resolved'} />
          <span>Assigned to <Person team={team} id={alert.assignee} fallback={alert.assigneeName} />{alert.acknowledgedAt && ' · Acknowledged'}</span></div>
        <p className="alert-description">{alert.description}</p>
        <small>Raised by <Person team={team} id={alert.author} fallback={alert.authorName} /> · {stamp(alert.createdAt)}</small>
        {alert.resolvedAt && <small>Resolved by {alert.resolvedBy} · {stamp(alert.resolvedAt)}</small>}
        {(isUnread(alert, user) || canResolve) && <div className="dialog-actions">
          {isUnread(alert, user) && <button className="button secondary" disabled={working}
            onClick={() => update('', 'PATCH', { action: 'acknowledge' })}><BellRing size={16} />Acknowledge</button>}
          {canResolve && <button className="button secondary" disabled={working}
            onClick={() => update('', 'PATCH', { action: alert.status === 'open' ? 'resolve' : 'reopen' })}>{alert.status === 'open' ? 'Mark resolved' : 'Reopen'}</button>}
        </div>}
        <section className="alert-comments">
          <h3>Discussion</h3>
          {selection.controls}{selection.feedback}
          {alert.comments.length ? <ul>{alert.comments.map(item => <li key={item._id}>
            {selection.checkbox(item)}
            <div><Person team={team} id={item.author} fallback={item.authorName} /><small>{stamp(item.at)}</small></div><p>{item.text}</p>
          </li>)}</ul> : <p>No comments yet.</p>}
          <form onSubmit={comment}>
            <label>Add a comment<textarea name="text" rows={3} required maxLength={2000} /></label>
            <button className="button primary" disabled={working}>Post comment</button>
          </form>
        </section>
      </> : !error && <p role="status">Loading alert…</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Dialog>
}
