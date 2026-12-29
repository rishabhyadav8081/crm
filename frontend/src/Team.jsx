import { roleLabel, specialties, specialtyLabel, adminDecidesSpecialty } from '../../shared/workspace.js'
import { useSelectDelete } from './SelectDelete.jsx'
import React, { useEffect, useId, useState } from 'react'
import { Eye, EyeOff, Pencil, UserPlus } from 'lucide-react'
import { api, Badge, Avatar, RowNumber, latestFirst, Dialog } from './ui.jsx'

export function Team({ team, user, refresh }) {
  const admin = user.role === 'admin'
  const accountManager = team.find(person => person.role === 'account_manager')
  const [editor, setEditor] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const selection = useSelectDelete({ enabled: admin, items: team.filter(person => person.role !== 'admin'),
    path: person => '/team/' + person._id, refresh, describe: person => person.name,
    warning: 'This permanently deletes the selected user accounts from the database and signs them out. Their existing project and task records are kept. This action cannot be undone.' })
  async function saved(created) {
    setEditor(null)
    setNotice(created ? 'User created successfully.' : 'Team member updated.')
    setError('')
    try { await refresh() } catch { setError('The change was saved, but the team list could not refresh. Reload this page.') }
  }
  return <>
    <div className="page-head"><div><h1>Team</h1><p>{admin ? 'Manage team members, job titles and access.' : 'Your active teammates.'}</p></div>
      {admin && <button className="button primary" onClick={() => { setNotice(''); setEditor({}) }}><UserPlus size={18} />Create user</button>}
    </div>
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <section className="panel team-list">
      {admin && <div className="toolbar">{selection.controls}</div>}{selection.feedback}
      {[...team].sort(latestFirst).map((person, index) => <div className="team-row" key={person._id}>
        <span className="team-avatar"><RowNumber index={index} />{person.role !== 'admin' && selection.checkbox(person)}<Avatar person={person} /></span>
        <div className="team-row-info"><strong>{person.name}</strong><p>{person.email}</p>
          {person.role !== 'admin' && <span className={'team-specialty' + (specialtyLabel(person.specialty) === adminDecidesSpecialty ? ' pending' : '')}>{specialtyLabel(person.specialty)}</span>}
          {person.phone && <p>{person.phone}</p>}{person.bio && <p>{person.bio}</p>}
        </div>
        <div className="team-member-controls">
          {person.role && <span className="team-role-label">{roleLabel(person.role)}</span>}
          {person.active !== undefined && <Badge status={person.active ? 'Active' : 'Suspended'} />}
          {admin && person.role !== 'admin' && <button className="button secondary team-edit" onClick={() => { setNotice(''); setEditor(person) }} aria-label={'Edit ' + person.name}><Pencil size={14} />Edit</button>}
        </div>
      </div>)}
    </section>
    {admin && editor && <TeamMemberForm key={editor._id || 'new'} person={editor._id ? editor : null}
      accountManager={accountManager} close={() => setEditor(null)} saved={saved} />}
    {admin && <PreviouslyDeletedAccounts />}
  </>
}

function TeamMemberForm({ person, accountManager, close, saved }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [visible, setVisible] = useState(false)
  const specialtiesId = useId()
  const canAssignAccounts = !accountManager || accountManager._id === person?._id
  const eligibleForAccounts = !person || ['staff', 'account_manager'].includes(person.role)
  async function submit(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true)
    setError('')
    try {
      await api(person ? '/team/' + person._id : '/team', person ? 'PATCH' : 'POST', { ...form, active: form.active === 'true' })
    } catch (problem) {
      setError(problem.message)
      setWorking(false)
      return
    }
    await saved(!person)
  }
  return <Dialog title={person ? 'Edit team member' : 'Create user'} context={person?.name} close={close} busy={working} className="team-member-dialog">
    <form className="form-grid" onSubmit={submit}>
      {!person && <>
        <label className="wide">Full name<input name="name" required minLength={2} maxLength={80} autoComplete="off" /></label>
        <label className="wide">Work email<input name="email" type="email" required maxLength={254} autoComplete="off" /></label>
        <label className="wide">Password<span className="team-password-field"><input name="password" type={visible ? 'text' : 'password'} required minLength={8} maxLength={72} autoComplete="new-password" />
          <button type="button" className="icon-button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(value => !value)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
      </>}
      <label className="wide">Job title / specialty<input name="specialty" list={specialtiesId} required maxLength={80} defaultValue={specialtyLabel(person?.specialty)} placeholder="e.g. Social Media Manager" />
        <datalist id={specialtiesId}>{specialties.map(value => <option key={value} value={value} />)}<option value="Social Media Manager" /><option value="Script Writer" /></datalist>
        <small>Choose a suggestion or enter any job title.</small>
      </label>
      <label>Access role<select name="role" defaultValue={person?.role || 'staff'}><option value="staff">Staff</option><option value="manager">Manager</option>
        {eligibleForAccounts && <option value="account_manager" disabled={!canAssignAccounts}>Account Manager</option>}
      </select></label>
      <label>Account status<select name="active" defaultValue={String(person?.active ?? true)}><option value="true">Active</option><option value="false">Suspended</option></select></label>
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>{working ? 'Saving…' : person ? 'Save changes' : 'Create user'}</button></div>
    </form>
  </Dialog>
}

function PreviouslyDeletedAccounts() {
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  async function refresh() {
    const users = await api('/team/deleted')
    setItems(users)
    setError('')
  }
  useEffect(() => {
    refresh().catch(problem => setError(problem.message))
  }, [])
  const selection = useSelectDelete({
    enabled: true, items, path: person => '/team/' + person._id, refresh,
    describe: person => person.name + ' (' + person.email + ')',
    warning: 'These accounts were previously deleted from the team. This action permanently removes their remaining MongoDB user records and sessions. Existing project and task records are kept.'
  })
  if (!items.length && !error) return selection.feedback
  return <section className="panel team-list">
    <div className="team-row">
      <div><h2>Previously deleted accounts</h2>
        <p>Remove account records left in the database by the old deletion system. Suspended accounts are not included.</p>
      </div>
      {selection.controls}
    </div>
    {error && <div className="team-row"><p role="alert">{error}</p>
      <button className="button secondary" type="button" onClick={() => refresh().catch(problem => setError(problem.message))}>Retry</button></div>}
    {selection.feedback}
    {items.map(person => <div className="team-row" key={person._id}>
      <span className="team-avatar">{selection.checkbox(person)}<Avatar person={person} /></span>
      <div className="team-row-info"><strong>{person.name}</strong><p>{[person.email, roleLabel(person.role)].filter(Boolean).join(' · ')}</p></div>
      <span className="badge neutral">Previously deleted</span>
    </div>)}
  </section>
}
