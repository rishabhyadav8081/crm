import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileText, KeyRound, MessageCircle, Pencil, Plus, Printer, Share2, Trash2, Upload } from 'lucide-react'
import { accountsAccess, billBalance, billStatus, management } from '../../shared/workspace.js'
import { dayLabel, nextBill } from '../../shared/clients.js'
import { invoiceTotals, termsLabel } from '../../shared/client-billing.js'
import { autoPlatforms } from '../../shared/social.js'
import { CopyButton, signIn } from './AddTeam.jsx'
import { ProfileForm, whatsappLink } from './ClientBillingForms.jsx'
import { ClientProfiles } from './SocialAccounts.jsx'
import { uploadContentFile } from './content-upload.js'
import { FixedWork } from './WorkReport.jsx'
import { amount, api, Badge, Dialog, Empty, formatDate, today } from './ui.jsx'
import './people.css'
import './client-portal.css'
import './social.css'
import './work.css'
import './client-page.css'

// New usernames and passwords, shown once.
function LoginResult({ logins, close }) {
  const all = logins.map(signIn).join('\n\n')
  function download() {
    const url = URL.createObjectURL(new Blob([logins.map(person => person.name + '\n' + signIn(person)).join('\n\n----------\n\n')], { type: 'text/plain' }))
    Object.assign(document.createElement('a'), { href: url, download: 'client-logins.txt' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <Dialog title={logins.length === 1 ? 'The login is ready' : logins.length + ' logins are ready'} close={close} className="team-dialog"><div className="detail-body team-result">
    <p><strong>Save these now.</strong> The CRM cannot show the passwords again after you close this.</p>
    <ul>{logins.map(person => { const whatsapp = whatsappLink(person.phone, signIn(person)); return <li key={person.username}><div><strong>{person.name}</strong><span>{person.username}</span><code>{person.password}</code></div>
      <div className="cl-share">{whatsapp && <a className="button secondary" href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} />WhatsApp</a>}<CopyButton text={signIn(person)} label="Copy" /></div></li> })}</ul>
    <div className="dialog-actions">{logins.length > 1 && <CopyButton text={all} label="Copy all" />}<button type="button" className="button secondary" onClick={download}><Download size={15} />Download</button><button type="button" className="button primary" onClick={close}>Done</button></div>
  </div></Dialog>
}
function CreateLogins({ clients, close, saved }) {
  const [skipped, setSkipped] = useState([])
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const chosen = clients.filter(client => !skipped.includes(client._id))
  async function submit(event) {
    event.preventDefault()
    setWorking(true); setError('')
    try { await saved(await api('/client-logins', 'POST', { clients: chosen.map(client => client._id) })) } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title="Create client logins" close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={submit}>
    <p className="wide">The CRM makes a username and password for each client. They can then see their calendar, media, tasks, bills and contract.</p>
    <ul className="wide ci-monthly">{clients.map(client => <li key={client._id}><label><input type="checkbox" checked={!skipped.includes(client._id)} onChange={event => setSkipped(current => event.target.checked ? current.filter(id => id !== client._id) : [...current, client._id])} /><span className="cp-main"><strong>{client.title}</strong><small>{client.phone || 'No phone number yet'}</small></span></label></li>)}</ul>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working || !chosen.length}>{working ? 'Creating…' : chosen.length === 1 ? 'Create 1 login' : 'Create ' + chosen.length + ' logins'}</button></div>
  </form></Dialog>
}
function DetailsForm({ client, close, save }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    setWorking(true); setError('')
    try { await save(Object.fromEntries(new FormData(event.currentTarget))) } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={client ? 'Edit details' : 'Add client'} close={close} busy={working}><form className="form-grid" onSubmit={submit}>
    <label className="wide">Company name<input name="title" required maxLength={160} defaultValue={client?.title} /></label>
    <label className="wide">Contact person<input name="contact" required={!client} maxLength={160} defaultValue={client?.contact} /></label>
    <label>Phone<small>Used for WhatsApp</small><input name="phone" type="tel" maxLength={160} defaultValue={client?.phone} /></label>
    <label>Email<small>Gets payment reminders</small><input name="email" type="email" maxLength={254} defaultValue={client?.email} /></label>
    <label className="wide">Notes<textarea name="notes" rows={4} maxLength={4000} defaultValue={client?.notes} /></label>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : 'Save'}</button></div>
  </form></Dialog>
}

// ---- Accounts: who is billed, how much, and on which day. Only for admins and Accounts.
function Billing({ client, notify }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const load = useCallback(() => api('/client-invoices').then(value => { setData(value); setError('') }).catch(problem => setError(problem.message)), [])
  useEffect(() => { void load() }, [load])
  if (!data) return error ? <p className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Retry</button></p> : <p role="status">Loading…</p>
  const profile = data.profiles.find(entry => entry.clients.includes(client._id)), group = profile?.clients || [client._id]
  const invoices = data.invoices.filter(invoice => group.includes(invoice.client)), due = invoices.reduce((sum, invoice) => sum + billBalance(invoice), 0)
  const totals = profile && invoiceTotals(profile, data.settings.company.gstin), next = nextBill(profile, today())
  const others = group.filter(id => id !== client._id).map(id => data.clients.find(entry => entry._id === id)?.title).filter(Boolean)
  async function save(values) {
    await api('/client-billing/profiles' + (profile ? '/' + profile._id : ''), profile ? 'PATCH' : 'POST', { ...values, ...(profile ? { version: profile.updatedAt } : {}) })
    await load(); setEditing(false); notify('Accounts details saved. New bills will use them.')
  }
  return <>
    {error && <p className="error" role="alert">{error}</p>}
    {profile?.autoProblem && <p className="error" role="alert">The automatic bill was not created: {profile.autoProblem}</p>}
    <dl className="wb-numbers"><div><dt>{profile?.monthly ? 'Every month' : 'Usual bill'}</dt><dd>{totals ? amount(totals.total) : 'Not set'}</dd></div><div><dt>Next automatic bill</dt><dd>{next ? formatDate(next) : 'Off'}</dd></div><div><dt>To receive now</dt><dd className={invoices.some(invoice => billStatus(invoice, today()) === 'Overdue') ? 'overdue' : ''}>{amount(due)}</dd></div></dl>
    <section className="panel"><div className="panel-head"><div><h2>Billing details</h2>{others.length > 0 && <p>Billed together with {others.join(', ')}.</p>}</div><button type="button" className={'button ' + (profile ? 'secondary' : 'primary')} onClick={() => setEditing(true)}>{profile ? <><Pencil size={15} />Edit</> : <><Plus size={16} />Add billing details</>}</button></div>
      {profile ? <dl className="cp-facts cl-facts">{[['Billed to', profile.billTo.name], ['GSTIN', profile.billTo.gstin], ['Address', profile.billTo.address], ['Bill date', profile.auto && profile.monthly ? dayLabel(profile.billDay) + (profile.billDay === 31 ? '' : ' of every month') + ', automatic' : profile.monthly ? 'Created by hand every month' : 'When needed'], ['Payment terms', termsLabel(profile.termsDays)], ['GST', profile.taxRate ? profile.taxRate + '%' : 'No GST'], ['Items', profile.items.map(item => item.description + ': ' + amount(Math.round(item.quantity * item.rate))).join('\n')]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Not added'}</dd></div>)}</dl>
        : <Empty title="No billing details yet" text="Add the company, GST, amount and bill date. The CRM can then bill this client by itself." />}</section>
    <section className="panel"><div className="panel-head"><h2>Bills</h2><a className="text-button" href="#client-invoices">All invoices</a></div>
      {invoices.length ? <ul className="po-list">{invoices.slice(0, 24).map(invoice => <li key={invoice._id}><div><strong>{invoice.number}</strong><span>{formatDate(invoice.invoiceDate)}, due {formatDate(invoice.date)}</span></div><strong className="po-amount">{amount(invoice.amount)}</strong><Badge status={billStatus(invoice, today())} />
        <a className="icon-button" href={'/api/client-invoices/' + invoice._id + '/pdf'} target="_blank" rel="noopener noreferrer" aria-label={'Print invoice ' + invoice.number} title="Print or save PDF"><Printer size={16} /></a></li>)}</ul> : <Empty title="No bills yet" />}</section>
    {editing && <ProfileForm profile={profile} client={client} data={data} close={() => setEditing(false)} save={save} />}
  </>
}

// ---- The signed contract. An admin changes it, Accounts reads it and the client sees the newest file.
function Contract({ client, contract, admin, reload, notify }) {
  const [settings, setSettings] = useState(null)
  const [progress, setProgress] = useState(null)
  const [failed, setFailed] = useState(null)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState('')
  const input = useRef(null), controller = useRef(null)
  const path = '/client-files/' + client._id
  useEffect(() => { if (admin) api('/handoff-drive').then(setSettings).catch(() => setSettings({ enabled: false })); return () => controller.current?.abort() }, [admin])
  async function send(file, session) {
    if (!file) return
    const abort = new AbortController()
    controller.current = abort
    setError(''); setFailed(null); setProgress({ name: file.name, percent: 0 })
    try {
      await uploadContentFile({ target: path, file, session, chunkSize: settings.chunkSize, signal: abort.signal, onSession: value => { session = value }, onProgress: value => setProgress({ name: file.name, ...value }) })
      await reload(); notify('The contract is saved. ' + client.title + ' can see it in their portal.')
    } catch (problem) { if (!abort.signal.aborted) { setError(problem.message); setFailed({ file, session: problem.status === 404 ? undefined : session }) } }
    finally { if (!abort.signal.aborted) setProgress(null) }
  }
  async function saveDates(event) {
    event.preventDefault()
    try { await api(path, 'PUT', Object.fromEntries(new FormData(event.currentTarget))); await reload(); setError(''); notify('Contract dates saved.') } catch (problem) { setError(problem.message) }
  }
  async function remove(file) { try { await api(path + '/' + file, 'DELETE'); setRemoving(''); await reload() } catch (problem) { setError(problem.message) } }
  const [current, ...older] = contract.files
  const row = file => <li key={file._id}><FileText size={20} aria-hidden="true" /><div><strong>{file.name}</strong><span>Added {formatDate(file.at)} by {file.byName}</span></div>
    <div className="po-actions">{/\.(pdf|jpe?g|png)$/i.test(file.name) && <a className="button secondary" href={'/api' + path + '/' + file._id + '/view'} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Open</a>}<a className="button secondary" href={'/api' + path + '/' + file._id} download><Download size={15} />Download</a>
      {admin && (removing === file._id ? <button type="button" className="button project-delete-confirm" onClick={() => remove(file._id)}>Confirm</button> : <button type="button" className="icon-button" aria-label={'Remove ' + file.name} onClick={() => setRemoving(file._id)}><Trash2 size={16} /></button>)}</div></li>
  return <section className="panel"><div className="panel-head"><div><h2>Contract (MoU)</h2><p>{admin ? 'The client sees the newest file. Managers cannot open this.' : 'Only an admin can change it.'}</p></div>
    {admin && <><input ref={input} type="file" hidden accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" onChange={event => { void send(event.target.files[0]); event.target.value = '' }} /><button type="button" className="button primary" disabled={!settings?.enabled || Boolean(progress)} onClick={() => input.current.click()}><Upload size={16} />{current ? 'Upload a new version' : 'Upload contract'}</button></>}</div>
    {settings?.enabled === false && <p className="error" role="alert">Google Drive is not connected, so a contract cannot be uploaded.</p>}
    {progress && <p className="cl-pad" role="status">Uploading {progress.name}: {progress.percent || 0}%. Keep this page open.</p>}
    {error && <p className="error" role="alert">{error} {failed && <button type="button" className="text-button" onClick={() => send(failed.file, failed.session)}>Retry</button>}</p>}
    {current ? <ul className="po-list cl-files">{row(current)}</ul> : !progress && <Empty title="No contract yet" text={admin ? 'Upload the signed MoU as a PDF, Word file or picture.' : 'An admin has not uploaded it yet.'} />}
    {admin ? <form className="cl-dates" key={contract.start + contract.end} onSubmit={saveDates}><label>Starts<input type="date" name="start" defaultValue={contract.start} /></label><label>Ends<input type="date" name="end" defaultValue={contract.end} /></label><button className="button secondary">Save dates</button></form>
      : (contract.start || contract.end) && <p className="cl-pad">{contract.start && 'From ' + formatDate(contract.start)} {contract.end && 'until ' + formatDate(contract.end)}</p>}
    {older.length > 0 && <details className="cl-older"><summary>Older versions ({older.length})</summary><ul className="po-list cl-files">{older.map(row)}</ul></details>}</section>
}

function Social({ client, notify }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const load = useCallback(() => api('/social').then(value => { setData(value); setError('') }).catch(problem => setError(problem.message)), [])
  useEffect(() => { void load() }, [load])
  const profiles = data?.profiles[client._id] || {}
  return <section className="panel"><div className="panel-head"><div><h2>Social profiles</h2><p>The calendar posts to these accounts.</p></div><button type="button" className="button primary" disabled={!data} onClick={() => setEditing(true)}><Share2 size={16} />Change or connect</button></div>
    {error && <p className="error" role="alert">{error}</p>}
    {data ? <ul className="po-list">{autoPlatforms.map(platform => { const account = data.accounts.find(entry => entry._id === profiles[platform]?.account), link = account?.url || profiles[platform]?.link; return <li key={platform}><div><strong>{platform}</strong><span>{account ? account.name + (account.handle ? ' · @' + account.handle : '') : link || 'Not added'}</span></div>
      {link && <a className="icon-button" href={link} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + platform}><ExternalLink size={16} /></a>}<Badge status={account ? account.problem ? 'Needs reconnecting' : 'Connected' : link ? 'Link only' : 'Not added'} /></li> })}</ul> : !error && <p className="cl-pad" role="status">Loading…</p>}
    {editing && <ClientProfiles client={client} close={() => setEditing(false)} saved={async () => { await load(); setEditing(false); notify('Social profiles saved.') }} />}</section>
}

function ClientDetail({ id, tab, user, team, go, reload }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState(null)
  const [working, setWorking] = useState(false)
  const admin = user.role === 'admin', manage = management(user), accounts = accountsAccess(user)
  const load = useCallback(() => api('/client-profiles/' + id).then(value => { setData(value); setError('') }).catch(problem => setError(problem.message)), [id])
  useEffect(() => { void load() }, [load])
  const tabs = [['details', 'Details & login'], ...(accounts ? [['accounts', 'Accounts']] : []), ['content', 'Monthly content'], ...(manage ? [['social', 'Social profiles']] : []), ...(accounts ? [['contract', 'Contract']] : [])]
  const shown = tabs.some(([key]) => key === tab) ? tab : 'details'
  const back = <button type="button" className="text-button cl-back" onClick={() => go('clients')}><ChevronLeft size={16} />All clients</button>
  if (!data) return <>{back}{error ? <p className="error" role="alert">{error}</p> : <p role="status">Loading client…</p>}</>
  const { client, logins, plans } = data
  const notify = text => { setNotice(text); window.scrollTo(0, 0) }
  async function reset(login) {
    setWorking(true)
    try { setDialog({ logins: [await api('/client-logins/' + login._id + '/password', 'POST')] }); await load() } catch (problem) { setError(problem.message) } finally { setWorking(false) }
  }
  async function remove() {
    try { await api('/records/clients/' + id, 'DELETE', { version: client.updatedAt }); await reload(); go('clients') } catch (problem) { setDialog(null); setError(problem.message) }
  }
  return <>{back}
    <div className="page-head"><div><h1>{client.title}</h1><p>{[client.contact, client.phone].filter(Boolean).join(' · ') || 'Everything about this client is managed here.'}</p></div></div>
    <div className="people-tabs wb-tabs" role="group" aria-label="Section">{tabs.map(([key, label]) => <button type="button" key={key} aria-pressed={shown === key} onClick={() => { setNotice(''); setError(''); go('clients/' + id + '/' + key) }}>{label}</button>)}</div>
    {error && <p className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Refresh</button></p>}
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {shown === 'details' && <><section className="panel"><div className="panel-head"><h2>Details</h2><button type="button" className="button secondary" onClick={() => setDialog({ edit: true })}><Pencil size={15} />Edit</button></div>
      <dl className="cp-facts cl-facts">{[['Company', client.title], ['Contact person', client.contact], ['Phone', client.phone], ['Email', client.email], ['Notes', client.notes]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Not added'}</dd></div>)}</dl></section>
      <section className="panel"><div className="panel-head"><div><h2>Portal login</h2><p>The client uses this to see their calendar, media, tasks, bills and contract.</p></div>{admin && !logins.length && <button type="button" className="button primary" onClick={() => setDialog({ create: true })}><KeyRound size={16} />Create login</button>}</div>
        {logins.length ? <ul className="po-list">{logins.map(login => <li key={login._id}><div><strong>{login.login}</strong><span>{login.name}</span></div><Badge status={login.active ? 'Active' : 'Switched off'} />{admin && <button type="button" className="button secondary" disabled={working} onClick={() => setDialog({ reset: login })}><KeyRound size={15} />New password</button>}</li>)}</ul>
          : <Empty title="No login yet" text={admin ? '' : 'An admin can create it.'} />}</section>
      {admin && <div className="cl-remove"><button type="button" className="text-button" onClick={() => setDialog({ remove: true })}><Trash2 size={15} />Delete client</button></div>}</>}
    {shown === 'accounts' && <Billing client={client} notify={notify} />}
    {shown === 'content' && <FixedWork client={client} clients={[client]} team={team} plans={manage ? undefined : plans} reload={load} />}
    {shown === 'social' && <Social client={client} notify={notify} />}
    {shown === 'contract' && <Contract client={client} contract={data.contract} admin={admin} reload={load} notify={notify} />}
    {dialog?.edit && <DetailsForm client={client} close={() => setDialog(null)} save={async values => { await api('/client-profiles/' + id, 'PATCH', { ...values, version: client.updatedAt }); await Promise.all([load(), reload()]); setDialog(null); notify('Details saved.') }} />}
    {dialog?.create && <CreateLogins clients={[client]} close={() => setDialog(null)} saved={async made => { await load(); setDialog({ logins: made }) }} />}
    {dialog?.logins && <LoginResult logins={dialog.logins} close={() => setDialog(null)} />}
    {dialog?.reset && <Dialog title="Make a new password?" close={() => setDialog(null)} busy={working}><div className="detail-body"><p>{client.title} will be signed out, and the old password stops working.</p><div className="dialog-actions"><button type="button" className="button secondary" disabled={working} onClick={() => setDialog(null)}>Cancel</button><button type="button" className="button primary" disabled={working} onClick={() => reset(dialog.reset)}>Make new password</button></div></div></Dialog>}
    {dialog?.remove && <Dialog title={'Delete ' + client.title + '?'} close={() => setDialog(null)}><div className="detail-body"><p>This removes the client, their monthly content plan and the contract list. It cannot be undone.</p><div className="dialog-actions"><button type="button" className="button secondary" onClick={() => setDialog(null)}>Keep</button><button type="button" className="button project-delete-confirm" onClick={remove}>Delete permanently</button></div></div></Dialog>}
  </>
}

// Every client on one page. Opening one shows all its settings together.
export function Clients({ user, team, id, tab, go, reload }) {
  const [clients, setClients] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState(null)
  const load = useCallback(() => api('/client-profiles').then(value => { setClients(value); setError('') }).catch(problem => setError(problem.message)), [])
  useEffect(() => { if (!id) void load() }, [load, id])
  if (id) return <ClientDetail key={id} id={id} tab={tab} user={user} team={team} go={go} reload={reload} />
  const admin = user.role === 'admin', manage = management(user), accounts = accountsAccess(user)
  const missing = (clients || []).filter(client => !client.logins.length)
  const visible = (clients || []).filter(client => (client.title + ' ' + (client.contact || '')).toLowerCase().includes(query.trim().toLowerCase()))
  const marks = client => [[client.logins.length > 0, 'Login'], ...(accounts ? [[client.money.billing, 'Billing'], [client.contract, 'Contract']] : []), [client.monthly > 0, 'Monthly content'], [client.social > 0, 'Social']]
  return <>
    <div className="page-head"><div><h1>Clients</h1><p>Open a client to manage everything about them on one page.</p></div><div className="ci-actions">
      {admin && missing.length > 0 && <button type="button" className="button secondary" onClick={() => setDialog({ create: true })}><KeyRound size={16} />Create {missing.length} {missing.length === 1 ? 'login' : 'logins'}</button>}
      {manage && <button type="button" className="button primary" onClick={() => setDialog({ add: true })}><Plus size={17} />Add client</button>}</div></div>
    {error && <p className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Retry</button></p>}
    {!clients ? !error && <p role="status">Loading clients…</p> : clients.length ? <section className="panel"><div className="toolbar"><input type="search" aria-label="Search clients" placeholder="Search clients" value={query} onChange={event => setQuery(event.target.value)} /></div>
      {visible.length ? <ul className="cp-list cl-list">{visible.map(client => <li key={client._id}><button type="button" onClick={() => go('clients/' + client._id)}>
        <span className="cp-main"><strong>{client.title}</strong><small>{[client.contact, client.phone].filter(Boolean).join(' · ') || 'No contact yet'}</small>
          <span className="cl-marks">{marks(client).map(([ready, label]) => <i key={label} className={ready ? 'cl-ready' : ''}>{ready ? label : 'No ' + label.toLowerCase()}</i>)}</span></span>
        {accounts && <span className="cp-amount"><strong>{client.money.amount ? amount(client.money.amount) : ''}</strong><small className={client.money.overdue ? 'overdue' : ''}>{client.money.due ? amount(client.money.due) + ' due' : client.money.next ? 'Next bill ' + formatDate(client.money.next) : ''}</small></span>}<ChevronRight size={17} aria-hidden="true" /></button></li>)}</ul> : <Empty title="No matching client" />}</section>
      : <section className="panel"><Empty title="No clients yet" /></section>}
    {dialog?.add && <DetailsForm close={() => setDialog(null)} save={async values => { const saved = await api('/records/clients', 'POST', values); await reload(); setDialog(null); go('clients/' + saved._id) }} />}
    {dialog?.create && <CreateLogins clients={missing} close={() => setDialog(null)} saved={async made => { await load(); setDialog({ logins: made }) }} />}
    {dialog?.logins && <LoginResult logins={dialog.logins} close={() => setDialog(null)} />}
  </>
}
