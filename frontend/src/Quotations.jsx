import React, { useState } from 'react'
import { Copy, FileCheck2, MessageCircle, Pencil, Printer, Trash2 } from 'lucide-react'
import { addDays, nextNumber, quotationStatus, quotationStatuses } from '../../shared/client-billing.js'
import { Actions, BillingFields, billingFields, blank, companyOf, fromSource, ProjectField, projectsFor, InvoiceForm, line, useSaving, whatsappLink } from './ClientBillingForms.jsx'
import { amount, api, Badge, Dialog, Empty, formatDate, today } from './ui.jsx'

const states = ['Draft', 'Sent', 'Accepted', 'Declined', 'Expired', 'Invoiced']
const validDays = 15

export function QuotationList({ data, nameOf, open }) {
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const now = today()
  const total = wanted => data.quotations.filter(quotation => wanted.includes(quotationStatus(quotation, now))).reduce((sum, quotation) => sum + quotation.amount, 0)
  const text = search.trim().toLowerCase()
  const visible = data.quotations.filter(quotation => (!status || quotationStatus(quotation, now) === status) &&
    [quotation.number, quotation.billTo.name, quotation.title, quotation.subject, quotation.client && nameOf(quotation.client)].some(value => value?.toLowerCase().includes(text)))
  return <><div className="ci-totals"><div><span>Waiting for an answer</span><strong>{amount(total(['Sent']))}</strong></div><div><span>Accepted, to invoice</span><strong>{amount(total(['Accepted']))}</strong></div></div>
    <section className="panel"><div className="toolbar"><input type="search" aria-label="Search quotations" placeholder="Search quotations" value={search} onChange={event => setSearch(event.target.value)} />
      <select aria-label="Filter by status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{states.map(value => <option key={value}>{value}</option>)}</select></div>
      {visible.length ? <ul className="cp-list">{visible.map(quotation => <li key={quotation._id}><button type="button" onClick={() => open(quotation._id)}>
        <span className="cp-main"><strong>{quotation.billTo.name}</strong><small>{quotation.number} · {quotation.subject || quotation.title}</small></span>
        <span className="cp-amount"><strong>{amount(quotation.amount)}</strong><small>Valid until {formatDate(quotation.validUntil)}</small></span><Badge status={quotationStatus(quotation, now)} /></button></li>)}</ul>
        : <Empty title={data.quotations.length ? 'No matching quotations' : 'No quotations yet'} text={data.quotations.length ? '' : 'Select New quotation to send your first proposal.'} />}</section></>
}

function QuotationForm({ quotation, copy, project, data, close, save }) {
  const source = quotation || copy
  const [value, setValue] = useState(() => ({ number: quotation?.number || nextNumber(data.quotations.map(item => item.number), 'QT-'), date: quotation?.date || today(), validUntil: quotation?.validUntil || addDays(today(), validDays),
    ...(source ? { ...fromSource(source), client: data.clients.some(client => client._id === source.client) ? source.client : '', project: source.project || '', phone: source.phone || '', subject: source.subject || '', notes: source.notes || '' }
      : { ...blank, ...(project?.client ? { ...companyOf(data, project.client), shipTo: false } : {}), items: [line()], client: project?.client || '', project: project?._id || '', phone: data.clients.find(client => client._id === project?.client)?.phone || '', subject: '', notes: data.settings.quotationNotes }) }))
  const set = values => setValue(current => ({ ...current, ...values }))
  const { working, error, run } = useSaving(save)
  function choose(client) {
    // Only the company changes, so items that are already written stay.
    const selected = data.projects.find(item => item._id === value.project)
    const kept = selected && (client ? projectsFor(data, client).includes(selected) : !selected.client)
    set({ client, project: kept ? value.project : '', ...(client ? { ...companyOf(data, client), shipTo: false, phone: data.clients.find(item => item._id === client).phone || '' } : { billTo: blank.billTo, phone: '' }) })
  }
  return <Dialog title={quotation ? 'Edit quotation' : 'New quotation'} context={copy && 'Copied from ' + copy.number} close={close} busy={working} className="ci-form"><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    const { client, project: group, number, date, validUntil, phone, subject, notes } = value
    void run({ ...billingFields(value), client, project: group, number, date, validUntil, phone, subject, notes })
  }}>
    <label className="wide">Client<select value={value.client} onChange={event => choose(event.target.value)}><option value="">Someone new, not a client yet</option>{data.clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>
    <ProjectField data={data} value={value} set={set} onProject={client => set({ client, ...companyOf(data, client), shipTo: false, phone: data.clients.find(item => item._id === client)?.phone || '' })} />
    <label className="wide">Subject<input maxLength={200} value={value.subject} placeholder="e.g. Proposal for social media, 6 months" onChange={event => set({ subject: event.target.value })} /></label>
    <label>Quotation number<input required maxLength={60} value={value.number} onChange={event => set({ number: event.target.value })} /></label>
    <label>Phone for WhatsApp<input type="tel" maxLength={30} value={value.phone} onChange={event => set({ phone: event.target.value })} /></label>
    <label>Quotation date<input type="date" required value={value.date} onChange={event => set({ date: event.target.value })} /></label>
    <label>Valid until<input type="date" required min={value.date} value={value.validUntil} onChange={event => set({ validUntil: event.target.value })} /></label>
    <BillingFields value={value} set={set} seller={data.settings.company} quotation />
    <label className="wide">Terms and notes<textarea rows={5} maxLength={2000} value={value.notes} onChange={event => set({ notes: event.target.value })} /></label>
    {error && <p className="error wide" role="alert">{error}</p>}
    <Actions working={working} close={close} label={quotation ? 'Save changes' : 'Save quotation'} />
  </form></Dialog>
}

