import React, { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { addDays, daysBetween, gstRates, gstStates, invoiceItems, invoiceTotals, nextNumber, paymentTerms, stateCodes, subjectFor, subjects, termsLabel } from '../../shared/client-billing.js'
import { dayLabel } from '../../shared/clients.js'
import { amount, Dialog, formatDate, formatMonth, MoneyInput, today } from './ui.jsx'

// Indian mobile numbers are often saved without a country code.
export function whatsappLink(phone, message) {
  const digits = (phone || '').replace(/\D/g, '').replace(/^0+/, '')
  if (digits.length < 10) return ''
  return 'https://wa.me/' + (digits.length === 10 ? '91' + digits : digits) + '?text=' + encodeURIComponent(message)
}
const defaultHsn = '998361'
let keys = 0
export const line = (item = { description: '', hsn: defaultHsn, quantity: 1, rate: 0 }) => ({ description: item.description, hsn: item.hsn || '', quantity: item.quantity, rate: item.rate, key: ++keys })
export const blank = { billTo: { name: '', address: '', gstin: '' }, shipTo: false, placeOfSupply: '09', poNumber: '', discount: 0, taxRate: 18 }
export const billingFields = value => ({ billTo: value.billTo, shipTo: value.shipTo, placeOfSupply: value.placeOfSupply, poNumber: value.poNumber, discount: value.discount || 0, taxRate: value.taxRate,
  items: value.items.map(({ description, hsn, quantity, rate }) => ({ description, hsn, quantity: Number(quantity), rate })) })
export const fromSource = source => ({ billTo: { ...blank.billTo, ...source.billTo }, shipTo: Boolean(source.shipTo), placeOfSupply: source.placeOfSupply || '', poNumber: source.poNumber || '',
  discount: source.discount || 0, taxRate: source.taxRate || 0, items: invoiceItems(source).map(line) })

export function useSaving(action) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function run(...values) {
    setWorking(true)
    setError('')
    try { await action(...values) } catch (problem) { setError(problem.message) } finally { setWorking(false) }
  }
  return { working, error, setError, run }
}
export function Actions({ working, close, label, children }) {
  return <div className="dialog-actions wide">{children}<button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : label}</button></div>
}

