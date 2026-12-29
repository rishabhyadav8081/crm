import React, { useState } from 'react'
import { ClipboardCheck } from 'lucide-react'
import { api, Badge, Dialog, formatDate, Person, today } from './ui.jsx'
import './client-portal.css'

function ReviewDialog({ request, team, close, done }) {
  const [declining, setDeclining] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const assignees = form.getAll('assignees')
    if (!declining && !assignees.length) return setError('Select at least one person for this task.')
    setWorking(true)
    setError('')
    try {
      if (declining) await api('/client-requests/' + request._id + '/decline', 'POST', { reason: form.get('reason') })
      else await api('/client-requests/' + request._id + '/approve', 'POST', { title: form.get('title'), description: form.get('description'), deadline: form.get('deadline'), assignees })
      await done(declining ? 'The request was declined and the client can see your reply.' : 'Approved. The task is assigned and the client can follow its progress.')
    } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title="Review client task" context={request.clientName} close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={submit}>
    <div className="wide cr-quote"><strong>{request.title}</strong>{request.description && <p>{request.description}</p>}
      <small>{request.createdByName}, {formatDate(request.createdAt)}{request.neededBy && '. Needed by ' + formatDate(request.neededBy)}</small></div>
    {declining ? <label className="wide">Reply to the client<textarea key="reason" name="reason" required minLength={3} maxLength={1000} rows={4} placeholder="Explain why, or what you need from them" /></label> : <>
      <label className="wide">Task name<input name="title" required maxLength={160} defaultValue={request.title} /></label>
      <label className="wide">Deadline<input name="deadline" type="date" required min={today()} defaultValue={request.neededBy >= today() ? request.neededBy : ''} /></label>
      <label className="wide">Instructions for the team<textarea name="description" rows={4} maxLength={4000} defaultValue={request.description} /></label>
      <fieldset className="wide assignee-options"><legend>Assign to</legend>{team.filter(person => person.active).map(person => <label key={person._id}>
        <input name="assignees" type="checkbox" value={person._id} /><Person team={[person]} id={person._id} /></label>)}</fieldset></>}
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={() => { setDeclining(value => !value); setError('') }}>{declining ? 'Back' : 'Decline'}</button>
      <button className="button primary" disabled={working}>{working ? 'Saving…' : declining ? 'Decline and send reply' : 'Approve and assign'}</button></div>
  </form></Dialog>
}

export function ClientRequests({ requests, team, refresh, reloadTasks }) {
  const [selected, setSelected] = useState(null)
  const [notice, setNotice] = useState('')
  if (!requests.length && !notice) return null
  return <>
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {requests.length > 0 && <section className="panel cr-panel"><div className="cp-section"><h2>Waiting for your approval</h2><Badge status={requests.length + (requests.length === 1 ? ' client task' : ' client tasks')} /></div>
      <ul>{requests.map(request => <li key={request._id}><span className="cp-main"><strong>{request.title}</strong>
        <small>{request.clientName} · {formatDate(request.createdAt)}{request.neededBy && ' · needed by ' + formatDate(request.neededBy)}</small></span>
        <button type="button" className="button primary" aria-label={'Review ' + request.title} onClick={() => { setNotice(''); setSelected(request) }}><ClipboardCheck size={16} />Review</button></li>)}</ul></section>}
    {selected && <ReviewDialog request={selected} team={team} close={() => { setSelected(null); void refresh() }}
      done={async message => { setSelected(null); setNotice(message); await Promise.all([refresh(), reloadTasks()]) }} />}
  </>
}
