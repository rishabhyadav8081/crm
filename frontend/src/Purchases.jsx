import { management } from '../../shared/workspace.js'
import { useSelectDelete } from './SelectDelete.jsx'
import React, { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, CalendarDays, Check, CircleCheck, ClipboardList, Clock3, Pencil, Plus, RefreshCw, Search, X } from 'lucide-react'
import { amount, Badge, Dialog, Empty, formatDate, Person, today, RowNumber } from './ui.jsx'

const receipt = new Intl.DateTimeFormat('en-IN', {
  timeStyle: 'short', timeZone: 'Asia/Kolkata'
})
function formatReceipt(record) {
  if (record.expectedReceiptAt) return formatDate(record.expectedReceiptAt) + ', ' + receipt.format(new Date(record.expectedReceiptAt)) + ' IST'
  if (record.expectedReceiptDate) return formatDate(record.expectedReceiptDate)
  return '—'
}
const receiptInput = value => value ? new Date(Date.parse(value) + 330 * 60_000).toISOString().slice(0, 16) : ''
const requester = record => record.history?.[0]?.actor || 'Team member'
const filters = [
  ['All requests', '', ClipboardList],
  ['Pending', 'Pending', Clock3],
  ['Approved', 'Approved', CircleCheck],
  ['Rejected', 'Declined', X]
]
const displayStatus = status => status === 'Declined' ? 'Rejected' : status

export function Purchases({ items, team, user, add, open, reload }) {
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const visible = items.filter(record => (!status || record.status === status) &&
    [record.title, team.find(person => person._id === record.owner)?.name || requester(record)]
      .some(value => value?.toLowerCase().includes(search)))
  const selection = useSelectDelete({ enabled: user.role === 'admin', items: visible,
    path: item => '/records/purchases/' + item._id, refresh: reload })
  return <div className="purchase-page">
    <header className="purchase-masthead">
      <div><h1>Purchase requests</h1><p>{!management(user) ? 'Submit equipment and supply requests, then track decisions and delivery.' : 'Review team requests, estimated costs, and expected deliveries.'}</p></div>
      {!management(user) && <button className="button purchase-new" onClick={add}><Plus size={17} />New request</button>}
    </header>
    <div className="purchase-filters" aria-label="Filter requests by status">
      {filters.map(([label, value, Icon]) => <button type="button" key={label} aria-pressed={status === value}
        onClick={() => setStatus(value)} className="purchase-filter">
        <span className="purchase-filter-icon"><Icon size={18} aria-hidden="true" /></span>
        <span className="purchase-filter-copy"><span>{label}</span><strong>{value ? items.filter(item => item.status === value).length : items.length}</strong></span>
      </button>)}
    </div>
    <section className="purchase-register" aria-label="Purchase request list">
      <div className="purchase-toolbar">
        <label className="search"><Search size={17} aria-hidden="true" /><input type="search" aria-label="Search requests by title or requester" placeholder="Search by title or requester" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <button type="button" className="button secondary" onClick={reload}><RefreshCw size={15} />Refresh</button>
        {selection.controls}
      </div>{selection.feedback}
      {visible.length ? <>
        <div className={"purchase-row purchase-columns" + (selection.active ? " purchase-columns-selecting" : "")} aria-hidden="true"><span>Request</span><span>Estimated cost</span><span>Needed by</span><span>Expected receipt</span><span>Status</span><span /></div>
        <ul className="purchase-list">{visible.map((record, index) => <li key={record._id} className={selection.active ? "selectable-list-row" : undefined}>
          {selection.checkbox(record)}
          <button type="button" className="purchase-row purchase-entry" aria-label={'Open ' + record.title} onClick={() => open(record)}>
            <span className="purchase-identity"><strong><RowNumber index={index} />{record.title}</strong><Person team={team} id={record.owner} fallback={requester(record)} /></span>
            <span className="purchase-cell"><small>Estimated cost</small><strong>{amount(record.amount)}</strong></span>
            <span className="purchase-cell"><small>Needed by</small><span className={record.status === 'Pending' && record.date < today() ? 'overdue' : undefined}>{formatDate(record.date)}</span></span>
            <span className="purchase-cell purchase-mobile-receipt"><small>Expected receipt</small>{formatReceipt(record)}</span>
            <span className="purchase-row-status"><Badge status={displayStatus(record.status)} /></span>
            <span className="purchase-arrow"><ArrowUpRight size={17} aria-hidden="true" /></span>
          </button>
        </li>)}</ul>
      </> : <Empty title={items.length ? 'No matching requests' : 'No purchase requests yet'}
        text={items.length ? 'Try a different search or status.' : !management(user) ? 'Your submitted requests will appear here.' : 'Staff requests will appear here for review.'} />}
    </section>
  </div>
}

