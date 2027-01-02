import { management } from '../../shared/workspace.js'
import { allocationLineAmount, resourceAllocations } from '../../shared/campaigns.js'
import { CampaignLinkFields } from './CampaignLinkFields.jsx'
import React, { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, Eye, EyeOff, X } from 'lucide-react'
import { sections, specialties, adminDecidesSpecialty } from '../../shared/workspace.js'
import { isSocialManager } from '../../shared/content-calendar.js'

export async function api(path, method = 'GET', body = {}) {
  let response
  let data
  try {
    response = await fetch('/api' + path, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    })
    data = await response.json()
  } catch {
    const message = method === 'GET'
      ? 'Could not reach the CRM. Check that the server is running, then retry.'
      : 'The CRM did not confirm this change. Check the record before trying again.'
    throw new Error(message)
  }
  if (!response.ok) {
    const message = response.status === 401 && !['/me', '/login'].includes(path)
      ? 'Your session ended. Sign in again before retrying this action.'
      : response.status === 404 && data.error === 'Endpoint not found.'
        ? 'This CRM server is running an older API. Restart it from the CRM folder, then try again.'
        : data.error || 'Request failed.'
    throw Object.assign(new Error(message), { status: response.status, setup: data.setup })
  }
  return data
}

export const amount = paise => new Intl.NumberFormat('en-IN', {
  currency: 'INR', style: 'currency', maximumFractionDigits: paise % 100 ? 2 : 0
}).format(paise / 100)
const workspaceDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
})
export function dateKey(value) {
  const parts = Object.fromEntries(workspaceDate.formatToParts(value).map(({ type, value }) => [type, value]))
  return parts.year + '-' + parts.month + '-' + parts.day
}
export const today = () => dateKey(new Date())
export const formatDate = value => value ? new Date(value.length === 10 ? value + 'T00:00:00+05:30' : value)
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—'
export const formatMonth = value => new Date(value + '-01T00:00:00Z')
  .toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
export const initials = name => name?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
export const nameOf = (list, id) => list?.find(item => item._id === id)?.name || 'Unassigned'
export const titleOf = (list, id) => list?.find(item => item._id === id)?.title || '—'
export const paise = value => Math.round(Number(value.replaceAll(',', '')) * 100)
export function latestFirst(a, b, field = 'createdAt') {
  return (b[field] || '').localeCompare(a[field] || '')
    || (b.createdAt || '').localeCompare(a.createdAt || '')
    || b._id.localeCompare(a._id)
}

export function RowNumber({ index }) {
  return <span className="record-row-number" aria-label={'Row ' + (index + 1)}>{index + 1}</span>
}

export const sum = list => list.reduce((total, item) => total + item.amount, 0)

const rupeeNumber = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
export function MoneyInput({ name, value, required = true, allowZero = false, max = 100_000_000_000, onAmountChange }) {
  function format(event) {
    const input = event.currentTarget
    const raw = input.value.replaceAll(',', '')
    const valid = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)
    const cents = valid ? paise(raw) : 0
    input.setCustomValidity(!input.value ? '' : !valid || (!allowZero && cents < 1)
      ? (allowZero ? 'Enter an amount with up to two decimal places.' : 'Enter a positive amount with up to two decimal places.')
      : cents > max ? 'Enter an amount up to ' + amount(max) + '.' : '')
    onAmountChange?.(valid && Number.isSafeInteger(cents) && cents <= max ? cents : null)
    if (!valid || !Number.isSafeInteger(cents)) return

    const caret = input.value.slice(0, input.selectionStart).replaceAll(',', '').length
    const [whole, fraction] = raw.split('.')
    const grouped = whole.replace(/\B(?=(?:\d{2})*\d{3}$)/g, ',')
    const formatted = fraction === undefined ? grouped : grouped + '.' + fraction
    if (formatted === input.value) return
    input.value = formatted
    let position = 0
    let characters = 0
    while (position < formatted.length && characters < caret) {
      if (formatted[position] !== ',') characters++
      position++
    }
    input.setSelectionRange(position, position)
  }
  return <input name={name} type="text" inputMode="decimal" required={required} onChange={format}
    defaultValue={value == null ? '' : rupeeNumber.format(value / 100)} />
}

const monthOptions = Array.from({ length: 12 }, (_, index) => {
  const value = String(index + 1).padStart(2, '0')
  const label = new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' })
    .format(new Date('2026-' + value + '-01T00:00:00Z'))
  return { value, label }
})

