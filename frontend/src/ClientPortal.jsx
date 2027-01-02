import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, BellRing, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Download, ExternalLink, FileText, House, Images, Layers, Play, Plus, Printer, ReceiptText } from 'lucide-react'
import { postingSummary, previewType } from '../../shared/content-calendar.js'
import { projectTotals } from '../../shared/client-billing.js'
import { openStages } from '../../shared/client-portal.js'
import { billBalance, billPaid, billStatus } from '../../shared/workspace.js'
import { ProjectFigures } from './BillingProjects.jsx'
import { ContentCalendarGrid } from './ContentCalendarGrid.jsx'
import { MediaCollage, MediaGallery, MediaThumb } from './ContentMedia.jsx'
import { calendarPath } from './content-upload.js'
import { Profile } from './Profile.jsx'
import { amount, api, Avatar, Badge, Brand, dateKey, Dialog, Empty, formatDate, formatMonth, MonthPicker, today } from './ui.jsx'
import './content-calendar.css'
import './client-portal.css'
import './client-page.css'

const pages = [['home', 'Home', House], ['calendar', 'Calendar', CalendarDays], ['media', 'Media', Images], ['tasks', 'Tasks', ClipboardList], ['bills', 'Bills', ReceiptText], ['contract', 'Contract', FileText]]
const currentPage = () => { const value = location.hash.slice(1).split('/')[0]; return pages.some(([key]) => key === value) ? value : 'home' }
const monthOf = value => value ? dateKey(new Date(value)).slice(0, 7) : ''
const shift = (month, by) => {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}
const postLabel = item => ({ posted: 'Posted', partial: 'Partly posted' })[postingSummary(item.destinations).status] || 'Scheduled'
const count = (number, word) => number + ' ' + word + (number === 1 ? '' : 's')
const byDue = (a, b) => a.date.localeCompare(b.date)

function MonthControl({ month, setMonth }) {
  return <div className="cc-month"><button type="button" className="icon-button" aria-label="Previous month" onClick={() => setMonth(shift(month, -1))}><ChevronLeft size={19} /></button>
    <MonthPicker label="Month" value={month} onChange={setMonth} />
    <button type="button" className="icon-button" aria-label="Next month" onClick={() => setMonth(shift(month, 1))}><ChevronRight size={19} /></button></div>
}

function Steps({ request }) {
  if (['Declined', 'Closed'].includes(request.stage)) return null
  const steps = ['Requested', 'Approved', 'In progress', 'Complete']
  const reached = { 'Waiting for approval': 0, Approved: 1, 'In progress': 2, 'On hold': 2, Complete: 3 }[request.stage]
  return <ol className="cp-steps" aria-label={'Progress: ' + request.stage}>{steps.map((step, index) =>
    <li key={step} className={index <= reached ? 'done' : ''} aria-current={index === reached ? 'step' : undefined}>{step}</li>)}</ol>
}

function RequestForm({ close, saved }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    setWorking(true)
    setError('')
    try { await api('/client-portal/requests', 'POST', Object.fromEntries(new FormData(event.currentTarget))); await saved() }
    catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title="New task" close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={submit}>
    <label className="wide">What do you need?<input name="title" required minLength={3} maxLength={160} placeholder="e.g. Poster for the weekend offer" /></label>
    <label className="wide">Details<textarea name="description" rows={5} maxLength={4000} placeholder="Size, text, reference links and anything the team should know" /></label>
    <label className="wide">Needed by<small>Optional</small><input name="neededBy" type="date" min={today()} /></label>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
      <button className="button primary" disabled={working}>{working ? 'Sending…' : 'Send for approval'}</button></div>
  </form></Dialog>
}