// The parts an invoice and a client's monthly billing have in common.
export function BillingFields({ value, set, seller, quotation = false, children }) {
  const party = (key, text) => set({ billTo: { ...value.billTo, [key]: text } })
  const change = (key, values) => set({ items: value.items.map(item => item.key === key ? { ...item, ...values } : item) })
  const totals = invoiceTotals({ ...value, items: value.items.map(item => ({ ...item, quantity: Number(item.quantity) || 0 })) }, seller.gstin)
  return <>
    <h3 className="wide ci-heading">{quotation ? 'Quotation for' : 'Bill to'}</h3>
    <label className="wide">{quotation ? 'Company or person' : 'Company name on the invoice'}<input required minLength={2} maxLength={160} value={value.billTo.name} onChange={event => party('name', event.target.value)} /></label>
    <label className="wide">Address<textarea rows={5} maxLength={500} value={value.billTo.address} onChange={event => party('address', event.target.value)} /></label>
    <label>GSTIN<input maxLength={15} value={value.billTo.gstin} onChange={event => {
      const gstin = event.target.value.toUpperCase().trim()
      set({ billTo: { ...value.billTo, gstin }, ...(gstStates[gstin.slice(0, 2)] ? { placeOfSupply: gstin.slice(0, 2) } : {}) })
    }} /></label>
    <label>Place of supply<select value={value.placeOfSupply} onChange={event => set({ placeOfSupply: event.target.value })}><option value="">Not shown</option>{stateCodes.map(code => <option key={code} value={code}>{gstStates[code]} ({code})</option>)}</select></label>
    {!quotation && <label className="wide ci-check"><input type="checkbox" checked={value.shipTo} onChange={event => set({ shipTo: event.target.checked })} />Also print this address under Ship To</label>}
    {children}
    <h3 className="wide ci-heading">Items</h3>
    <div className="wide ci-items">{value.items.map((item, index) => <fieldset key={item.key}><legend className="sr-only">Item {index + 1}</legend>
      <label className="ci-description">Description<textarea required rows={quotation ? 3 : 2} maxLength={1000} value={item.description} onChange={event => change(item.key, { description: event.target.value })} /></label>
      <label>HSN/SAC<input inputMode="numeric" pattern="\d{0,8}" title="Up to 8 digits" value={item.hsn} onChange={event => change(item.key, { hsn: event.target.value })} /></label>
      <label>Qty<input type="number" required min="0.01" max="100000" step="0.01" value={item.quantity} onChange={event => change(item.key, { quantity: event.target.value })} /></label>
      <label>Rate (₹)<MoneyInput name={'rate-' + item.key} value={item.rate || undefined} onAmountChange={rate => change(item.key, { rate: rate || 0 })} /></label>
      <button type="button" className="icon-button" aria-label={'Remove item ' + (index + 1)} disabled={value.items.length === 1} onClick={() => set({ items: value.items.filter(other => other.key !== item.key) })}><Trash2 size={16} /></button></fieldset>)}
      <button type="button" className="text-button" disabled={value.items.length >= 30} onClick={() => set({ items: [...value.items, line()] })}><Plus size={15} />Add item</button></div>
    <label>Discount (₹)<MoneyInput name="discount" allowZero required={false} value={value.discount || undefined} onAmountChange={discount => set({ discount: discount || 0 })} /></label>
    <label>GST<select value={value.taxRate} onChange={event => set({ taxRate: Number(event.target.value) })}>{gstRates.map(rate => <option key={rate} value={rate}>{rate ? rate + '%' : 'No GST'}</option>)}</select></label>
    <dl className="wide ci-sum"><div><dt>Subtotal</dt><dd>{amount(totals.subTotal)}</dd></div>{totals.discount > 0 && <div><dt>Discount</dt><dd>− {amount(totals.discount)}</dd></div>}
      {totals.rate > 0 && (totals.interstate ? <div><dt>IGST {totals.rate}%</dt><dd>{amount(totals.igst)}</dd></div>
        : <><div><dt>CGST {totals.rate / 2}%</dt><dd>{amount(totals.cgst)}</dd></div><div><dt>SGST {totals.rate / 2}%</dt><dd>{amount(totals.sgst)}</dd></div></>)}
      <div className="ci-total"><dt>Total</dt><dd>{amount(totals.total)}</dd></div></dl>
  </>
}

// Opens empty, with a saved invoice, or with what was quoted.
export const billedWith = (data, client) => data.profiles.find(profile => profile.clients.includes(client))?.clients || [client]
export const projectsFor = (data, client) => data.projects.filter(project => !client || !project.client || billedWith(data, project.client).includes(client))
// The billing company of a client, without the items of its monthly invoice.
export function companyOf(data, client) {
  const profile = data.profiles.find(item => item.clients.includes(client)), record = data.clients.find(item => item._id === client)
  return { billTo: profile ? { ...blank.billTo, ...profile.billTo } : { ...blank.billTo, name: record?.title || '' }, placeOfSupply: profile?.placeOfSupply || blank.placeOfSupply, shipTo: Boolean(profile?.shipTo) }
}
export function ProjectField({ data, value, set, onProject }) {
  const options = projectsFor(data, value.client === 'new' ? '' : value.client)
  return <label className="wide">Project<small>Optional. Groups the invoices of one event or job.</small><select value={value.project} onChange={event => {
    const project = data.projects.find(item => item._id === event.target.value)
    set({ project: event.target.value })
    if (project?.client && !value.client) onProject(project.client)
  }}><option value="">No project</option>{options.map(project => <option key={project._id} value={project._id}>{project.title}</option>)}</select></label>
}