export function MonthPicker({ label, value, onChange }) {
  const [year, month] = value.split('-')
  const [draft, setDraft] = useState(null)
  const inputYear = draft?.base === value ? draft.year : year
  const validYear = /^\d{4}$/.test(inputYear) && Number(inputYear) >= 1001 && Number(inputYear) <= 9998
  const dirty = inputYear !== year
  function apply(nextMonth = month) {
    if (!validYear) return
    setDraft(null)
    const next = inputYear + '-' + nextMonth
    if (next !== value) onChange(next)
  }
  return <div className="month-picker" role="group" aria-label={label}>
    <select aria-label={label + ' name'} value={month} disabled={!validYear} onChange={event => apply(event.target.value)}>
      {monthOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    <input type="text" inputMode="numeric" maxLength={4} aria-label={label + ' year'}
      aria-invalid={!validYear || undefined} title="Enter a four-digit year from 1001 to 9998"
      value={inputYear} onFocus={event => event.currentTarget.select()}
      onChange={event => setDraft({ base: value, year: event.target.value.replace(/[^0-9]/g, '') })}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); apply() }
        if (event.key === 'Escape') setDraft(null)
      }} />
    {dirty && <button type="button" className="button secondary" disabled={!validYear} onClick={() => apply()}>Go</button>}
  </div>
}

export function Avatar({ person, source }) {
  const [failed, setFailed] = useState('')
  const src = source ?? (person?.avatarVersion ? '/api/team/' + person._id + '/avatar?v=' + person.avatarVersion : '')
  return <span className="avatar" aria-hidden="true">
    {src && src !== failed ? <img alt="" src={src} onError={() => setFailed(src)} /> : initials(person?.name) || '?'}
  </span>
}

export function Person({ team, id, fallback }) {
  const person = team?.find(item => item._id === id)
  if (!person && !fallback) return id ? 'Former or inactive team member' : '—'
  return <span className="person"><Avatar person={person || { name: fallback }} />{person?.name || fallback}</span>
}

export function Brand() {
  return <div className="brand" aria-label="Brands in House"><img className="brand-mark" src="/brands-in-house.webp" alt="" /></div>
}
export function Badge({ status }) {
  const color = {
    Production: 'orange', Editing: 'purple', 'Manager review': 'blue', Complete: 'green', Completed: 'green',
    Pending: 'orange', Approved: 'green', Declined: 'red', Rejected: 'red', Unpaid: 'orange', 'Partially paid': 'blue', Paid: 'green',
    Active: 'green', Suspended: 'orange', Overdue: 'red', Resolved: 'green',
    Connected: 'green', 'Needs reconnecting': 'red', 'Posting now': 'purple', 'Not posted': 'red', 'Please check': 'orange', Sent: 'blue', Accepted: 'green', Expired: 'orange', Invoiced: 'purple', 'Waiting for approval': 'orange', 'In review': 'orange', 'In project review': 'orange', 'Sent back': 'red', 'Changes needed': 'red', 'With accounts': 'blue', Planned: 'blue', Done: 'green', Cancelled: 'neutral', 'On hold': 'orange', Posted: 'green', 'Partly posted': 'blue', Scheduled: 'blue',
    Blocked: 'red', Assigned: 'blue', 'In progress': 'purple', 'Open blocker': 'red', 'Needs your attention': 'red'
  }[status] || 'neutral'
  return <span className={'badge ' + color}><i />{status}</span>
}
export function Empty({ title, text }) {
  return <div className="empty"><strong>{title}</strong>{text && <p>{text}</p>}</div>
}
export function Dialog({ title, close, busy = false, className, context, status, children }) {
  const titleId = useId()
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className={className} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <div className="dialog-head"><div className="dialog-heading">{context && <p>{context}</p>}
      <h2 id={titleId}>{title}</h2></div>{status && <Badge status={status} />}<button type="button" className="icon-button" aria-label="Close dialog" disabled={busy} onClick={close}><X size={20} /></button></div>
    {children}
  </dialog>
}
export function InlinePanel({ title, close, busy, children }) {
  return <section className="panel inline-panel">
    <header className="panel-head"><h1>{title}</h1><button type="button" className="button secondary" onClick={close} disabled={busy}>Back</button></header>
    {children}
  </section>
}