function RequestDetail({ request, close, reload }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function withdraw() {
    setWorking(true)
    try { await api('/client-portal/requests/' + request._id, 'DELETE'); await reload(); close() }
    catch (problem) { setError(problem.message); setWorking(false); void reload() }
  }
  return <Dialog title={request.title} status={request.stage} close={close} busy={working} className="cp-form"><div className="detail-body cp-detail">
    <Steps request={request} />
    {request.stage === 'Declined' && <div className="cp-reply"><strong>Reply from Brands in House</strong><p>{request.reason}</p></div>}
    {request.stage === 'On hold' && <p>The team has paused this task. Contact your manager for an update.</p>}
    {request.description && <p className="cc-caption">{request.description}</p>}
    <dl className="cp-facts"><div><dt>Requested</dt><dd>{formatDate(request.createdAt)} by {request.requestedBy}</dd></div>
      {request.neededBy && <div><dt>Needed by</dt><dd>{formatDate(request.neededBy)}</dd></div>}
      {request.plannedFor && <div><dt>Planned for</dt><dd>{formatDate(request.plannedFor)}</dd></div>}
      {request.completedAt && <div><dt>Completed</dt><dd>{formatDate(request.completedAt)}</dd></div>}</dl>
    {error && <p className="error" role="alert">{error}</p>}
    {request.stage === 'Waiting for approval' && <div className="dialog-actions"><button type="button" className="button secondary" disabled={working} onClick={withdraw}>Withdraw request</button></div>}
  </div></Dialog>
}

function RequestList({ requests, onSelect }) {
  return <ul className="cp-list">{requests.map(request => <li key={request._id}><button type="button" onClick={() => onSelect(request)}>
    <span className="cp-main"><strong>{request.title}</strong><small>{request.stage === 'Complete' ? 'Completed ' + formatDate(request.completedAt)
      : request.plannedFor ? 'Planned for ' + formatDate(request.plannedFor) : request.neededBy ? 'Needed by ' + formatDate(request.neededBy) : 'Requested ' + formatDate(request.createdAt)}</small></span>
    <Badge status={request.stage} /><ChevronRight size={17} aria-hidden="true" /></button></li>)}</ul>
}

function ContentDialog({ item, close }) {
  return <Dialog title={item.title} context={formatDate(item.date)} close={close} className="cc-dialog cc-detail-dialog"><div className="detail-body cc-detail">
    <MediaGallery item={item} />
    {item.description && <section><h3>Description</h3><p className="cc-caption">{item.description}</p></section>}
    <section><h3>Platforms</h3><ul className="cc-posting">{item.destinations.map(value => <li key={value.platform}><span><strong>{value.platform}</strong>
      {value.postedAt && <small>Posted {formatDate(value.postedAt)}</small>}</span><Badge status={value.status === 'posted' ? 'Posted' : 'Scheduled'} /></li>)}</ul></section>
  </div></Dialog>
}

function Reminder({ invoice, children }) {
  const overdue = invoice.date < today()
  return <div className={'cp-reminder' + (overdue ? ' cp-overdue' : '')}><BellRing size={20} aria-hidden="true" />
    <div><strong>{invoice.reminder.message}</strong><small>Bill {invoice.number} · {amount(billBalance(invoice))} {overdue ? 'was due' : 'due'} {formatDate(invoice.date)}</small></div>{children}</div>
}