export function InvoiceForm({ invoice, quotation, project, data, close, save }) {
  const { settings, clients, profiles } = data
  const locked = invoice && (invoice.payments.length > 0 || invoice.reminders.length > 0)
  const [version, setVersion] = useState(0)
  const [value, setValue] = useState(() => invoice ? { ...fromSource(invoice), client: invoice.client, project: invoice.project || '', number: invoice.number, invoiceDate: invoice.invoiceDate, date: invoice.date, subject: invoice.subject || '', notes: invoice.notes || '' }
    : quotation ? { ...fromSource(quotation), project: quotation.project || '', client: clients.some(client => client._id === quotation.client) ? quotation.client : 'new', newClient: quotation.billTo.name, number: data.nextNumber, invoiceDate: today(),
      date: addDays(today(), profiles.find(item => item.clients.includes(quotation.client))?.termsDays ?? 0), subject: quotation.subject || '', notes: settings.notes }
    : { ...blank, ...(project?.client ? companyOf(data, project.client) : {}), items: [line()], client: project?.client || '', project: project?._id || '', number: data.nextNumber, invoiceDate: today(), date: today(), subject: '', notes: settings.notes })
  const set = values => setValue(current => ({ ...current, ...values }))
  const { working, error, run } = useSaving(save)
  function choose(client) {
    const profile = profiles.find(item => item.clients.includes(client))
    const kept = projectsFor(data, client === 'new' ? '' : client).some(item => item._id === value.project) ? value.project : ''
    if (invoice || quotation) return set({ client, project: kept })
    // Work for a project is extra, so only the company is filled in and not the monthly items.
    if (kept) return set({ client, ...companyOf(data, client) })
    set({ project: '' })
    if (profile) set({ client, ...fromSource(profile), date: addDays(value.invoiceDate, profile.termsDays), subject: subjectFor(profile.subject, value.invoiceDate) })
    else set({ client, ...blank, billTo: { ...blank.billTo, name: clients.find(item => item._id === client)?.title || '' }, items: [line()], subject: '' })
    // Amount boxes keep their own text, so they are drawn again for the new client.
    setVersion(current => current + 1)
  }
  const days = value.date && value.invoiceDate ? daysBetween(value.invoiceDate, value.date) : -1
  return <Dialog title={invoice ? 'Edit invoice' : quotation ? 'Create invoice' : 'New invoice'} context={quotation && 'From quotation ' + quotation.number} close={close} busy={working} className="ci-form"><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    const { client, project: group, number, invoiceDate, date, subject, notes } = value
    void run({ ...billingFields(value), ...(client === 'new' ? { newClient: value.newClient } : { client }), project: group, number, invoiceDate, date, subject, notes })
  }}>
    <label className="wide">Client<select required disabled={locked} value={value.client} onChange={event => choose(event.target.value)}><option value="">Select client</option>{quotation && <option value="new">Add as a new client</option>}{clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>
    {value.client === 'new' && <label className="wide">New client’s name in the CRM<input required minLength={2} maxLength={160} value={value.newClient} onChange={event => set({ newClient: event.target.value })} /></label>}
    <ProjectField data={data} value={value} set={set} onProject={client => set({ client, ...(invoice || quotation ? {} : companyOf(data, client)) })} />
    <label>Invoice number<input required maxLength={60} value={value.number} onChange={event => set({ number: event.target.value })} /></label>
    <label>Invoice date<input type="date" required value={value.invoiceDate} onChange={event => { const next = event.target.value; set({ invoiceDate: next, ...(next && days >= 0 ? { date: addDays(next, days) } : {}) }) }} /></label>
    <label>Terms<select value={paymentTerms.includes(days) ? days : ''} onChange={event => event.target.value !== '' && value.invoiceDate && set({ date: addDays(value.invoiceDate, Number(event.target.value)) })}>
      {!paymentTerms.includes(days) && <option value="">Custom</option>}{paymentTerms.map(term => <option key={term} value={term}>{termsLabel(term)}</option>)}</select></label>
    <label>Due date<input type="date" required min={value.invoiceDate} value={value.date} onChange={event => set({ date: event.target.value })} /></label>
    <BillingFields key={version} value={value} set={set} seller={invoice?.seller?.name ? invoice.seller : settings.company}>
      <label>Subject<input maxLength={200} value={value.subject} onChange={event => set({ subject: event.target.value })} /></label>
      <label>P.O. number<input maxLength={60} value={value.poNumber} onChange={event => set({ poNumber: event.target.value })} /></label></BillingFields>
    <label className="wide">Notes on the invoice<textarea rows={5} maxLength={2000} value={value.notes} onChange={event => set({ notes: event.target.value })} /></label>
    {error && <p className="error wide" role="alert">{error}</p>}
    <Actions working={working} close={close} label={invoice ? 'Save changes' : quotation ? 'Create invoice' : 'Save invoice'} />
  </form></Dialog>
}

