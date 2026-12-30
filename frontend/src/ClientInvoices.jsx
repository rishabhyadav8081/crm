import React, { useCallback, useEffect, useState } from 'react'
import { BellRing, CalendarPlus, MessageCircle, Pencil, Plus, Printer, Trash2, Wallet } from 'lucide-react'
import { billBalance, billPaid, billStatus, paymentMethods } from '../../shared/workspace.js'
import { InvoiceForm, MonthlyDialog, whatsappLink } from './ClientBillingForms.jsx'
import { ProjectDialogs, ProjectList } from './BillingProjects.jsx'
import { QuotationDialogs, QuotationList } from './Quotations.jsx'
import { amount, api, Badge, Dialog, Empty, formatDate, MoneyInput, paise, today } from './ui.jsx'
import './client-portal.css'

const path = '/client-invoices'
const defaultReminder = invoice => 'Payment reminder: ' + amount(billBalance(invoice)) + ' for ' + invoice.title + (invoice.date < today() ? ' was due on ' : ' is due on ') + formatDate(invoice.date) + '.'

function BillDetail({ invoice, client, names, quotation, project, admin, close, edit, call }) {
  const [mode, setMode] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState(() => defaultReminder(invoice))
  const balance = billBalance(invoice)
  async function run(action) {
    setWorking(true)
    setError('')
    try { await action(); setMode('') } catch (problem) { setError(problem.message) } finally { setWorking(false) }
  }
  const whatsapp = whatsappLink(client?.phone, message)
  return <Dialog title={invoice.title} context={names + ' · Invoice ' + invoice.number} status={billStatus(invoice, today())} close={close} busy={working} className="cp-form"><div className="detail-body cp-detail">
    <dl className="cp-facts"><div><dt>Total</dt><dd>{amount(invoice.amount)}</dd></div><div><dt>Paid</dt><dd>{amount(billPaid(invoice))}</dd></div><div><dt>Balance</dt><dd>{amount(balance)}</dd></div>
      {invoice.billTo?.name && <div><dt>Billed to</dt><dd>{invoice.billTo.name}</dd></div>}
      {project && <div><dt>Project</dt><dd>{project.title}</dd></div>}
      {quotation && <div><dt>From quotation</dt><dd>{quotation.number}</dd></div>}
      <div><dt>Invoice date</dt><dd>{formatDate(invoice.invoiceDate)}</dd></div><div><dt>Due date</dt><dd>{formatDate(invoice.date)}</dd></div></dl>
    {!mode && <div className="ci-actions">{balance > 0 && <><button type="button" className="button primary" onClick={() => { setError(''); setMessage(defaultReminder(invoice)); setMode('remind') }}><BellRing size={16} />Send reminder</button>
      <button type="button" className="button secondary" onClick={() => { setError(''); setMode('pay') }}><Wallet size={16} />Record payment</button></>}
      <a className="button secondary" href={'/api' + path + '/' + invoice._id + '/pdf'} target="_blank" rel="noopener noreferrer"><Printer size={15} />Print or save PDF</a>
      <button type="button" className="button secondary" onClick={edit}><Pencil size={15} />Edit</button></div>}
    {mode === 'remind' && <form className="ci-section" onSubmit={event => { event.preventDefault(); void run(() => call('POST', '/reminders', { message })) }}>
      <label className="ci-section"><strong>Reminder message</strong><textarea rows={3} required minLength={5} maxLength={1000} value={message} onChange={event => setMessage(event.target.value)} /></label>
      {client && !client.hasLogin && <p className="ci-warning">{client.title} has no client login yet, so they cannot see this in the portal. Add one in Users & roles, or use WhatsApp.</p>}
      <div className="ci-actions"><button className="button primary" disabled={working}>{working ? 'Sending…' : 'Send to client portal'}</button>
        {whatsapp && <a className="button secondary" href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} />Open in WhatsApp</a>}
        <button type="button" className="button secondary" disabled={working} onClick={() => setMode('')}>Cancel</button></div></form>}
    {mode === 'pay' && <form className="form-grid" onSubmit={event => { event.preventDefault(); const form = Object.fromEntries(new FormData(event.currentTarget)); void run(() => call('POST', '/payments', { payment: { ...form, amount: paise(form.amount) } })) }}>
      <label>Amount received (₹)<MoneyInput name="amount" value={balance} max={balance} /></label><label>Date<input name="date" type="date" required min={invoice.invoiceDate} max={today()} defaultValue={today()} /></label>
      <label>Method<select name="method">{paymentMethods.map(method => <option key={method}>{method}</option>)}</select></label><label>Reference<input name="reference" maxLength={160} /></label>
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={() => setMode('')}>Cancel</button><button className="button primary" disabled={working}>Save payment</button></div></form>}
    {error && <p className="error" role="alert">{error}</p>}
    {invoice.payments.length > 0 && <section className="ci-section"><h3>Payments</h3><ul className="ci-log">{invoice.payments.map(payment => <li key={payment._id}><span>{formatDate(payment.date)} · {payment.method}{payment.reference && ' · ' + payment.reference}<small>Recorded by {payment.actor}</small></span>
      <strong>{amount(payment.amount)}</strong><button type="button" className="icon-button" disabled={working} aria-label={'Remove payment of ' + amount(payment.amount)} onClick={() => { if (mode === payment._id) void run(() => call('DELETE', '/payments/' + payment._id)); else setMode(payment._id) }}><Trash2 size={15} /></button>
      {mode === payment._id && <button type="button" className="text-button" onClick={() => run(() => call('DELETE', '/payments/' + payment._id))}>Confirm removal</button>}</li>)}</ul></section>}
    {invoice.reminders.length > 0 && <section className="ci-section"><h3>Reminders sent</h3><ul className="ci-log">{[...invoice.reminders].reverse().map(reminder => <li key={reminder._id}><span>{reminder.message}<small>{formatDate(reminder.at)} by {reminder.actor}{reminder.emailed ? ', also emailed' : ''}</small></span></li>)}</ul></section>}
    {invoice.notes && <section className="ci-section"><h3>Note for the client</h3><p className="cc-caption">{invoice.notes}</p></section>}
    {admin && <div className="dialog-actions">{mode === 'delete' ? <><span className="cc-confirm">Delete this invoice, its payments and reminders?</span><button type="button" className="button secondary" onClick={() => setMode('')}>Keep</button>
      <button type="button" className="button project-delete-confirm" disabled={working} onClick={() => run(() => call('DELETE', ''))}>Delete</button></> : <button type="button" className="button secondary" onClick={() => setMode('delete')}><Trash2 size={15} />Delete invoice</button>}</div>}
  </div></Dialog>
}