function Home({ data, calendar, month, setMonth, go, onContent, onRequest, newTask }) {
  const due = data.invoices.filter(invoice => billBalance(invoice) > 0).sort(byDue)
  const reminded = due.find(invoice => invoice.reminder)
  const balance = due.reduce((total, invoice) => total + billBalance(invoice), 0)
  const items = calendar || []
  const posted = items.filter(item => postLabel(item) === 'Posted').length
  const requested = data.requests.filter(request => monthOf(request.createdAt) === month)
  const completed = data.requests.filter(request => monthOf(request.completedAt) === month).length
  const open = data.requests.filter(request => openStages.includes(request.stage))
  const now = today()
  const next = items.filter(item => item.date >= now && postLabel(item) !== 'Posted').slice(0, 4)
  const shown = next.length ? next : [...items].reverse().slice(0, 4)
  return <>
    <div className="cp-head"><div><h1>{data.title}</h1><p>Your content, tasks and bills in one place.</p></div><MonthControl month={month} setMonth={setMonth} /></div>
    {reminded && <Reminder invoice={reminded}><button type="button" className="button primary" onClick={() => go('bills')}>View bill</button></Reminder>}
    <div className="cp-summary">
      <button type="button" onClick={() => go('calendar')}><span>Posts in {formatMonth(month)}</span>
        <strong>{calendar ? <>{posted}<em> of {items.length} posted</em></> : '…'}</strong>
        <progress max={Math.max(items.length, 1)} value={posted} aria-label="Posts published this month" />
        <small>{count(items.filter(item => item.kind === 'video').length, 'video')}, {count(items.filter(item => item.kind === 'graphic').length, 'graphic')}</small></button>
      <button type="button" onClick={() => go('tasks')}><span>Tasks in {formatMonth(month)}</span>
        <strong>{completed}<em> completed</em></strong><small>{requested.length} requested this month. {open.length} open now.</small></button>
      <button type="button" onClick={() => go('bills')}><span>Amount due</span><strong>{amount(balance)}</strong>
        <small className={due[0]?.date < now ? 'overdue' : ''}>{due.length ? (due[0].date < now ? 'Overdue since ' : 'Next due ') + formatDate(due[0].date) : 'All bills are paid'}</small></button>
    </div>
    <div className="cp-columns">
      <section className="panel"><div className="cp-section"><h2>{next.length ? 'Coming up' : 'Posts this month'}</h2><button type="button" className="text-button" onClick={() => go('calendar')}>Open calendar<ArrowRight size={15} /></button></div>
        {!calendar ? <div className="empty" role="status">Loading…</div> : shown.length ? <ul className="cp-posts">{shown.map(item => <li key={item.id}><button type="button" onClick={() => onContent(item)}>
          <MediaCollage item={item} /><span className="cp-main"><strong>{item.title}</strong><small>{formatDate(item.date)} · {item.destinations.map(value => value.platform).join(', ')}</small></span><Badge status={postLabel(item)} /></button></li>)}</ul>
          : <Empty title={'Nothing scheduled for ' + formatMonth(month)} />}</section>
      <section className="panel"><div className="cp-section"><h2>Open tasks</h2><button type="button" className="text-button" onClick={newTask}><Plus size={15} />New task</button></div>
        {open.length ? <RequestList requests={open.slice(0, 5)} onSelect={onRequest} /> : <Empty title="No open tasks" text="Ask for a new design, video or change whenever you need one." />}</section>
    </div>
  </>
}

function Calendar({ data, calendar, month, setMonth, onContent, clients }) {
  return <><div className="cp-head"><div><h1>Content calendar</h1><p>What is scheduled for {data.title} and what has been posted.</p></div><MonthControl month={month} setMonth={setMonth} /></div>
    <section className="panel cc-panel">{!calendar ? <div className="empty" role="status">Loading calendar…</div> : <>
      {!calendar.length && <Empty title={'Nothing scheduled for ' + formatMonth(month)} />}
      <ContentCalendarGrid month={month} items={calendar} clientNames={clients} today={today()} onSelect={onContent} readyLabel="Scheduled" /></>}</section></>
}