export function PurchaseDetail({ record, team, user, close, edit, change }) {
  const [decision, setDecision] = useState('')
  const decisionId = useId()
  const decisionForm = useRef(null)
  useEffect(() => {
    if (decision) decisionForm.current?.querySelector('input, textarea')?.focus()
  }, [Boolean(decision)])
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const savedReceipt = receiptInput(record.expectedReceiptAt)
  const pending = record.status === 'Pending'
  const canDecide = user.role === 'admin' && ['Pending', 'Approved', 'Declined'].includes(record.status)
  const canEdit = pending && !management(user) && record.owner === user._id
  function select(value) { setDecision(value); setError('') }
  function openDecision(event, value) {
    event.preventDefault()
    select(value)
  }
  async function submit(event) {
    event.preventDefault()
    const { receiptDate, receiptTime, decisionNote } = Object.fromEntries(new FormData(event.currentTarget))
    if (receiptTime && !receiptDate) {
      setError('Choose a receipt date to include a time.')
      return
    }
    const expectedReceipt = receiptTime ? receiptDate + 'T' + receiptTime : receiptDate
    setWorking(true)
    setError('')
    try { await change({ status: decision, version: record.updatedAt, decisionNote, expectedReceipt }) }
    catch (problem) {
      setError(problem.status === 409 && problem.message === 'This request has already been decided.'
        ? 'The backend is running an older version. Restart it with npm run dev:backend, then reopen the request.'
        : problem.message)
    }
    finally { setWorking(false) }
  }
  return <Dialog title={record.title} className="purchase-dialog" close={close} busy={working}>
    <div className="purchase-detail">
      <div className="purchase-detail-meta">
        <Person team={team} id={record.owner} fallback={requester(record)} />
        <Badge status={displayStatus(record.status)} />
      </div>
      <dl className="purchase-facts">
        <div><dt>Estimated cost</dt><dd className="purchase-cost">{amount(record.amount)}</dd></div>
        <div><dt><CalendarDays size={15} aria-hidden="true" />Needed by</dt><dd>{formatDate(record.date)}</dd></div>
        {record.status === 'Approved' && <div className="purchase-receipt"><dt><Clock3 size={15} aria-hidden="true" />Expected receipt</dt>
          <dd>{formatReceipt(record)}</dd></div>}
      </dl>
      {record.notes && <section className="purchase-detail-copy"><h3>Request details</h3><p>{record.notes}</p></section>}
      {record.decisionNote && <section className="purchase-detail-copy purchase-admin-note"><h3>Admin note</h3><p>{record.decisionNote}</p></section>}
      {!!record.history?.length && <section className="purchase-detail-copy">
        <h3>Activity</h3>
        <ol className="purchase-timeline">{[...record.history].reverse().map((entry, index) => <li key={entry._id || index}>
          <span className="purchase-timeline-dot" aria-hidden="true" />
          <div><strong>{entry.status === 'Pending' ? 'Request submitted' : entry.action || displayStatus(entry.status)}</strong>
            <span className="purchase-timeline-meta"><Person team={team} id={entry.actorId} fallback={entry.actor} /><span>{formatDate(entry.at)}</span></span></div>
        </li>)}</ol>
      </section>}
      {canDecide && decision && <form id={decisionId} ref={decisionForm} className="form-grid purchase-decision" onSubmit={submit}>
        <h3 className="wide">{pending ? (decision === 'Approved' ? 'Approve purchase' : 'Reject purchase') : 'Update decision'}</h3>
        {!pending && <label className="wide">Decision
          <select value={decision} disabled={working} onChange={event => select(event.target.value)}>
            <option value="Approved">Approved</option>
            <option value="Declined">Rejected</option>
          </select>
        </label>}
        {decision === 'Approved' && <>
          <label>Receipt date <small>Optional</small>
            <input name="receiptDate" type="date" defaultValue={record.expectedReceiptDate || savedReceipt.slice(0, 10)} disabled={working} />
          </label>
          <label>Receipt time <small>Optional · IST</small>
            <input name="receiptTime" type="time" defaultValue={savedReceipt.slice(11)} disabled={working} />
          </label>
        </>}
        <label className="wide">Note to requester <small>Optional</small>
          <textarea name="decisionNote" key={decision} defaultValue={decision === record.status ? record.decisionNote : ''} rows={2} maxLength={1000} disabled={working} />
        </label>
      </form>}
    </div>
    {error && <p className="error purchase-save-error" role="alert">{error}</p>}
    <div className="dialog-actions purchase-footer">
      {canDecide ? decision ? <>
        <button type="button" className="button secondary" disabled={working} onClick={() => select('')}>Back</button>
        <button key="save-decision" type="submit" form={decisionId} className={'button ' + (decision === 'Declined' ? 'purchase-reject' : 'primary')} disabled={working}>
          {working ? 'Saving…' : !pending ? 'Save decision' : decision === 'Approved' ? 'Confirm approval' : 'Confirm rejection'}</button>
      </> : pending ? <>
        <button type="button" className="button purchase-reject-outline" onClick={event => openDecision(event, 'Declined')}>Reject</button>
        <button key="start-approval" type="button" className="button primary" onClick={event => openDecision(event, 'Approved')}><Check size={16} />Approve request</button>
      </> : <>
        <button type="button" className="button secondary" onClick={close}>Close</button>
        <button key="open-decision" type="button" className="button primary" onClick={event => openDecision(event, record.status)}><Pencil size={15} />Update decision</button>
      </> : <>
        <button type="button" className="button secondary" onClick={close}>Close</button>
        {canEdit && <button type="button" className="button primary" onClick={edit}>Edit request</button>}
      </>}
    </div>
  </Dialog>
}
