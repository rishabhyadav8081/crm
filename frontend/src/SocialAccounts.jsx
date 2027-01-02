import React, { useCallback, useEffect, useState } from 'react'
import { Check, Copy, KeyRound, Link2, MessageCircle, Plug, Send, Trash2 } from 'lucide-react'
import { autoPlatforms, profileLink, providerOf, providers } from '../../shared/social.js'
import { api, Badge, Dialog, Empty } from './ui.jsx'
import { DrivePanel } from './DriveConnection.jsx'
import './social.css'

const nameOf = account => account.handle ? '@' + account.handle : account.name
const connect = (provider, client) => { location.href = '/api/social/connect/' + provider + (client ? '?client=' + client : '') }

// A private link for the client's own phone. They approve on Google's page and the channel is matched to them.
function ClientLink({ client, platform }) {
  const [link, setLink] = useState(null)
  const [working, setWorking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  async function create() {
    setWorking(true)
    setError('')
    setCopied(false)
    try { setLink(await api('/social/clients/' + client._id + '/invites', 'POST', { platform })) } catch (problem) { setError(problem.message) } finally { setWorking(false) }
  }
  const facebook = platform === 'Facebook'
  const message = link && 'Hello, please connect the ' + (facebook ? 'Facebook Page and Instagram account' : 'YouTube channel') + ' of ' + client.title + ' with Brands in House. Open this link and sign in with the ' + (facebook ? 'Facebook profile that has full control of the Page' : 'Google account that owns the channel') + ': ' + link.url
  return <div className="sp-link"><button type="button" className="text-button" disabled={working} onClick={create}><Send size={14} />{working ? 'Creating link…' : link ? 'Create a new link' : facebook ? 'Send a link for Facebook and Instagram' : 'Send a link to the client'}</button>
    {link && <><input readOnly aria-label={platform + ' link for ' + client.title} value={link.url} onFocus={event => event.target.select()} />
      <div className="sp-link-actions"><button type="button" className="button secondary" onClick={() => navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => setError('Copy the link by hand.'))}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy link'}</button>
        <a className="button secondary" href={'https://wa.me/?text=' + encodeURIComponent(message)} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} />WhatsApp</a></div>
      <small>Works once, for 7 days. Send it only to the owner{facebook ? ' of the Page' : ' of the channel'}. A new link stops the older one.</small></>}
    {error && <p className="sp-error" role="alert">{error}</p>}</div>
}

// The five profiles of one client. The calendar always posts to the accounts chosen here.
export function ClientProfiles({ client, close, saved }) {
  const [data, setData] = useState(null)
  const [values, setValues] = useState({})
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    api('/social').then(result => {
      setData(result)
      setValues(Object.fromEntries(autoPlatforms.map(platform => [platform, { link: result.profiles[client._id]?.[platform]?.link || '', account: result.profiles[client._id]?.[platform]?.account || '' }])))
    }).catch(problem => setError(problem.message))
  }, [client._id])
  const change = (platform, next) => { setError(''); setValues(current => ({ ...current, [platform]: { ...current[platform], ...next } })) }
  async function submit(event) {
    event.preventDefault()
    setWorking(true)
    setError('')
    try { await api('/social/clients/' + client._id, 'PUT', { profiles: values }); await saved('Social profiles of ' + client.title + ' were saved. The calendar uses them from now on.') }
    catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title="Social profiles" context={client.title} close={close} busy={working} className="cc-dialog sp-dialog"><form className="form-grid" onSubmit={submit}>
    {!data ? !error && <p className="wide" role="status">Loading…</p> : <ul className="wide sp-profiles">{autoPlatforms.map(platform => {
      const provider = providerOf(platform), options = data.accounts.filter(account => account.platform === platform), value = values[platform], account = options.find(entry => entry._id === value.account)
      return <li key={platform}><div className="sp-profile-head"><strong>{platform}</strong><Badge status={account ? account.problem ? 'Needs reconnecting' : 'Connected' : value.link ? 'Link only' : 'Not added'} /></div>
        <label>Profile link{platform !== 'LinkedIn' && ' or username'}<input value={value.link} maxLength={300} placeholder={account?.url || ''} aria-invalid={profileLink(platform, value.link) === null || undefined} onChange={event => change(platform, { link: event.target.value })} /></label>
        <label>Post from<select value={value.account} onChange={event => { const next = options.find(entry => entry._id === event.target.value); change(platform, { account: event.target.value, ...(next ? { link: next.url } : {}) }) }}>
          <option value="">{options.length ? 'Not connected, post by hand' : 'No ' + platform + ' account is connected'}</option>
          {options.map(entry => <option key={entry._id} value={entry._id} disabled={Boolean(entry.client) && entry.client !== client._id}>{entry.name}{entry.handle && ' (@' + entry.handle + ')'}{entry.client && entry.client !== client._id ? ', used by ' + (data.clients.find(item => item._id === entry.client)?.title || 'another client') : ''}</option>)}</select></label>
        {account?.problem && <p className="sp-error">{account.problem}</p>}
        <button type="button" className="text-button" disabled={!data.apps[provider].ready} onClick={() => connect(provider, client._id)}><Plug size={14} />{!data.apps[provider].ready ? 'An admin must set up ' + providers[provider].label + ' first' : account ? 'Connect again' : 'Connect a new account'}</button>
        {['YouTube', 'Facebook'].includes(platform) && data.apps[provider].ready && !data.apps[provider].shared && <ClientLink client={client} platform={platform} />}</li> })}</ul>}
    {data && <p className="wide sp-hint">Save before connecting a new account, so your changes are kept.</p>}
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working || !data}>{working ? 'Saving…' : 'Save profiles'}</button></div>
  </form></Dialog>
}

