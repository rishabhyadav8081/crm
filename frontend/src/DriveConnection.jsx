import React, { useCallback, useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, HardDrive } from 'lucide-react'
import { api, Badge, Dialog, formatDate } from './ui.jsx'
import './social.css'
import './bulk.css'

const soon = 3 * 86_400_000
function useDrive(every) {
  const [drive, setDrive] = useState(null)
  const load = useCallback(() => api('/drive/status').then(setDrive).catch(() => {}), [])
  useEffect(() => {
    void load()
    if (!every) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load() }, every)
    return () => clearInterval(timer)
  }, [load, every])
  return [drive, load]
}
function DriveSetup({ drive, close, saved }) {
  const [own, setOwn] = useState(!drive.clientId)
  const [working, setWorking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const { clientId, secret } = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true); setError('')
    try {
      if (own) { await api('/drive/keys', 'PUT', { clientId, secret }); await saved() }
      window.location.href = '/api/drive/connect'
    } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title="Connect Google Drive" close={close} busy={working} className="cc-dialog"><form className="form-grid" onSubmit={submit} autoComplete="off">
    <ol className="wide sp-steps"><li>In Google Cloud, open the project of this Google app{drive.clientId && !own ? ':' : '.'} {drive.clientId && !own && <code className="dr-id">{drive.clientId}</code>}</li>
      <li>In <strong>APIs &amp; Services &gt; Library</strong>, make sure <strong>Google Drive API</strong> is on.</li>
      <li>In <strong>Google Auth Platform &gt; Audience</strong>, the status must be <strong>In production</strong>. In Testing, Google ends the access after 7 days.</li>
      <li>In <strong>Google Auth Platform &gt; Clients</strong>, open the web client and add this address to <strong>Authorised redirect URIs</strong>:</li></ol>
    <div className="wide sp-redirect"><code>{drive.redirect}</code><button type="button" className="button secondary" onClick={() => navigator.clipboard.writeText(drive.redirect).then(() => setCopied(true), () => setError('Copy the address by hand.'))}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy'}</button></div>
    {drive.clientId && <label className="wide ci-check"><input type="checkbox" checked={own} onChange={event => { setOwn(event.target.checked); setError('') }} />Use a different Google app</label>}
    {own && <><label className="wide">Client ID<input name="clientId" required maxLength={300} autoComplete="off" /></label>
      <label className="wide">Client secret<input name="secret" className="sp-secret" required maxLength={500} autoComplete="off" spellCheck={false} /><small>Saved encrypted. It is never shown again.</small></label></>}
    <p className="wide wb-note">Then sign in with the Google account that owns the CRM’s folder{drive.folderUrl && <> (<a href={drive.folderUrl} target="_blank" rel="noopener noreferrer">open the folder</a>)</>}. If Google says the app is not verified, choose Advanced and continue, because it is your own app.</p>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Opening Google…' : 'Continue to Google'}</button></div>
  </form></Dialog>
}
const ending = drive => drive?.endsAt && new Date(drive.endsAt) - Date.now() < soon

// Shown to admins on every page while files cannot be saved, or shortly before that happens.
export function DriveNotice() {
  const [drive, load] = useDrive(10 * 60_000)
  const [open, setOpen] = useState(false)
  if (!drive?.problem && !ending(drive)) return null
  return <><div className="error dr-notice" role="alert"><span>{drive.problem ? <><strong>File uploads are not working.</strong> {drive.problem}</> : <><strong>File uploads will stop on {formatDate(drive.endsAt)}.</strong> Connect Google Drive again before then.</>}</span>
    <button type="button" className="button primary" onClick={() => setOpen(true)}>Connect Google Drive</button><button type="button" className="text-button" onClick={load}>Check again</button></div>
    {open && <DriveSetup drive={drive} close={() => setOpen(false)} saved={load} />}</>
}
export function DrivePanel() {
  const [drive, load] = useDrive(0)
  const [open, setOpen] = useState(false)
  if (!drive) return null
  return <section className="panel dr-panel"><HardDrive size={22} aria-hidden="true" /><div><h2>Google Drive</h2>
    <p>{drive.problem || (drive.inCrm ? 'All files are saved here' + (drive.email ? ' with ' + drive.email : '') + '. Connected on ' + formatDate(drive.connectedAt) + '.' + (drive.endsAt ? ' Google ends this access on ' + formatDate(drive.endsAt) + ', because the Google app is in Testing.' : ' This access has no end date.') : 'Working with a key from the server settings. Connect it here so that it can be renewed without the server.')}</p></div>
    <Badge status={drive.problem ? 'Not working' : drive.endsAt ? 'Time limited' : 'Connected'} />
    <div className="dr-actions">{drive.folderUrl && <a className="button secondary" href={drive.folderUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />Open folder</a>}
      <button type="button" className={'button ' + (drive.problem || !drive.inCrm ? 'primary' : 'secondary')} onClick={() => setOpen(true)}>{drive.inCrm && !drive.problem ? 'Connect again' : 'Connect Google Drive'}</button></div>
    {open && <DriveSetup drive={drive} close={() => setOpen(false)} saved={load} />}</section>
}