export function RecordForm({ section, record, defaults, team, data, close, save, inline = false }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [resourceTotal, setResourceTotal] = useState(null)
  const isAllocatedAmount = resourceTotal !== null
  const renderAmount = (key, value) => key === 'amount' && isAllocatedAmount
    ? <input readOnly value={rupeeNumber.format(resourceTotal / 100)} />
    : <MoneyInput name={key} value={value} />
  const { singular, fields } = sections[section]
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(form)
    for (const [key, , type] of fields) if (type === 'money' && typeof values[key] === 'string') values[key] = paise(values[key])
    if (values.campaignId && form.has('allocationResource')) {
      const quantities = form.getAll('allocationQuantity')
      const costs = form.getAll('allocationUnitCost')
      const saved = record?.campaignId === values.campaignId ? resourceAllocations(record) : []
      values.campaignAllocations = form.getAll('allocationResource').map((resourceId, index) => {
        const quantity = Number(quantities[index])
        const previous = saved.find(item => item.resourceId === resourceId)
        return { resourceId, quantity, amount: allocationLineAmount(quantity, paise(costs[index]), previous) }
      })
      values.amount = values.campaignAllocations.reduce((total, item) => total + item.amount, 0)
        if (values.amount <= 0 || values.amount > 100_000_000_000) {
          setError('Enter resource costs with a total between ₹0.01 and ₹1,00,00,00,000.')
          return
        }
    }
    for (const field of ['allocationResource', 'allocationQuantity', 'allocationUnitCost']) delete values[field]
    if (section === 'bills' && record) values.version = record.updatedAt
    setWorking(true)
    setError('')
    try { await save(values) } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  const Container = inline ? InlinePanel : Dialog
  return <Container className={['expenses', 'bills'].includes(section) ? 'expense-entry-dialog' : undefined} title={(record ? 'Edit ' : 'New ') + singular} close={close} busy={working}>
    <form className="form-grid" onSubmit={submit}>
      {fields.map(([key, label, type = 'text', optional]) => {
        // Managers without Accounts have no campaign budgets to link.
        if (key === 'campaign' && !data.expenses) return null
        if (key === 'campaign' || (section === 'bills' && key === 'amount')) return <React.Fragment key={key}>
          <CampaignLinkFields record={record} disabled={working} onTotalChange={setResourceTotal} />
          {key === 'amount' && <label>{isAllocatedAmount ? 'Total amount (₹)' : label}{renderAmount(key, record?.[key] ?? defaults?.[key])}</label>}
        </React.Fragment>
        const choices = {
          person: team.filter(person => person.active),
          manager: team.filter(person => person.active && management(person)),
          client: data.clients, vendor: data.vendors
        }[type]
        const value = record?.[key] ?? defaults?.[key]
        const wide = key === 'title' || type === 'textarea'
        return <label key={key} className={wide ? 'wide' : ''}>{key === 'amount' && isAllocatedAmount ? 'Total amount (₹)' : label}{optional && <small>Optional</small>}
          {choices ? <select name={key} required={!optional} defaultValue={value || ''}>
            <option value="">{optional ? 'None' : 'Select ' + label.toLowerCase()}</option>
            {value && !choices.some(option => option._id === value) && <option disabled value={value}>Inactive selection — choose a replacement</option>}
            {choices.map(option => <option key={option._id} value={option._id}>{option.name || option.title}{option.specialty ? ' · ' + option.specialty : ''}</option>)}
          </select> : type === 'textarea' ? <textarea name={key} defaultValue={value} rows={4} required={!optional} maxLength={4000} />
            : type === 'money' ? renderAmount(key, value)
            : <input name={key} required={!optional} type={type}
              maxLength={type === 'email' ? 254 : 160}
              defaultValue={value ?? (type === 'date' && section === 'expenses' ? today() : '')} />}
        </label>
      })}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>{working ? 'Saving…' : 'Save ' + singular}</button></div>
    </form>
  </Container>
}
export function Auth({ onLogin }) {
  const [joining, setJoining] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const passwordId = useId()
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    setShowPassword(false)
    setWorking(true)
    setError('')
    try {
      onLogin(await api(joining ? '/register' : '/login', 'POST', form))
    } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  return <main className="auth-layout">
    <section className="auth-brand">
      <Brand />
      <div><span className="auth-overline">AGENCY WORKSPACE</span><h1>Good work.<br /><em>Built in house.</em></h1>
        <p>Projects, people and agency operations in one place.</p></div>
      <span>Brands in House</span>
    </section>
    <section className="auth-panel">
      <form key={joining} className="auth-form" onSubmit={submit}>
        <h2>{joining ? 'Join the workspace' : 'Welcome back'}</h2>
        <p>{joining ? 'Create an account to start using the workspace.' : 'Sign in to your Brands in House workspace.'}</p>
        {joining && <label>Full name<input name="name" required autoComplete="name" minLength={2} maxLength={80} /></label>}
        {joining ? <label>Work email<input name="email" type="email" placeholder="you@company.com" required autoComplete="email" /></label>
          : <label>Username or email<input name="email" type="text" required maxLength={254} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck="false" /></label>}
        <div className="grid gap-[5px]">
          <label htmlFor={passwordId}>Password</label>
          <div className="relative">
            <input id={passwordId} name="password" type={showPassword ? 'text' : 'password'} className="w-full"
              style={{ paddingRight: '3rem' }} placeholder={joining ? 'Choose a password' : 'Your password'} required
              autoComplete={joining ? 'new-password' : 'current-password'} />
            <button type="button" className="icon-button absolute right-1 top-1/2 -translate-y-1/2 text-[#766862]"
              aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword(visible => !visible)}>
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {joining && <label>Specialty<select name="specialty" defaultValue={adminDecidesSpecialty}>{specialties.filter(value => !isSocialManager(value)).map(value => <option key={value}>{value}</option>)}</select></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary" disabled={working}>{working ? 'Please wait…' : joining ? 'Create account' : 'Sign in'}<ArrowUpRight size={17} /></button>
        <button type="button" className="text-button" onClick={() => { setJoining(!joining); setShowPassword(false); setError('') }}>{joining ? 'Back to sign in' : 'New here? Create an account'}</button>
      </form>
    </section>
  </main>
}