export function ProfileForm({ profile, client, data, close, save, remove }) {
  const [value, setValue] = useState(() => profile ? { ...fromSource(profile), clients: profile.clients, termsDays: profile.termsDays, subject: profile.subject, monthly: profile.monthly, auto: Boolean(profile.auto), billDay: profile.billDay || 1 }
    : { ...blank, items: [line()], billTo: { ...blank.billTo, name: client?.title || '' }, clients: client ? [client._id] : [], termsDays: 30, subject: 'none', monthly: true, auto: false, billDay: 1 })
  const [removing, setRemoving] = useState(false)
  const set = values => setValue(current => ({ ...current, ...values }))
  const { working, error, setError, run } = useSaving(action => action())
  const used = data.profiles.filter(item => item._id !== profile?._id).flatMap(item => item.clients)
  return <Dialog title={profile ? 'Billing details' : 'Add billing details'} close={close} busy={working} className="ci-form"><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    if (!value.clients.length) return setError('Select at least one client.')
    const { clients, termsDays, subject, monthly, auto, billDay } = value
    void run(() => save({ ...billingFields(value), clients, termsDays, subject, monthly, auto: auto && monthly, billDay }))
  }}>
    <fieldset className="wide ci-clients"><legend>Clients on this invoice</legend><p>Select more than one when they are billed together. Each of them can then see the invoice.</p>
      <div>{data.clients.filter(client => !used.includes(client._id)).map(client => <label key={client._id}><input type="checkbox" checked={value.clients.includes(client._id)}
        onChange={event => set({ clients: event.target.checked ? [...value.clients, client._id] : value.clients.filter(id => id !== client._id) })} />{client.title}</label>)}</div></fieldset>
    <label className="wide ci-check"><input type="checkbox" checked={value.monthly} onChange={event => set({ monthly: event.target.checked })} />Include in monthly invoices</label>
    {value.monthly && <><label>Create the bill<select value={value.auto ? 'auto' : ''} onChange={event => set({ auto: event.target.value === 'auto' })}><option value="">By hand</option><option value="auto">Automatically every month</option></select></label>
      {value.auto && <label>Bill date<select value={value.billDay} onChange={event => set({ billDay: Number(event.target.value) })}>{[...Array.from({ length: 28 }, (_, index) => index + 1), ...(value.billDay > 28 && value.billDay < 31 ? [value.billDay] : []), 31].map(day => <option key={day} value={day}>{dayLabel(day)}</option>)}</select></label>}
      {value.auto && <p className="wide ci-auto">The client sees the bill in their portal on that day. A date that has already passed this month starts next month.</p>}</>}
    <BillingFields value={value} set={set} seller={data.settings.company}>
      <label>Terms<select value={value.termsDays} onChange={event => set({ termsDays: Number(event.target.value) })}>{[...new Set([...paymentTerms, value.termsDays])].map(term => <option key={term} value={term}>{termsLabel(term)}</option>)}</select></label>
      <label>P.O. number<input maxLength={60} value={value.poNumber} onChange={event => set({ poNumber: event.target.value })} /></label>
      <label className="wide">Subject on monthly invoices<select value={value.subject} onChange={event => set({ subject: event.target.value })}>{Object.entries(subjects).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></BillingFields>
    {error && <p className="error wide" role="alert">{error}</p>}
    <Actions working={working} close={close} label="Save details">{remove && <button type="button" className="button secondary ci-remove" disabled={working} onClick={() => removing ? void run(remove) : setRemoving(true)}><Trash2 size={15} />{removing ? 'Confirm delete' : 'Delete'}</button>}</Actions>
  </form></Dialog>
}