function Media({ onContent, onError }) {
  const [state, setState] = useState({ items: [], page: 0, more: false, loaded: false })
  const [type, setType] = useState('')
  const [loading, setLoading] = useState(false)
  const load = useCallback(async page => {
    setLoading(true)
    try {
      const result = await api('/client-portal/media?page=' + page)
      setState(current => {
        const known = new Set(page ? current.items.map(item => item.id) : [])
        return { items: [...(page ? current.items : []), ...result.items.filter(item => !known.has(item.id))], page, more: result.more, loaded: true }
      })
    } catch (problem) { onError(problem) }
    finally { setLoading(false) }
  }, [onError])
  useEffect(() => { void load(0) }, [load])
  const files = state.items.flatMap(item => item.attachments.map(file => ({ item, file, type: previewType(file.name) }))).filter(entry => !type || entry.type === type)
  return <><div className="cp-head"><div><h1>Media gallery</h1><p>Every image and video made for you. Open one to view or download it.</p></div>
    <div className="cp-filter" role="group" aria-label="Show">{[['', 'All'], ['image', 'Images'], ['video', 'Videos']].map(([value, label]) =>
      <button type="button" key={value} aria-pressed={type === value} onClick={() => setType(value)}>{label}</button>)}</div></div>
    {files.length ? <ul className="cp-media">{files.map(({ item, file, type: kind }) => <li key={item.id + file.index}><button type="button" onClick={() => onContent({ ...item, start: file.index })}>
      <span className="cp-media-frame"><MediaThumb item={item} file={file} />{item.isSet && <span className="cp-set"><Layers size={13} aria-hidden="true" />Set</span>}</span>
      <strong>{item.title}</strong><small>{kind === 'video' && <Play size={11} fill="currentColor" aria-hidden="true" />}{formatDate(item.date)} · {postLabel(item)}</small></button></li>)}</ul>
      : state.loaded ? <section className="panel"><Empty title={type ? 'No ' + (type === 'video' ? 'videos' : 'images') + ' to show' : 'No media yet'} text={type ? '' : 'Finished content appears here once it is scheduled.'} /></section>
        : loading && <p role="status">Loading media…</p>}
    {state.more && <button type="button" className="button secondary cp-more" disabled={loading} onClick={() => load(state.page + 1)}>{loading ? 'Loading…' : 'Load more'}</button>}</>
}

function Tasks({ data, onRequest, newTask }) {
  const [view, setView] = useState('open')
  const [month, setMonth] = useState('')
  const months = useMemo(() => [...new Set(data.requests.map(request => monthOf(request.createdAt)))].sort().reverse(), [data.requests])
  const inMonth = data.requests.filter(request => !month || monthOf(request.createdAt) === month || monthOf(request.completedAt) === month)
  const groups = { open: inMonth.filter(request => openStages.includes(request.stage)), done: inMonth.filter(request => request.stage === 'Complete'),
    closed: inMonth.filter(request => ['Declined', 'Closed'].includes(request.stage)) }
  return <><div className="cp-head"><div><h1>Tasks</h1><p>Ask for new work. Your manager approves it and assigns the right people.</p></div>
    <button type="button" className="button primary" onClick={newTask}><Plus size={17} />New task</button></div>
    <section className="panel"><div className="cp-section"><div className="cp-filter" role="group" aria-label="Show">{[['open', 'Open'], ['done', 'Completed'], ['closed', 'Not going ahead']].map(([value, label]) =>
      <button type="button" key={value} aria-pressed={view === value} onClick={() => setView(value)}>{label} <span>{groups[value].length}</span></button>)}</div>
      {months.length > 0 && <select aria-label="Month" value={month} onChange={event => setMonth(event.target.value)}><option value="">All months</option>{months.map(value => <option key={value} value={value}>{formatMonth(value)}</option>)}</select>}</div>
      {groups[view].length ? <RequestList requests={groups[view]} onSelect={onRequest} />
        : <Empty title={{ open: 'No open tasks', done: 'No completed tasks', closed: 'Nothing here' }[view]} text={view === 'open' ? 'Select New task to ask for something.' : ''} />}</section></>
}