// Invoices for agreed work, quotations for proposals, and projects that group both.
export function ClientInvoices({ user }) {
  const [tab, setTab] = useState('invoices')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [client, setClient] = useState('')
  const [status, setStatus] = useState('')
  const [project, setProject] = useState('')
  const [dialog, setDialog] = useState(null)
  const load = useCallback(async () => { try { setData(await api(path)); setError('') } catch (problem) { setError(problem.message) } }, [])
  useEffect(() => { void load() }, [load])
  const now = today()
  const clients = data?.clients || [], profiles = data?.profiles || []
  const nameOf = id => clients.find(value => value._id === id)?.title || 'Deleted client'
  const profileOf = id => profiles.find(profile => profile.clients.includes(id))
  // Clients billed through the same company share its bills.
  const namesOf = id => (profileOf(id)?.clients || [id]).map(nameOf).join(', ')
  const list = (data?.invoices || []).filter(invoice => !client || invoice.client === client || profileOf(client)?.clients.includes(invoice.client))
  const projectOf = id => data.projects.find(item => item._id === id)
  const visible = list.filter(invoice => (!project || invoice.project === project) && (!status || billStatus(invoice, now) === status))
  const total = rows => rows.reduce((sum, invoice) => sum + billBalance(invoice), 0)
  const overdue = list.filter(invoice => billStatus(invoice, now) === 'Overdue')
  const selected = data?.invoices.find(invoice => invoice._id === dialog?.id)
  const open = value => { setNotice(''); setDialog(value) }
  const close = () => setDialog(null)
  async function call(method, suffix, body = {}) {
    try { await api(path + '/' + selected._id + suffix, method, { ...body, version: selected.updatedAt }) }
    catch (problem) { await load(); throw problem }
    if (method === 'DELETE' && !suffix) setDialog(null)
    if (suffix === '/reminders') setNotice('Reminder sent to ' + namesOf(selected.client) + '.')
    await load()
  }
  async function save(values) {
    if (selected) await api(path + '/' + selected._id, 'PATCH', { ...values, version: selected.updatedAt })
    else await api(path, 'POST', values)
    await load()
    setNotice(selected ? 'Invoice updated.' : 'Invoice saved. ' + (clients.find(value => value._id === values.client)?.hasLogin ? 'The client can see it now.' : 'The client will see it once they have a login.'))
    back()
  }
  // Forms opened from a project or an invoice return to it.
  const back = () => setDialog(dialog?.from ? { project: dialog.from } : dialog?.id ? { id: dialog.id } : null)
  async function finish(message) { await load(); setDialog(null); setNotice(message) }
  return <>
    <div className="page-head"><div><h1>Invoices & quotations</h1><p>{tab === 'invoices' ? 'Invoice your clients, record what they pay and send reminders.' : tab === 'projects' ? 'Keep all invoices and quotations of one event or job together.' : 'Send a price for new work, then turn it into an invoice when it is accepted.'}</p></div>
      {tab === 'quotations' ? <button type="button" className="button primary" disabled={!data} onClick={() => open({ quote: 'new' })}><Plus size={17} />New quotation</button>
        : tab === 'projects' ? <button type="button" className="button primary" disabled={!data} onClick={() => open({ project: 'new' })}><Plus size={17} />New project</button> : <div className="ci-actions"><button type="button" className="button secondary" disabled={!data} onClick={() => open({ monthly: true })}><CalendarPlus size={17} />Create monthly invoices</button>
        <button type="button" className="button primary" disabled={!data} onClick={() => open({ form: true })}><Plus size={17} />New invoice</button></div>}</div>
    <div className="cp-filter" role="group" aria-label="Section">{[['invoices', 'Invoices', data?.invoices.length], ['quotations', 'Quotations', data?.quotations.length], ['projects', 'Projects', data?.projects.length]].map(([value, label, number]) =>
      <button type="button" key={value} aria-pressed={tab === value} onClick={() => { setTab(value); setNotice('') }}>{label} <span>{number}</span></button>)}</div>
    {error && <div className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Retry</button></div>}
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {!data ? !error && <section className="panel"><div className="empty" role="status">Loading…</div></section> : tab === 'quotations' ? <QuotationList data={data} nameOf={nameOf} open={id => open({ quote: id })} />
      : tab === 'projects' ? <ProjectList data={data} namesOf={namesOf} open={id => open({ project: id })} /> : <>
      <div className="ci-totals"><div><span>To receive</span><strong>{amount(total(list))}</strong></div><div className={overdue.length ? 'overdue' : ''}><span>Overdue</span><strong>{amount(total(overdue))}</strong></div></div>
      <section className="panel"><div className="toolbar"><select aria-label="Filter by client" value={client} onChange={event => setClient(event.target.value)}><option value="">All clients</option>{clients.map(value => <option key={value._id} value={value._id}>{value.title}</option>)}</select>
        <select aria-label="Filter by status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{['Unpaid', 'Partially paid', 'Overdue', 'Paid'].map(value => <option key={value}>{value}</option>)}</select>
        {data.projects.length > 0 && <select aria-label="Filter by project" value={project} onChange={event => setProject(event.target.value)}><option value="">All projects</option>{data.projects.map(value => <option key={value._id} value={value._id}>{value.title}</option>)}</select>}</div>
        {visible.length ? <ul className="cp-list">{visible.map(invoice => <li key={invoice._id}><button type="button" onClick={() => open({ id: invoice._id })}>
          <span className="cp-main"><strong>{namesOf(invoice.client)}</strong><small>{invoice.number}{invoice.billTo?.name && ' · ' + invoice.billTo.name} · {formatDate(invoice.invoiceDate)}{invoice.project && ' · ' + (projectOf(invoice.project)?.title || '')}</small></span>
          <span className="cp-amount"><strong>{amount(billBalance(invoice) || invoice.amount)}</strong><small>{billBalance(invoice) > 0 ? 'Due ' + formatDate(invoice.date) : 'Paid in full'}</small></span><Badge status={billStatus(invoice, now)} /></button></li>)}</ul>
          : <Empty title={list.length ? 'No matching invoices' : 'No invoices yet'} text={list.length ? '' : 'Select New invoice, or import your existing invoices in Billing settings.'} />}</section></>}
    {dialog?.form && (!dialog.id || selected) && <InvoiceForm invoice={selected} project={projectOf(dialog.from)} data={data} save={save} close={back} />}
    {selected && !dialog.form && <BillDetail key={selected._id} invoice={selected} names={namesOf(selected.client)} quotation={data.quotations.find(value => value.invoice === selected._id)} project={projectOf(selected.project)} client={clients.find(value => value._id === selected.client)} admin={user.role === 'admin'} close={dialog.from ? back : close} edit={() => setDialog({ id: selected._id, form: true })} call={call} />}
    {dialog?.quote && <QuotationDialogs key={dialog.quote} id={dialog.quote} project={projectOf(dialog.from)} data={data} nameOf={nameOf} admin={user.role === 'admin'} reload={load} close={back} openInvoice={id => { setTab('invoices'); setDialog({ id }) }} notify={setNotice} />}
    {dialog?.project && <ProjectDialogs key={dialog.project} id={dialog.project} data={data} namesOf={namesOf} reload={load} close={close} notify={setNotice} open={setDialog} />}
    {dialog?.monthly && <MonthlyDialog data={data} nameOf={nameOf} close={close} addDetails={() => { location.hash = 'billing-settings' }}
      save={async values => { const { numbers } = await api('/client-billing/monthly', 'POST', values); await finish(numbers.length === 1 ? numbers[0] + ' was created.' : numbers.length + ' invoices were created: ' + numbers[0] + ' to ' + numbers.at(-1) + '.') }} />}
  </>
}