const steps = {
  meta: ['Open your app in Meta for Developers. For BIH Cliping, open the app you already made.', 'In Facebook Login for Business > Settings, add the address below to Valid OAuth Redirect URIs.', 'Copy the App ID and App secret from App settings > Basic, and the configuration ID from Configurations.', 'Every Instagram account must be a professional account linked to its Facebook Page.'],
  google: ['In Google Cloud, open your project and turn on YouTube Data API v3.', 'In Google Auth Platform > Clients, open your web client and add the address below to Authorised redirect URIs.', 'Copy its Client ID and secret. Leave both empty only if you want to use the Google app that uploads to Drive.', 'Until Google approves the app in its YouTube audit, uploaded videos stay private.'],
  linkedin: ['Create an app at developer.linkedin.com and link it to your company Page.', 'Under Products, request the Community Management API. LinkedIn reviews this.', 'Under Auth, add the address below as an authorised redirect URL, then copy the Client ID and secret.'],
  x: ['Create an app at console.x.com and add credits. X charges for every post.', 'Turn on OAuth 2.0 as a web app with read and write access, and add the address below as the callback.', 'Copy the OAuth 2.0 Client ID and Client Secret.']
}
function AppForm({ provider, app, close, saved }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const { clientId, secret, configId = '' } = Object.fromEntries(new FormData(event.currentTarget))
    if (provider === 'google' && app.shared && !clientId && !secret) return close()
    setWorking(true)
    setError('')
    try { await api('/social/apps/' + provider, 'PUT', { clientId, secret, configId }); await saved(providers[provider].label + ' is set up. You can connect accounts now.') } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={'Set up ' + providers[provider].label} close={close} busy={working} className="cc-dialog"><form className="form-grid" onSubmit={submit} autoComplete="off">
    <ol className="wide sp-steps">{steps[provider].map(text => <li key={text}>{text}</li>)}</ol>
    <div className="wide sp-redirect"><code>{app.redirect}</code><button type="button" className="button secondary" onClick={() => navigator.clipboard.writeText(app.redirect).then(() => setCopied(true), () => setError('Copy the address by hand.'))}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy'}</button></div>
    <label className="wide">{provider === 'meta' ? 'App ID' : 'Client ID'}<input name="clientId" required={!app.shared} maxLength={300} defaultValue={app.clientId} autoComplete="off" /></label>
    <label className="wide">{provider === 'meta' ? 'App secret' : 'Client secret'}<input name="secret" type="text" className="sp-secret" spellCheck={false} required={!app.shared && !app.clientId} maxLength={500} autoComplete="off" placeholder={app.clientId ? 'Saved. Type only to replace it.' : ''} /><small>Saved encrypted. It is never shown again.</small></label>
    {provider === 'meta' && <label className="wide">Configuration ID<small>Optional</small><input name="configId" inputMode="numeric" maxLength={60} defaultValue={app.configId} /></label>}
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : 'Save'}</button></div>
  </form></Dialog>
}