function Bills({ data }) {
  const now = today()
  const due = data.invoices.filter(invoice => billBalance(invoice) > 0).sort(byDue)
  const paid = data.invoices.filter(invoice => billBalance(invoice) <= 0)
  const overdue = due.filter(invoice => invoice.date < now)
  const total = list => amount(list.reduce((sum, invoice) => sum + billBalance(invoice), 0))
  const projects = data.projects.map(project => ({ ...project, ...projectTotals(project, data.invoices) })).filter(project => project.invoices.length)
  const row = invoice => <li key={invoice._id}><div className="cp-bill"><div className="cp-main"><strong>{invoice.title}</strong><small>Bill {invoice.number} · {formatDate(invoice.invoiceDate)}{invoice.project && ' · ' + (projects.find(project => project._id === invoice.project)?.title || '')}</small></div>
    <div className="cp-amount"><strong>{amount(invoice.amount)}</strong><small className={billStatus(invoice, now) === 'Overdue' ? 'overdue' : ''}>{billBalance(invoice) > 0
      ? (billPaid(invoice) ? amount(billBalance(invoice)) + ' left, due ' : 'Due ') + formatDate(invoice.date) : 'Paid ' + formatDate(invoice.payments.map(payment => payment.date).sort().at(-1))}</small></div>
    <Badge status={billStatus(invoice, now)} />
    <a className="button secondary" href={'/api/client-portal/invoices/' + invoice._id + '/pdf'} target="_blank" rel="noopener noreferrer" aria-label={'Print or download bill ' + invoice.number}><Printer size={15} />Print</a></div>
    {invoice.notes && <p className="cp-notes">{invoice.notes}</p>}
    {billBalance(invoice) > 0 && invoice.reminder && <p className="cp-notes cp-notice"><BellRing size={15} aria-hidden="true" /><span>{invoice.reminder.message} <small>Sent {formatDate(invoice.reminder.at)}</small></span></p>}
    {invoice.payments.length > 0 && <details><summary>Payments ({invoice.payments.length})</summary><ul className="cp-payments">{invoice.payments.map(payment => <li key={payment._id}>
      <span>{formatDate(payment.date)} · {payment.method}{payment.reference && ' · ' + payment.reference}</span><strong>{amount(payment.amount)}</strong></li>)}</ul></details>}</li>
  return <><div className="cp-head"><div><h1>Bills</h1><p>What is due, what you have paid and a copy of every bill.</p></div></div>
    {due.length > 0 && <div className="cp-due"><div><span>Total due</span><strong>{total(due)}</strong></div>{overdue.length > 0 && <div className="overdue"><span>Overdue</span><strong>{total(overdue)}</strong></div>}</div>}
    {projects.length > 0 && <section className="panel"><div className="cp-section"><h2>Projects</h2></div><ul className="cp-bills">{projects.map(project => <li key={project._id}>
      <div className="cp-main"><strong>{project.title}</strong><small>{count(project.invoices.length, 'bill')}{project.date && ' · ' + formatDate(project.date)}</small></div>
      <ProjectFigures totals={project} />
      <details><summary>Bills in this project</summary><ul className="cp-payments">{project.invoices.map(invoice => <li key={invoice._id}><span>{invoice.number} · {invoice.title}</span><strong>{amount(invoice.amount)}</strong></li>)}</ul></details></li>)}</ul></section>}
    {data.invoices.length ? <>{due.length > 0 && <section className="panel"><div className="cp-section"><h2>To pay</h2></div><ul className="cp-bills">{due.map(row)}</ul></section>}
      {paid.length > 0 && <section className="panel"><div className="cp-section"><h2>Paid</h2></div><ul className="cp-bills">{paid.map(row)}</ul></section>}</>
      : <section className="panel"><Empty title="No bills yet" /></section>}</>
}

