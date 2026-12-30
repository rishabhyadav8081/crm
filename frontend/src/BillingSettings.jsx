import React, { useCallback, useEffect, useState } from 'react'
import { FileUp, Pencil, Plus } from 'lucide-react'
import { invoiceTotals, termsLabel } from '../../shared/client-billing.js'
import { ImportDialog, ProfileForm, SettingsForm } from './ClientBillingForms.jsx'
import { amount, api, Empty } from './ui.jsx'
import './client-portal.css'

// Everything that is printed on bills: our own details, and the company and amount for each client.
export function BillingSettings() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState(null)
  const load = useCallback(async () => { try { setData(await api('/client-invoices')); setError('') } catch (problem) { setError(problem.message) } }, [])
  useEffect(() => { void load() }, [load])
  const open = value => { setNotice(''); setDialog(value) }
  const close = () => setDialog(null)
  async function finish(message) { await load(); setDialog(null); setNotice(message); window.scrollTo(0, 0) }
  async function send(method, suffix, body, message) { await api('/client-billing' + suffix, method, body); await finish(message) }
  const clients = data?.clients || [], profiles = data?.profiles || []
  const nameOf = id => clients.find(value => value._id === id)?.title || 'Deleted client'
  const totalsOf = value => invoiceTotals(value, data.settings.company.gstin)
  const monthly = profiles.filter(value => value.monthly).map(totalsOf)
  const missing = clients.filter(client => !profiles.some(value => value.clients.includes(client._id)))
  const profile = profiles.find(value => value._id === dialog?.profile)
  const company = data?.settings.company
  const facts = company ? [['Company name', company.name], ['GSTIN', company.gstin], ['Email', company.email], ['Website', company.website], ['Address', company.address], ['Bank details and notes', data.settings.notes], ['Quotation terms', data.settings.quotationNotes]] : []
  return <>
    <div className="page-head"><div><h1>Billing settings</h1><p>Change what is printed on your invoices and quotations. Ones already created stay as they were.</p></div></div>
    {error && <div className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Retry</button></div>}
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {!data ? !error && <section className="panel"><div className="empty" role="status">Loading billing settings…</div></section> : <>
      <section className="panel"><div className="cp-section"><h2>Organisation</h2><button type="button" className="button secondary" aria-label="Edit organisation details" onClick={() => open({ settings: true })}><Pencil size={15} />Edit</button></div>
        <dl className="cp-facts ci-organisation">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Not added'}</dd></div>)}</dl></section>
      <section className="panel"><div className="cp-section"><h2>Clients</h2><div className="ci-actions">
        <button type="button" className="button secondary" onClick={() => open({ importing: true })}><FileUp size={16} />Import</button>
        <button type="button" className="button primary" onClick={() => open({ profileForm: true })}><Plus size={16} />Add client billing</button></div></div>
        {profiles.length > 0 && <p className="ci-monthly-note">Monthly billing <strong>{amount(monthly.reduce((sum, value) => sum + value.total, 0))}</strong>, or {amount(monthly.reduce((sum, value) => sum + value.subTotal - value.discount, 0))} before GST</p>}
        {profiles.length + missing.length > 0 ? <ul className="cp-list">{profiles.map(value => <li key={value._id}><button type="button" onClick={() => open({ profileForm: true, profile: value._id })}>
          <span className="cp-main"><strong>{value.clients.map(nameOf).join(', ')}</strong><small>Billed to {value.billTo.name}{value.billTo.gstin && ' · GSTIN ' + value.billTo.gstin} · {termsLabel(value.termsDays)}</small></span>
          <span className="cp-amount"><strong>{amount(totalsOf(value).total)}</strong><small>{value.monthly ? 'every month' : 'when needed'}{value.taxRate > 0 && ', with GST'}</small></span><Pencil size={16} aria-hidden="true" /></button></li>)}
          {missing.map(client => <li key={client._id}><button type="button" onClick={() => open({ profileForm: true, client })}><span className="cp-main"><strong>{client.title}</strong><small>No billing details yet</small></span>
            <span className="ci-add"><Plus size={15} aria-hidden="true" />Add details</span></button></li>)}</ul>
          : <Empty title="No clients yet" text="Add clients on the Clients page, or import your billing details." />}</section></>}
    {dialog?.settings && <SettingsForm settings={data.settings} close={close} save={values => send('PUT', '/settings', values, 'Organisation details saved. New invoices will use them.')} />}
    {dialog?.profileForm && (!dialog.profile || profile) && <ProfileForm profile={profile} client={dialog.client} data={data} close={close}
      save={values => profile ? send('PATCH', '/profiles/' + profile._id, { ...values, version: profile.updatedAt }, 'Client billing updated. New invoices will use it.') : send('POST', '/profiles', values, 'Client billing saved.')}
      remove={profile && (() => send('DELETE', '/profiles/' + profile._id, { version: profile.updatedAt }, 'Client billing deleted. Invoices already created are kept.'))} />}
    {dialog?.importing && <ImportDialog clients={clients} close={close}
      save={async values => { const result = await api('/client-billing/import', 'POST', values); await finish('Imported ' + result.invoices + ' invoices and billing details for ' + result.profiles + ' companies.' + (result.skipped ? ' ' + result.skipped + ' already existed and were left as they are.' : '')) }} />}
  </>
}