export function SettingsForm({ settings, close, save }) {
  const { working, error, run } = useSaving(save)
  const { company } = settings
  return <Dialog title="Organisation details" close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    const { notes, quotationNotes, ...values } = Object.fromEntries(new FormData(event.currentTarget))
    void run({ company: values, notes, quotationNotes })
  }}>
    <label className="wide">Company name<input name="name" required maxLength={160} defaultValue={company.name} /></label>
    <label className="wide">Address<textarea name="address" rows={4} maxLength={500} defaultValue={company.address} /></label>
    <label className="wide">GSTIN<input name="gstin" maxLength={15} defaultValue={company.gstin} /></label>
    <label>Email<input name="email" type="email" maxLength={160} defaultValue={company.email} /></label>
    <label>Website<input name="website" maxLength={160} defaultValue={company.website} /></label>
    <label className="wide">Notes and bank details on every invoice<textarea name="notes" rows={6} maxLength={2000} defaultValue={settings.notes} placeholder="Bank name, account number and IFSC code" /></label>
    <label className="wide">Terms and notes on every quotation<textarea name="quotationNotes" rows={4} maxLength={2000} defaultValue={settings.quotationNotes} placeholder="Advance payment, delivery time, revisions" /></label>
    {error && <p className="error wide" role="alert">{error}</p>}
    <Actions working={working} close={close} label="Save details" />
  </form></Dialog>
}

export function MonthlyDialog({ data, nameOf, close, save, addDetails }) {
  const [invoiceDate, setInvoiceDate] = useState(today)
  const [skipped, setSkipped] = useState([])
  const { working, error, setError, run } = useSaving(save)
  const month = invoiceDate.slice(0, 7)
  const monthly = data.profiles.filter(profile => profile.monthly)
  const billed = profile => data.invoices.find(invoice => !invoice.project && !invoice.fromQuotation && profile.clients.includes(invoice.client) && invoice.invoiceDate.startsWith(month))
  const chosen = invoiceDate ? monthly.filter(profile => !billed(profile) && !skipped.includes(profile._id)) : []
  const numbers = data.invoices.map(invoice => invoice.number)
  const numberOf = {}
  for (const profile of chosen) { numberOf[profile._id] = nextNumber(numbers); numbers.push(numberOf[profile._id]) }
  const totalOf = profile => invoiceTotals(profile, data.settings.company.gstin).total
  if (!monthly.length) return <Dialog title="Create monthly invoices" close={close} className="cp-form"><div className="detail-body cp-detail"><p>Add the billing details of your monthly clients first.</p>
    <div className="dialog-actions"><button type="button" className="button primary" onClick={addDetails}>Open billing settings</button></div></div></Dialog>
  return <Dialog title="Create monthly invoices" close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    if (!chosen.length) return setError('Select at least one client to invoice.')
    void run({ invoiceDate, profiles: chosen.map(profile => profile._id) })
  }}>
    <label className="wide">Invoice date<input type="date" required value={invoiceDate} onChange={event => { setInvoiceDate(event.target.value); setError('') }} /></label>
    <ul className="wide ci-monthly">{monthly.map(profile => { const existing = invoiceDate && billed(profile); return <li key={profile._id}><label><input type="checkbox" disabled={Boolean(existing)} checked={chosen.includes(profile)}
      onChange={event => setSkipped(current => event.target.checked ? current.filter(id => id !== profile._id) : [...current, profile._id])} />
      <span className="cp-main"><strong>{profile.clients.map(nameOf).join(', ')}</strong><small>{existing ? existing.number + ' already created for ' + formatMonth(month) : chosen.includes(profile) ? numberOf[profile._id] + ' · due ' + formatDate(addDays(invoiceDate, profile.termsDays)) : 'Not included'}</small></span>
      <strong>{amount(totalOf(profile))}</strong></label></li> })}</ul>
    <p className="wide ci-monthly-total"><span>{chosen.length} {chosen.length === 1 ? 'invoice' : 'invoices'}</span><strong>{amount(chosen.reduce((sum, profile) => sum + totalOf(profile), 0))}</strong></p>
    <p className="wide">Clients with a login see their invoice as soon as it is created. No reminder is sent.</p>
    {error && <p className="error wide" role="alert">{error}</p>}
    <Actions working={working} close={close} label={chosen.length === 1 ? 'Create invoice' : 'Create invoices'} />
  </form></Dialog>
}