function Contract({ data }) {
  const { contract } = data, file = '/api/client-portal/contract'
  return <><div className="cp-head"><div><h1>Contract</h1><p>Your agreement with Brands in House.</p></div></div>
    {contract ? <section className="panel cp-contract"><div><FileText size={22} aria-hidden="true" /><div className="cp-main"><strong>{contract.name}</strong><small>{contract.start ? 'From ' + formatDate(contract.start) + (contract.end ? ' until ' + formatDate(contract.end) : '') : contract.end ? 'Until ' + formatDate(contract.end) : 'Added ' + formatDate(contract.at)}</small></div>
      <a className="button secondary" href={file} download><Download size={15} />Download</a>{/\.(pdf|jpe?g|png)$/i.test(contract.name) && <a className="button primary" href={file + '/view'} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Open</a>}</div></section>
      : <section className="panel"><Empty title="No contract yet" text="Ask your manager for a copy." /></section>}</>
}

// Everything a client account can open.
export function ClientPortal({ user, onLogout, onProfile }) {
  const [page, setPage] = useState(currentPage)
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [data, setData] = useState(null)
  const [calendar, setCalendar] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState(null)
  const fail = useCallback(problem => { if (problem.status === 401) onLogout(); else setError(problem.message) }, [onLogout])
  const load = useCallback(async () => { try { setData(await api('/client-portal')); setError('') } catch (problem) { fail(problem) } }, [fail])
  const loadCalendar = useCallback(async () => {
    try { const result = await api(calendarPath + '?month=' + month); setCalendar({ ...result, month }) } catch (problem) { fail(problem) }
  }, [month, fail])
  const refresh = useCallback(() => { void load(); void loadCalendar() }, [load, loadCalendar])
  useEffect(() => { void load() }, [load])
  useEffect(() => { void loadCalendar() }, [loadCalendar])
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') refresh() }, 60_000)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [refresh])
  useEffect(() => {
    const navigate = () => { setPage(currentPage()); setNotice(''); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const go = value => { location.hash = value }
  const items = calendar?.month === month ? calendar.items : null
  const selected = dialog?.request && data?.requests.find(request => request._id === dialog.request)
  const waiting = data?.invoices.filter(invoice => billBalance(invoice) > 0 && invoice.reminder).length
  const props = { data, calendar: items, month, setMonth, go, clients: calendar?.clients || {}, onError: fail,
    onContent: item => setDialog({ item }), onRequest: request => setDialog({ request: request._id }), newTask: () => setDialog({ form: true }) }
  const View = { home: Home, calendar: Calendar, media: Media, tasks: Tasks, bills: Bills, contract: Contract }[page]
  return <div className="cp-shell">
    <header className="cp-bar"><a href="#home" aria-label="Home"><Brand /></a>
      <nav aria-label="Main navigation">{pages.filter(([key]) => key !== 'contract' || data?.contract).map(([key, label, Icon]) => <a key={key} href={'#' + key} aria-current={page === key ? 'page' : undefined}><Icon size={18} aria-hidden="true" /><span>{label}</span>
        {key === 'bills' && waiting > 0 && <em aria-label={waiting + (waiting === 1 ? ' bill reminder' : ' bill reminders')}>{waiting}</em>}</a>)}</nav>
      <button type="button" className="cp-account" onClick={() => setDialog({ profile: true })} aria-label="Open profile and account settings"><Avatar person={user} /><span>{user.name}</span></button></header>
    <main className="cp-content">
      {error && <div className="error" role="alert">{error} <button type="button" className="text-button" onClick={refresh}>Retry</button></div>}
      {notice && <p className="team-notice" role="status">{notice}</p>}
      {data ? <View {...props} /> : !error && <p role="status">Loading…</p>}
    </main>
    {dialog?.item && <ContentDialog item={dialog.item} close={() => setDialog(null)} />}
    {dialog?.form && <RequestForm close={() => setDialog(null)} saved={async () => { await load(); setDialog(null); setNotice('Sent. Your manager will review it soon.') }} />}
    {selected && <RequestDetail request={selected} close={() => setDialog(null)} reload={load} />}
    {dialog?.profile && <Profile user={user} onLogout={onLogout} close={() => setDialog(null)} saved={value => { onProfile(value); setDialog(null) }} />}
  </div>
}