function QuotationDetail({ quotation, data, nameOf, admin, close, go, call, openInvoice }) {
  const [removing, setRemoving] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const status = quotationStatus(quotation, today())
  const invoice = data.invoices.find(item => item._id === quotation.invoice)
  const client = data.clients.find(item => item._id === quotation.client)
  const whatsapp = whatsappLink(quotation.phone || client?.phone, 'Hello, please find our quotation ' + quotation.number + (quotation.subject ? ' for ' + quotation.subject : '') + '. Total: ' + amount(quotation.amount) + '. It is valid until ' + formatDate(quotation.validUntil) + '.')
  async function run(...values) {
    setWorking(true)
    setError('')
    try { await call(...values) } catch (problem) { setError(problem.message) } finally { setWorking(false) }
  }
  return <Dialog title={quotation.subject || quotation.title} context={quotation.billTo.name + ' · ' + quotation.number} status={status} close={close} busy={working} className="cp-form"><div className="detail-body cp-detail">
    <dl className="cp-facts"><div><dt>Total</dt><dd>{amount(quotation.amount)}</dd></div><div><dt>Quotation date</dt><dd>{formatDate(quotation.date)}</dd></div><div><dt>Valid until</dt><dd>{formatDate(quotation.validUntil)}</dd></div>
      <div><dt>Client</dt><dd>{client ? nameOf(client._id) : 'Not a client yet'}</dd></div>{invoice && <div><dt>Invoice</dt><dd>{invoice.number}</dd></div>}
      {quotation.project && <div><dt>Project</dt><dd>{data.projects.find(item => item._id === quotation.project)?.title}</dd></div>}</dl>
    <ul className="ci-log">{quotation.items.map((item, index) => <li key={index}><span>{item.description}{item.quantity !== 1 && <small>Qty {item.quantity}</small>}</span><strong>{amount(Math.round(item.quantity * item.rate))}</strong></li>)}</ul>
    {!quotation.invoice && <label className="ci-status">Status<select value={quotation.status} disabled={working} onChange={event => run('PUT', '/status', { status: event.target.value })}>{quotationStatuses.map(value => <option key={value}>{value}</option>)}</select></label>}
    <div className="ci-actions">{quotation.invoice ? invoice && <button type="button" className="button primary" onClick={() => openInvoice(invoice._id)}><FileCheck2 size={16} />Open invoice</button>
      : <button type="button" className="button primary" onClick={() => go('invoice')}><FileCheck2 size={16} />Create invoice</button>}
      <a className="button secondary" href={'/api/quotations/' + quotation._id + '/pdf'} target="_blank" rel="noopener noreferrer"><Printer size={15} />Print or save PDF</a>
      {!quotation.invoice && <button type="button" className="button secondary" onClick={() => go('edit')}><Pencil size={15} />Edit</button>}
      <button type="button" className="button secondary" onClick={() => go('copy')}><Copy size={15} />Copy</button>
      {whatsapp && <a className="button secondary" href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} />Open in WhatsApp</a>}</div>
    {whatsapp && <p className="cp-notes">WhatsApp opens with a message ready. Save the PDF first and attach it there.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {!quotation.invoice && (admin || quotation.status === 'Draft') && <div className="dialog-actions">{removing ? <><span className="cc-confirm">Delete this quotation?</span><button type="button" className="button secondary" onClick={() => setRemoving(false)}>Keep</button>
      <button type="button" className="button project-delete-confirm" disabled={working} onClick={() => run('DELETE', '')}>Delete</button></> : <button type="button" className="button secondary" onClick={() => setRemoving(true)}><Trash2 size={15} />Delete quotation</button>}</div>}
  </div></Dialog>
}

export function QuotationDialogs({ id, project, data, nameOf, admin, reload, close, openInvoice, notify }) {
  const [view, setView] = useState(id === 'new' ? 'new' : 'detail')
  const quotation = data.quotations.find(item => item._id === id)
  if (view !== 'new' && !quotation) return null
  const path = '/quotations/' + quotation?._id
  async function call(method, suffix, body = {}) {
    try { await api(path + suffix, method, { ...body, version: quotation.updatedAt }) } catch (problem) { await reload(); throw problem }
    if (method === 'DELETE') { close(); notify('Quotation deleted.') }
    await reload()
  }
  if (view === 'detail') return <QuotationDetail quotation={quotation} data={data} nameOf={nameOf} admin={admin} close={close} go={setView} call={call} openInvoice={openInvoice} />
  if (view === 'edit') return <QuotationForm quotation={quotation} data={data} close={() => setView('detail')} save={async values => { await call('PATCH', '', values); setView('detail') }} />
  if (view === 'invoice') return <InvoiceForm quotation={quotation} data={data} close={() => setView('detail')} save={async values => {
    const invoice = await api(path + '/invoice', 'POST', { ...values, version: quotation.updatedAt })
    await reload()
    notify('Invoice ' + invoice.number + ' was created from quotation ' + quotation.number + '.')
    openInvoice(invoice._id)
  }} />
  return <QuotationForm copy={view === 'copy' ? quotation : undefined} project={project} data={data} close={view === 'copy' ? () => setView('detail') : close} save={async values => {
    const saved = await api('/quotations', 'POST', values)
    await reload()
    close()
    notify('Quotation ' + saved.number + ' was saved as a draft.')
  }} />
}
