import React, { useCallback, useEffect, useState } from 'react'
import { Camera, Check, ChevronLeft, ChevronRight, FileText, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react'
import { missingApproval } from '../../shared/work.js'
import { management } from '../../shared/workspace.js'
import { ApprovalSetting } from './DropPage.jsx'
import { calendarWeeks } from './ContentCalendarGrid.jsx'
import { amount, api, Badge, Dialog, Empty, formatDate, MoneyInput, MonthPicker, paise, Person, today } from './ui.jsx'
import { clockLabel } from './WorkCard.jsx'
import './content-calendar.css'
import './content-calendar-grid.css'
import './people.css'
import './work.css'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const shiftMonth = (month, by) => { const date = new Date(month + '-01T00:00:00Z'); date.setUTCMonth(date.getUTCMonth() + by); return date.toISOString().slice(0, 7) }
export const hours = shoot => clockLabel(shoot.time) + (shoot.endTime ? ' to ' + clockLabel(shoot.endTime) : '')

// A month with one box a day. Both the managers' page and the camera page use it.
export function ShootMonth({ month, shoots, day, open, detail, onAdd, dragging, startDrag, endDrag, dropOn }) {
  const [over, setOver] = useState('')
  return <table className={'cc-grid' + (dragging ? ' cc-grid-dropping' : '')}><thead><tr>{weekdays.map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
    <tbody>{calendarWeeks(month).map((week, row) => <tr key={row}>{week.map((date, column) => {
      if (!date) return <td className="cc-blank" key={column} />
      const list = shoots.filter(shoot => shoot.date === date)
      const label = new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
      return <td key={column} className={'cc-day' + (list.length ? '' : ' cc-free') + (date === day ? ' cc-today' : '') + (dragging && over === date ? ' cc-over' : '')}
        onDragOver={event => { if (dragging) { event.preventDefault(); if (over !== date) setOver(date) } }} onDrop={event => { if (dragging) { event.preventDefault(); setOver(''); dropOn(date) } }}>
        <div className="cc-day-head"><span className="cc-day-number" aria-hidden="true">{Number(date.slice(-2))}</span><span className="cc-day-name">{label}{date === day && ' (today)'}</span>
          {onAdd && <button type="button" className="cc-add" aria-label={'Plan a shoot on ' + label} onClick={() => onAdd(date)}><Plus size={15} /></button>}</div>
        <div className="cc-items">{list.map(shoot => <button type="button" key={shoot._id} className={'cc-item sh-card sh-' + shoot.status.toLowerCase()} onClick={() => open(shoot)} draggable={Boolean(startDrag && shoot.status !== 'Done')} onDragStart={event => startDrag?.(event, shoot)} onDragEnd={endDrag}>
          <span className="cc-title">{shoot.title}</span><span className="cc-clients">{hours(shoot)}</span>{detail && <span className="cc-clients">{detail(shoot)}</span>}<span className="cc-state">{shoot.status}</span></button>)}</div>
      </td>
    })}</tr>)}</tbody></table>
}

function ShootForm({ shoot, date, data, close, save }) {
  const [clients, setClients] = useState(shoot?.clients || [])
  const [crew, setCrew] = useState(shoot?.crew || [])
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const names = Object.fromEntries(data.clients.map(client => [client._id, client.title]))
  async function submit(event) {
    event.preventDefault()
    if (!clients.length) return setError('Select at least one client.')
    const form = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true); setError('')
    try { await save({ title: form.title, date: form.date, time: form.time, endTime: form.endTime, location: form.location, notes: form.notes, clients, crew: crew.map(({ user, people }) => ({ user, people: Number(people) || 1 })) }) }
    catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={shoot ? 'Edit shoot' : 'Plan a shoot'} close={close} busy={working} className="cc-dialog"><form className="form-grid" onSubmit={submit}>
    <label className="wide">Shoot name<input name="title" required maxLength={160} defaultValue={shoot?.title} placeholder="e.g. Site walkthrough" /></label>
    <div className="wide sh-clients"><label>Clients<select value="" onChange={event => { setClients([...clients, event.target.value]); setError('') }}><option value="">{clients.length ? 'Add another client' : 'Select client'}</option>{data.clients.filter(client => !clients.includes(client._id)).map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>
      {!!clients.length && <ul>{clients.map(id => <li key={id}>{names[id] || 'Client'}<button type="button" aria-label={'Remove ' + names[id]} onClick={() => setClients(clients.filter(value => value !== id))}><X size={14} /></button></li>)}</ul>}</div>
    <label>Date<input name="date" type="date" required defaultValue={shoot?.date || date || today()} /></label>
    <div className="sh-times"><label>Start<input name="time" type="time" required defaultValue={shoot?.time || '10:00'} /></label><label>End<input name="endTime" type="time" defaultValue={shoot?.endTime} /></label></div>
    <label className="wide">Location<small>Optional</small><input name="location" maxLength={300} defaultValue={shoot?.location} /></label>
    <fieldset className="wide people-choices"><legend>Camera team</legend>{data.camera.map(person => { const entry = crew.find(value => value.user === person._id); return <div className="sh-crew" key={person._id}><label><input type="checkbox" checked={Boolean(entry)} onChange={() => setCrew(entry ? crew.filter(value => value !== entry) : [...crew, { user: person._id, people: 1 }])} />{person.name}</label>
      {entry && person.perShoot && <label className="sh-count">Camera people<input type="number" min={1} max={50} required value={entry.people} onChange={event => setCrew(crew.map(value => value === entry ? { ...entry, people: event.target.value } : value))} /></label>}</div> })}
      {!data.camera.length && <p className="wb-note">No one has the Camera type of work yet. Set it on the role in Users & roles.</p>}</fieldset>
    <label className="wide">Notes for managers<small>The camera team does not see these</small><textarea name="notes" rows={2} maxLength={2000} defaultValue={shoot?.notes} /></label>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : shoot ? 'Save changes' : 'Plan shoot'}</button></div>
  </form></Dialog>
}

function ShootDetail({ shoot, data, user, close, edit, act }) {
  const [mode, setMode] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const clients = shoot.clients.map(id => data.clients.find(client => client._id === id)?.title || 'Deleted client').join(', ')
  const paid = shoot.pay || shoot.crew.filter(entry => data.camera.some(person => person._id === entry.user && person.perShoot))
  const done = shoot.status === 'Done', past = shoot.date <= data.today
  async function run(path, body, method = 'PUT') {
    setWorking(true); setError('')
    try { await act(shoot, path, body, method) } catch (problem) { setError(problem.message); setWorking(false) }
  }
  const submitDone = event => { event.preventDefault(); const form = new FormData(event.currentTarget); void run('/done', { pay: paid.map(entry => ({ user: entry.user, people: Number(form.get('people-' + entry.user)), amount: paise(form.get('amount-' + entry.user)) })) }) }
  const submitMove = event => { event.preventDefault(); void run('/reschedule', Object.fromEntries(new FormData(event.currentTarget))) }
  const payForm = <form className="sh-form" onSubmit={submitDone}><h3>{done ? 'Correct the payment' : 'Mark as done'}</h3>
    {paid.length ? <>{!done && <p className="wb-note">Enter what each person earned today.</p>}{paid.map(entry => <div className="sh-pay" key={entry.user}><strong>{data.names[entry.user] || 'Camera person'}</strong><label>Camera people<input name={'people-' + entry.user} type="number" min={1} max={50} required defaultValue={entry.people || 1} /></label><label>Payment (₹)<MoneyInput name={'amount-' + entry.user} value={entry.amount} allowZero /></label></div>)}</>
      : <p className="wb-note">Nobody on this shoot is paid per shoot, so there is no payment to add.</p>}
    <div className="dialog-actions"><button type="button" className="button secondary" disabled={working} onClick={() => setMode('')}>Cancel</button><button className="button primary" disabled={working}><Check size={16} />{done ? 'Save payment' : 'Mark done'}</button></div></form>
  return <Dialog title={shoot.title} context={clients} status={shoot.status} close={close} busy={working}><div className="detail-body sh-detail">
    <dl className="sh-facts"><div><dt>When</dt><dd>{formatDate(shoot.date)}, {hours(shoot)}</dd></div><div><dt>Where</dt><dd>{shoot.location || 'Not set'}</dd></div>
      <div><dt>Camera team</dt><dd>{shoot.crew.length ? shoot.crew.map(entry => (data.names[entry.user] || 'Former team member') + (entry.people > 1 ? ' (' + entry.people + ' people)' : '')).join(', ') : 'Nobody yet'}</dd></div>
      {done && !!shoot.pay?.length && <div><dt>Payment</dt><dd>{shoot.pay.map(entry => (data.names[entry.user] || 'Camera person') + ': ' + amount(entry.amount)).join(', ')}</dd></div>}{shoot.notes && <div><dt>Notes</dt><dd>{shoot.notes}</dd></div>}</dl>
    {mode === 'done' ? payForm : mode === 'move' ? <form className="sh-form" onSubmit={submitMove}><h3>Reschedule</h3><div className="sh-pay"><label>New date<input name="date" type="date" required defaultValue={shoot.date} /></label><label>Start<input name="time" type="time" required defaultValue={shoot.time} /></label></div>
      <label>Reason<input name="reason" maxLength={300} /></label><div className="dialog-actions"><button type="button" className="button secondary" disabled={working} onClick={() => setMode('')}>Cancel</button><button className="button primary" disabled={working}>Reschedule</button></div></form>
      : <div className="dialog-actions sh-actions">{!done && <><button type="button" className="button secondary" disabled={working} onClick={edit}><Pencil size={15} />Edit</button><button type="button" className="button secondary" disabled={working} onClick={() => setMode('move')}>Reschedule</button></>}
        {shoot.status === 'Planned' && <button type="button" className="button secondary" disabled={working} onClick={() => run('/cancel', {})}>Cancel shoot</button>}
        {!done && management(user) && <button type="button" className="icon-button" disabled={working} aria-label="Delete shoot" title="Delete shoot" onClick={() => run('', {}, 'DELETE')}><Trash2 size={16} /></button>}
        {done && !!shoot.pay?.length && management(user) && <button type="button" className="button secondary" onClick={() => setMode('done')}>Correct payment</button>}
        {shoot.status === 'Planned' && past && <button type="button" className="button primary" onClick={() => setMode('done')}><Check size={16} />Mark done</button>}</div>}
    {shoot.status === 'Planned' && !past && !mode && <p className="wb-note">You can mark this done on the shoot day.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <details><summary>History</summary><ul className="sh-history">{[...shoot.history].reverse().map((entry, index) => <li key={index}><strong>{entry.action}</strong> {entry.name}, {formatDate(entry.at)}{entry.note && <span>{entry.note}</span>}</li>)}</ul></details>
  </div></Dialog>
}

function Payments({ user, refreshCounts }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [declining, setDeclining] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api('/camera-team').then(value => { setData(value); setError(''); void refreshCounts() }).catch(problem => setError(problem.message)), [refreshCounts])
  useEffect(() => { void load() }, [load])
  async function run(action) {
    setBusy(true)
    try { await action(); setDeclining(''); await load() } catch (problem) { await load(); setError(problem.message) }
    finally { setBusy(false) }
  }
  if (!data) return error ? <p className="error" role="alert">{error}</p> : <p role="status">Loading…</p>
  const waiting = data.payouts.filter(payout => payout.status === 'Waiting for approval'), rest = data.payouts.filter(payout => payout.status !== 'Waiting for approval')
  const decide = (payout, body) => run(() => api('/payouts/' + payout._id + '/decision', 'POST', { version: payout.version, ...body }))
  const pdf = payout => <a className="text-button" href={'/api/payouts/' + payout._id + '/po.pdf'}><FileText size={15} />{payout.number}</a>
  return <>
    {error && <p className="error" role="alert">{error}</p>}
    {user.role === 'admin' && <div className="wb-filters"><ApprovalSetting field="payouts" label="Every payment needs" /></div>}
    <section className="panel"><div className="panel-head"><h2>Payment requests</h2><Badge status={waiting.length + ' waiting'} /></div>
      {waiting.length ? <ul className="po-list">{waiting.map(payout => { const missing = missingApproval(payout.approvals, data.settings.payouts), canApprove = !payout.approvals.some(entry => entry.role === user.role); return <li key={payout._id}>
        <div><strong>{payout.name}</strong><span>{formatDate(payout.date)} · {payout.approvals.map(entry => 'Approved by ' + entry.name).concat(missing.map(role => role[0].toUpperCase() + role.slice(1) + ' still has to approve')).join(' · ')}</span></div><strong className="po-amount">{amount(payout.amount)}</strong>{pdf(payout)}
        {declining === payout._id ? <form className="rv-form" onSubmit={event => { event.preventDefault(); decide(payout, { decision: 'decline', comment: new FormData(event.currentTarget).get('comment') }) }}><label>Why is it declined?<textarea name="comment" required minLength={3} maxLength={1000} rows={2} autoFocus /></label><div><button type="button" className="button secondary" onClick={() => setDeclining('')}>Cancel</button><button className="button project-delete-confirm" disabled={busy}>Decline</button></div></form>
          : <div className="po-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setDeclining(payout._id)}>Decline</button>{canApprove && <button type="button" className="button primary" disabled={busy} onClick={() => decide(payout, { decision: 'approve' })}><Check size={16} />Approve</button>}</div>}</li> })}</ul> : <Empty title="No requests are waiting" />}</section>
    <section className="panel"><div className="panel-head"><div><h2>Camera team</h2><p>Turn on Paid per shoot for camera people who are vendors.</p></div></div>
      {data.team.length ? <ul className="po-list po-team">{data.team.map(person => <li key={person._id}><div><strong><Person team={[person]} id={person._id} /></strong></div>
        {person.money ? <dl><div><dt>Earned</dt><dd>{amount(person.money.earned)}</dd></div><div><dt>Paid</dt><dd>{amount(person.money.received)}</dd></div><div><dt>Still to pay</dt><dd>{amount(person.money.balance)}</dd></div></dl> : <span className="wb-note">On salary</span>}
        <label className="po-switch"><input type="checkbox" checked={person.perShoot} disabled={busy} onChange={event => { const perShoot = event.target.checked; void run(() => api('/camera-team/' + person._id, 'PUT', { perShoot })) }} />Paid per shoot</label></li>)}</ul>
        : <Empty title="No camera people yet" text="Give someone a role with the Camera type of work in Users & roles." />}</section>
    {!!rest.length && <section className="panel"><div className="panel-head"><h2>Earlier requests</h2></div><ul className="po-list">{rest.map(payout => <li key={payout._id}><div><strong>{payout.name}</strong><span>{formatDate(payout.date)}{payout.comment && ' · ' + payout.comment}</span></div><strong className="po-amount">{amount(payout.amount)}</strong>{pdf(payout)}<Badge status={payout.status} /></li>)}</ul></section>}
  </>
}

export function Shoots({ user, tab, go, refreshCounts, payouts }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [data, setData] = useState(null)
  const [person, setPerson] = useState('')
  const [client, setClient] = useState('')
  const [dialog, setDialog] = useState(null)
  const [dragging, setDragging] = useState(null)
  const [error, setError] = useState('')
  const payments = tab === 'payments' && management(user)
  const load = useCallback(() => api('/shoots?month=' + month).then(value => { setData({ ...value, month }); setError('') }).catch(problem => setError(problem.message)), [month])
  useEffect(() => { void load() }, [load])
  const shows = shoot => (!person || shoot.crew.some(entry => entry.user === person)) && (!client || shoot.clients.includes(client))
  const shoots = data?.month === month ? data.shoots.filter(shows) : []
  const selected = dialog?.id && [...data?.shoots || [], ...data?.open || []].find(shoot => shoot._id === dialog.id)
  const open = shoot => setDialog({ id: shoot._id })
  async function act(shoot, path, body, method) { await api('/shoots/' + shoot._id + path, method, { ...body, version: shoot.version }); setDialog(null); await load() }
  async function dropOn(date) {
    const shoot = dragging
    setDragging(null)
    if (!shoot || shoot.date === date) return
    try { await act(shoot, '/reschedule', { date }, 'PUT') } catch (problem) { await load(); setError(problem.message) }
  }
  return <>
    <div className="page-head"><div><h1>Shoots</h1><p>Plan shoots, assign the camera team and close each one with its payment.</p></div>
      {!payments && <button type="button" className="button primary" disabled={!data} onClick={() => setDialog({ mode: 'form', date: today() })}><Plus size={17} />Plan a shoot</button>}</div>
    {management(user) && <div className="people-tabs" role="group" aria-label="Section"><button type="button" aria-pressed={!payments} onClick={() => go('shoots')}>Calendar</button><button type="button" aria-pressed={payments} onClick={() => go('shoots/payments')}>Camera payments {payouts > 0 && <span>{payouts}</span>}</button></div>}
    {payments ? <Payments user={user} refreshCounts={refreshCounts} /> : <>
      {error && <p className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Refresh</button></p>}
      {!!data?.open.length && <section className="panel sh-open"><div className="panel-head"><div><h2>Past shoots to close</h2><p>Mark these done, or reschedule them.</p></div></div><ul>{data.open.map(shoot => <li key={shoot._id}><span><strong>{shoot.title}</strong><small>{formatDate(shoot.date)}, {hours(shoot)}</small></span><button type="button" className="button secondary" onClick={() => open(shoot)}>Open</button></li>)}</ul></section>}
      <section className="panel cc-panel"><div className="toolbar cc-toolbar"><div className="cc-month"><button type="button" className="icon-button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={19} /></button><MonthPicker label="Shoot month" value={month} onChange={setMonth} /><button type="button" className="icon-button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={19} /></button></div>
        <label className="cc-filter">Camera person<select value={person} onChange={event => setPerson(event.target.value)}><option value="">Everyone</option>{(data?.camera || []).map(entry => <option key={entry._id} value={entry._id}>{entry.name}</option>)}</select></label>
        <label className="cc-filter">Client<select value={client} onChange={event => setClient(event.target.value)}><option value="">All clients</option>{(data?.clients || []).map(entry => <option key={entry._id} value={entry._id}>{entry.title}</option>)}</select></label></div>
        {data ? <ShootMonth month={month} shoots={shoots} day={data.today} open={open} onAdd={date => setDialog({ mode: 'form', date })} dragging={dragging} startDrag={(event, shoot) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', shoot.title); setDragging(shoot) }} endDrag={() => setDragging(null)} dropOn={dropOn}
          detail={shoot => shoot.crew.map(entry => data.names[entry.user]).filter(Boolean).join(', ') || 'No camera person'} /> : !error && <div className="empty" role="status">Loading shoots…</div>}</section></>}
    {dialog?.mode === 'form' && data && <ShootForm shoot={selected} date={dialog.date} data={data} close={() => setDialog(dialog.id ? { id: dialog.id } : null)} save={async details => {
      await api('/shoots' + (selected ? '/' + selected._id : ''), selected ? 'PATCH' : 'POST', { ...details, ...(selected ? { version: selected.version } : {}) }); setDialog(null); if (details.date.slice(0, 7) !== month) setMonth(details.date.slice(0, 7)); else await load() }} />}
    {selected && !dialog.mode && <ShootDetail key={selected._id + selected.version} shoot={selected} data={data} user={user} close={() => setDialog(null)} edit={() => setDialog({ id: selected._id, mode: 'form' })} act={act} />}
  </>
}