export function SocialAccounts({ user }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState(null)
  const [platform, setPlatform] = useState('')
  const [removing, setRemoving] = useState('')
  const load = useCallback(async () => { try { setData(await api('/social')) } catch (problem) { setError(problem.message) } }, [])
  // Returning from a platform's sign-in brings the result in the address.
  useEffect(() => {
    const answer = new URLSearchParams(location.hash.split('?')[1] || '')
    if (answer.get('result') === 'failed') setError(answer.get('message') || 'The account was not connected.')
    if (answer.get('result') === 'connected') setNotice(answer.get('drive') ? answer.get('message') : answer.get('message') + ' Now choose which client each one belongs to.')
    if (answer.get('result')) history.replaceState(null, '', '#social')
    load().then(() => { if (answer.get('client')) setDialog({ client: answer.get('client') }) })
  }, [load])
  const finish = async message => { setDialog(null); setError(''); setNotice(message); await load() }
  const clients = data?.clients || [], accounts = data?.accounts || []
  const titleOf = id => clients.find(client => client._id === id)?.title
  const visible = accounts.filter(account => !platform || account.platform === platform)
  const chosen = clients.find(client => client._id === dialog?.client)
  async function remove(id) { setRemoving(''); try { await api('/social/accounts/' + id, 'DELETE'); await finish('The account was disconnected.') } catch (problem) { setError(problem.message) } }
  return <>
    <div className="page-head"><div><h1>Social accounts</h1><p>Connect your pages and channels, then choose which client each one belongs to.</p></div></div>
    {error && <div className="error" role="alert">{error} <button type="button" className="text-button" onClick={() => { setError(''); void load() }}>Retry</button></div>}
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {user.role === 'admin' && <DrivePanel />}
    {!data ? !error && <section className="panel"><div className="empty" role="status">Loading…</div></section> : <>
      <section className="panel"><div className="cp-section"><h2>Platforms</h2></div><ul className="sp-providers">{Object.entries(providers).map(([key, provider]) => { const app = data.apps[key], count = accounts.filter(account => provider.platforms.includes(account.platform)).length; return <li key={key}>
        <div><strong>{provider.label}</strong><small>{app.ready ? count === 1 ? '1 account connected' : count + ' accounts connected' : 'Not set up yet'}</small></div>
        <div className="ci-actions">{user.role === 'admin' && <button type="button" className="button secondary" onClick={() => setDialog({ app: key })}><KeyRound size={15} />{app.ready ? 'App keys' : 'Set up'}</button>}
          {app.ready ? <button type="button" className="button primary" onClick={() => connect(key)}><Plug size={15} />Connect</button> : user.role !== 'admin' && <span className="sp-hint">Ask an admin to set this up</span>}</div></li> })}</ul></section>
      <section className="panel"><div className="cp-section"><h2>Clients</h2></div>{clients.length ? <ul className="cp-list">{clients.map(client => { const own = accounts.filter(account => account.client === client._id); return <li key={client._id}><button type="button" onClick={() => { setNotice(''); setDialog({ client: client._id }) }}>
        <span className="cp-main"><strong>{client.title}</strong><small>{own.length ? own.map(account => account.platform + ' ' + nameOf(account)).join(' · ') : 'No account chosen'}</small></span>{own.some(account => account.problem) && <Badge status="Needs reconnecting" />}<Link2 size={16} aria-hidden="true" /></button></li> })}</ul> : <Empty title="No clients yet" />}</section>
      {accounts.length > 0 && <section className="panel"><div className="cp-section"><h2>Connected accounts</h2><select aria-label="Filter by platform" value={platform} onChange={event => setPlatform(event.target.value)}><option value="">All platforms ({accounts.length})</option>{autoPlatforms.map(value => <option key={value}>{value}</option>)}</select></div>
        <ul className="sp-accounts">{visible.map(account => <li key={account._id}><div><strong>{account.name}</strong><small>{account.platform}{account.handle && ' · @' + account.handle} · {account.client ? titleOf(account.client) || 'Deleted client' : 'No client yet'}</small>{account.problem && <p className="sp-error">{account.problem}</p>}</div>
          {removing === account._id ? <button type="button" className="button project-delete-confirm" onClick={() => remove(account._id)}>Disconnect</button> : <button type="button" className="icon-button" aria-label={'Disconnect ' + account.name + ' on ' + account.platform} onClick={() => setRemoving(account._id)}><Trash2 size={16} /></button>}</li>)}</ul></section>}</>}
    {dialog?.app && <AppForm provider={dialog.app} app={data.apps[dialog.app]} close={() => setDialog(null)} saved={finish} />}
    {chosen && <ClientProfiles key={chosen._id} client={chosen} close={() => setDialog(null)} saved={finish} />}
  </>
}
