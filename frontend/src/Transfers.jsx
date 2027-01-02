import React, { useCallback, useEffect, useState } from 'react'
import { ArrowRightLeft, Check } from 'lucide-react'
import { management } from '../../shared/workspace.js'
import { api, Badge, Dialog, formatDate } from './ui.jsx'
import './client-portal.css'
import './bulk.css'

const what = request => request.type === 'task' ? 'Task' : 'Project' + (request.stage ? ', ' + request.stage : '')
// Lets people pass their own work to someone else. Staff need a manager or an admin to agree first.
export function TransferWork({ type, id, part = '', title, user, moved }) {
  const [request, setRequest] = useState(null)
  const [open, setOpen] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const direct = management(user)
  const load = useCallback(() => api('/transfers').then(rows => setRequest(rows.find(row => row.ref === id && (row.part || '') === part && row.from === user._id && ['Pending', 'Declined'].includes(row.status)) || null)).catch(() => {}), [id, part, user._id])
  useEffect(() => { void load() }, [load])
  const [people, setPeople] = useState([])
  useEffect(() => { if (open) api('/transfers/people').then(setPeople).catch(problem => setError(problem.message)) }, [open])
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setWorking(true); setError('')
    try {
      await api('/transfers', 'POST', { type, id, part, to: form.get('to'), note: form.get('note') })
      setOpen(false)
      if (direct) await moved()
      else await load()
    } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  async function cancel() {
    try { await api('/transfers/' + request._id + '/cancel', 'POST', {}); setError('') } catch (problem) { setError(problem.message) }
    await load()
  }
  return <div className="tr-work">
    {request?.status === 'Pending' ? <div className="tr-box" role="status"><p><strong>Transfer to {request.toName} is waiting for approval.</strong> It stays with you until a manager or an admin approves.</p><div><button type="button" className="button secondary" onClick={cancel}>Cancel request</button></div></div>
      : <>{request?.status === 'Declined' && <div className="tr-box"><p><strong>{request.decidedByName} did not approve the transfer to {request.toName}.</strong> {request.comment}</p></div>}
        <button type="button" className="button secondary tr-button" onClick={() => { setError(''); setOpen(true) }}><ArrowRightLeft size={15} />Transfer to someone</button></>}
    {error && !open && <p className="error" role="alert">{error}</p>}
    {open && <Dialog title="Transfer this work" context={title} close={() => setOpen(false)} busy={working} className="cc-dialog"><form className="form-grid" onSubmit={submit}>
      <label className="wide">Give it to<select name="to" required defaultValue=""><option value="">Select a person</option>{people.map(person => <option key={person._id} value={person._id}>{person.name}{person.specialty ? ', ' + person.specialty : ''}</option>)}</select></label>
      <label className="wide">Why should it move?<textarea name="note" required minLength={3} maxLength={1000} rows={3} /></label>
      <p className="wide wb-note">{direct ? 'It moves right away, because you can approve transfers.' : 'A manager or an admin gets this request. The work stays with you until one of them approves.'}</p>
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={() => setOpen(false)}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : direct ? 'Transfer' : 'Send request'}</button></div>
    </form></Dialog>}
  </div>
}

// What managers and admins have to decide.
export function TransferRequests({ type, go, changed }) {
  const [rows, setRows] = useState([])
  const [declining, setDeclining] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(() => api('/transfers').then(list => setRows(list.filter(row => row.status === 'Pending' && (!type || row.type === type)))).catch(problem => setError(problem.message)), [type])
  useEffect(() => {
    void load()
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 30_000)
    return () => clearInterval(timer)
  }, [load])
  async function decide(row, decision, comment = '') {
    setBusy(row._id); setError('')
    try {
      await api('/transfers/' + row._id + '/' + decision, 'POST', { comment })
      setNotice(decision === 'approve' ? '“' + row.title + '” is now with ' + row.toName + '.' : '“' + row.title + '” stays with ' + row.fromName + '. They can see your reply.')
      setDeclining('')
    } catch (problem) { setError(problem.message) }
    finally { setBusy(''); await load(); await changed?.() }
  }
  return <>
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {rows.length > 0 && <section className="panel cr-panel tr-list"><div className="cp-section"><h2>Transfer requests</h2><Badge status={rows.length + (rows.length === 1 ? ' request' : ' requests')} /></div>
      <ul>{rows.map(row => <li key={row._id}><div className="cp-main"><button type="button" className="row-title" onClick={() => go((row.type === 'task' ? 'tasks/' : 'projects/') + row.ref)}>{row.title}</button>
        <small>{what(row)}{row.clientName && ' · ' + row.clientName} · {formatDate(row.createdAt)}</small>
        <p><strong>{row.fromName}</strong> wants to give this to <strong>{row.toName}</strong>: {row.note}</p></div>
        {declining === row._id ? <form onSubmit={event => { event.preventDefault(); void decide(row, 'decline', new FormData(event.currentTarget).get('comment')) }}><label>Reply to {row.fromName}<textarea name="comment" required minLength={3} maxLength={1000} rows={2} autoFocus /></label>
          <div><button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() => setDeclining('')}>Back</button><button className="button project-delete-confirm" disabled={Boolean(busy)}>Do not transfer</button></div></form>
          : <div className="tr-actions"><button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() => setDeclining(row._id)}>Decline</button><button type="button" className="button primary" disabled={Boolean(busy)} onClick={() => decide(row, 'approve')}><Check size={16} />Approve</button></div>}</li>)}</ul></section>}
  </>
}
