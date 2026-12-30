import React, { useCallback, useEffect, useState } from 'react'
import { BellRing, Download, MessageCircle, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { billBalance, billPaid, billStatus, paymentMethods } from '../../shared/workspace.js'
import { amount, api, Badge, Dialog, Empty, formatDate, MoneyInput, paise, today } from './ui.jsx'
import './client-portal.css'

const path = '/client-invoices'
// Indian mobile numbers are often saved without a country code.
function whatsappLink(phone, message) {
  const digits = (phone || '').replace(/\D/g, '').replace(/^0+/, '')
  if (digits.length < 10) return ''
  return 'https://wa.me/' + (digits.length === 10 ? '91' + digits : digits) + '?text=' + encodeURIComponent(message)
}
const defaultReminder = invoice => 'Payment reminder: ' + amount(billBalance(invoice)) + ' for ' + invoice.title + (invoice.date < today() ? ' was due on ' : ' is due on ') + formatDate(invoice.date) + '.'

function BillForm({ invoice, clients, close, save }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const fixed = invoice && (invoice.payments.length > 0 || invoice.reminders.length > 0)
  async function submit(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true)
    setError('')
    try { await save({ ...form, client: fixed ? invoice.client : form.client, amount: paise(form.amount) }) }
    catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={invoice ? 'Edit bill' : 'New client bill'} close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={submit}>
    <label className="wide">Client<select name="client" required disabled={fixed} defaultValue={invoice?.client || ''}><option value="">Select client</option>{clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>
    <label>Bill number<input name="number" required maxLength={60} defaultValue={invoice?.number} placeholder="e.g. BIH-2027-014" /></label>
    <label>Total (₹)<MoneyInput name="amount" value={invoice?.amount} /></label>
    <label className="wide">Description<input name="title" required maxLength={200} defaultValue={invoice?.title} placeholder="e.g. Social media retainer, January" /></label>
    <label>Bill date<input name="invoiceDate" type="date" required defaultValue={invoice?.invoiceDate || today()} /></label>
    <label>Due date<input name="date" type="date" required defaultValue={invoice?.date} /></label>
    <label className="wide">Note for the client<small>Optional</small><textarea name="notes" rows={3} maxLength={2000} defaultValue={invoice?.notes} placeholder="Bank details or payment instructions" /></label>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : invoice ? 'Save changes' : 'Save bill'}</button></div>
  </form></Dialog>
}

function BillDetail({ invoice, client, admin, close, edit, call }) {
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
  return <Dialog title={invoice.title} context={(client?.title || 'Deleted client') + ' · Bill ' + invoice.number} status={billStatus(invoice, today())} close={close} busy={working} className="cp-form"><div className="detail-body cp-detail">
    <dl className="cp-facts"><div><dt>Total</dt><dd>{amount(invoice.amount)}</dd></div><div><dt>Paid</dt><dd>{amount(billPaid(invoice))}</dd></div><div><dt>Balance</dt><dd>{amount(balance)}</dd></div>
      <div><dt>Bill date</dt><dd>{formatDate(invoice.invoiceDate)}</dd></div><div><dt>Due date</dt><dd>{formatDate(invoice.date)}</dd></div></dl>
    {!mode && <div className="ci-actions">{balance > 0 && <><button type="button" className="button primary" onClick={() => { setError(''); setMessage(defaultReminder(invoice)); setMode('remind') }}><BellRing size={16} />Send reminder</button>
      <button type="button" className="button secondary" onClick={() => { setError(''); setMode('pay') }}><Wallet size={16} />Record payment</button></>}
      <a className="button secondary" href={'/api' + path + '/' + invoice._id + '/pdf'} target="_blank" rel="noopener noreferrer"><Download size={15} />PDF</a>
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
    {admin && <div className="dialog-actions">{mode === 'delete' ? <><span className="cc-confirm">Delete this bill, its payments and reminders?</span><button type="button" className="button secondary" onClick={() => setMode('')}>Keep</button>
      <button type="button" className="button project-delete-confirm" disabled={working} onClick={() => run(() => call('DELETE', ''))}>Delete</button></> : <button type="button" className="button secondary" onClick={() => setMode('delete')}><Trash2 size={15} />Delete bill</button>}</div>}
  </div></Dialog>
}

export function ClientInvoices({ user }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [client, setClient] = useState('')
  const [status, setStatus] = useState('')
  const [dialog, setDialog] = useState(null)
  const load = useCallback(async () => { try { setData(await api(path)); setError('') } catch (problem) { setError(problem.message) } }, [])
  useEffect(() => { void load() }, [load])
  const now = today()
  const clients = data?.clients || []
  const list = (data?.invoices || []).filter(invoice => !client || invoice.client === client)
  const visible = list.filter(invoice => !status || billStatus(invoice, now) === status)
  const total = rows => rows.reduce((sum, invoice) => sum + billBalance(invoice), 0)
  const overdue = list.filter(invoice => billStatus(invoice, now) === 'Overdue')
  const selected = data?.invoices.find(invoice => invoice._id === dialog?.id)
  const nameOf = id => clients.find(value => value._id === id)?.title || 'Deleted client'
  async function call(method, suffix, body = {}) {
    try { await api(path + '/' + selected._id + suffix, method, { ...body, version: selected.updatedAt }) }
    catch (problem) { await load(); throw problem }
    if (method === 'DELETE' && !suffix) setDialog(null)
    if (suffix === '/reminders') setNotice('Reminder sent to ' + nameOf(selected.client) + '.')
    await load()
  }
  async function save(values) {
    if (selected) await api(path + '/' + selected._id, 'PATCH', { ...values, version: selected.updatedAt })
    else await api(path, 'POST', values)
    await load()
    setNotice(selected ? 'Bill updated.' : 'Bill saved. ' + (clients.find(value => value._id === values.client)?.hasLogin ? 'The client can see it now.' : 'The client will see it once they have a login.'))
    setDialog(selected ? { id: selected._id } : null)
  }
  return <>
    <div className="page-head"><div><h1>Client bills</h1><p>Bill your clients, record what they pay and send reminders.</p></div>
      <button type="button" className="button primary" disabled={!data} onClick={() => { setNotice(''); setDialog({ form: true }) }}><Plus size={17} />New bill</button></div>
    {error && <div className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Retry</button></div>}
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {data && <div className="ci-totals"><div><span>To receive</span><strong>{amount(total(list))}</strong></div><div className={overdue.length ? 'overdue' : ''}><span>Overdue</span><strong>{amount(total(overdue))}</strong></div></div>}
    <section className="panel"><div className="toolbar"><select aria-label="Filter by client" value={client} onChange={event => setClient(event.target.value)}><option value="">All clients</option>{clients.map(value => <option key={value._id} value={value._id}>{value.title}</option>)}</select>
      <select aria-label="Filter by status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{['Unpaid', 'Partially paid', 'Overdue', 'Paid'].map(value => <option key={value}>{value}</option>)}</select></div>
      {!data ? !error && <div className="empty" role="status">Loading bills…</div> : visible.length ? <ul className="cp-list">{visible.map(invoice => <li key={invoice._id}><button type="button" onClick={() => { setNotice(''); setDialog({ id: invoice._id }) }}>
        <span className="cp-main"><strong>{nameOf(invoice.client)}</strong><small>{invoice.title} · Bill {invoice.number}</small></span>
        <span className="cp-amount"><strong>{amount(billBalance(invoice) || invoice.amount)}</strong><small>{billBalance(invoice) > 0 ? 'Due ' + formatDate(invoice.date) : 'Paid in full'}</small></span><Badge status={billStatus(invoice, now)} /></button></li>)}</ul>
        : <Empty title={list.length ? 'No matching bills' : 'No client bills yet'} text={list.length ? '' : 'Select New bill to add the first one.'} />}</section>
    {dialog?.form && (!dialog.id || selected) && <BillForm invoice={selected} clients={clients} save={save} close={() => setDialog(dialog.id ? { id: dialog.id } : null)} />}
    {selected && !dialog.form && <BillDetail key={selected._id} invoice={selected} client={clients.find(value => value._id === selected.client)} admin={user.role === 'admin'} close={() => setDialog(null)} edit={() => setDialog({ id: selected._id, form: true })} call={call} />}
  </>
}