const plain = value => value.toLowerCase().replace(/[^a-z\d]/g, '')
export function ImportDialog({ clients, close, save }) {
  const [source, setSource] = useState(null)
  const [choices, setChoices] = useState({})
  const input = useRef(null)
  const { working, error, setError, run } = useSaving(save)
  async function read(file) {
    setError('')
    setSource(null)
    if (!file) return
    try {
      const value = JSON.parse(await file.text())
      if (value.type !== 'bih-client-billing' || !Array.isArray(value.profiles)) throw new Error('Wrong file')
      setSource(value)
      setChoices(Object.fromEntries(value.profiles.flatMap(profile => profile.clientNames).map(name => [name, clients.find(client => plain(client.title) === plain(name))?._id || ''])))
    } catch { setError('This is not a client billing file.'); input.current.value = '' }
  }
  const names = Object.keys(choices)
  const repeated = names.filter(name => /^[a-f\d]{24}$/.test(choices[name])).some((name, index, all) => all.findIndex(other => choices[other] === choices[name]) !== index)
  return <Dialog title="Import client billing" close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    if (!source) return setError('Choose the file first.')
    if (repeated) return setError('Each name needs a different client.')
    void run({ company: source.company, notes: source.notes, profiles: source.profiles.map(({ clientNames, ...profile }) => ({ ...profile, clients: clientNames.map(name => choices[name] === 'new' ? { title: name } : { id: choices[name] }) })) })
  }}>
    <label className="wide">Client billing file<input ref={input} type="file" accept=".json,application/json" onChange={event => read(event.target.files[0])} /></label>
    {source && <><p className="wide">Match each name to a client in the CRM, or create a new one.</p>
      <ul className="wide ci-import">{source.profiles.map(profile => <li key={profile.billTo.name}>{profile.clientNames.map(name => <label key={name}><span>{name}</span>
        <select required aria-label={'Client for ' + name} value={choices[name]} onChange={event => { setChoices(current => ({ ...current, [name]: event.target.value })); setError('') }}><option value="">Select client</option><option value="new">Create new: {name}</option>{clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>)}
        <small>Billed to {profile.billTo.name}: {profile.invoices.map(invoice => invoice.number + ', ' + amount(invoiceTotals({ ...invoice, placeOfSupply: profile.placeOfSupply }, source.company.gstin).total)).join('; ')}</small></li>)}</ul></>}
    {error && <p className="error wide" role="alert">{error}</p>}
    <Actions working={working} close={close} label="Import" />
  </form></Dialog>
}
