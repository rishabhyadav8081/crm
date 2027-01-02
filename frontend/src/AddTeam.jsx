import React, { useState } from 'react'
import { Check, Copy, Trash2 } from 'lucide-react'
import { accessOf } from '../../shared/workspace.js'
import { api, Dialog } from './ui.jsx'

const plain = value => value.toLowerCase().replace(/\s+/g, ' ').trim()
const loginOf = person => person.username || person.email
export const signIn = person => 'Your Brands in House CRM login\n' + location.origin + '\nUsername: ' + loginOf(person) + '\nPassword: ' + person.password + '\nPlease change the password from your profile after you sign in.'

export function CopyButton({ text, label }) {
  const [state, setState] = useState('')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('Copied') } catch { setState('Could not copy') }
    setTimeout(() => setState(''), 2500)
  }
  return <button type="button" className="button secondary" onClick={copy}>{state === 'Copied' ? <Check size={15} /> : <Copy size={15} />}{state || label}</button>
}

// Staff accounts that are not in the team file. Admins and clients are never listed.
function OtherAccounts({ people, refresh, setBusy }) {
  const [chosen, setChosen] = useState([])
  const [confirming, setConfirming] = useState(false)
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [left, setLeft] = useState(people)
  if (!left.length) return message ? <p role="status">{message}</p> : null
  async function remove() {
    setWorking(true)
    setBusy(true)
    const failed = [], removed = []
    for (const id of chosen) {
      try { await api('/team/' + id, 'DELETE'); removed.push(id) } catch (problem) { failed.push(left.find(person => person._id === id).name + ': ' + problem.message) }
    }
    setLeft(current => current.filter(person => !removed.includes(person._id)))
    setChosen([])
    setConfirming(false)
    setMessage([removed.length + (removed.length === 1 ? ' account was deleted.' : ' accounts were deleted.'), ...failed].join(' '))
    await refresh()
    setWorking(false)
    setBusy(false)
  }
  return <section className="team-others"><h3>Not in your team file</h3><p>Select the accounts to delete. Their projects and tasks are kept. Admins and clients are not listed.</p>
    <ul>{left.map(person => <li key={person._id}><label><input type="checkbox" disabled={working} checked={chosen.includes(person._id)} onChange={event => { setConfirming(false); setChosen(current => event.target.checked ? [...current, person._id] : current.filter(id => id !== person._id)) }} />
      <span><strong>{person.name}</strong><span>{person.email || person.username}</span></span></label></li>)}</ul>
    {message && <p role="status">{message}</p>}
    <div className="team-other-actions"><button type="button" className="text-button" disabled={working} onClick={() => { setConfirming(false); setChosen(chosen.length === left.length ? [] : left.map(person => person._id)) }}>{chosen.length === left.length ? 'Clear selection' : 'Select all'}</button>
      <button type="button" className={'button ' + (confirming ? 'project-delete-confirm' : 'secondary')} disabled={working || !chosen.length} onClick={() => confirming ? void remove() : setConfirming(true)}><Trash2 size={15} />
        {working ? 'Deleting…' : confirming ? 'Delete ' + chosen.length + ' permanently' : 'Delete selected'}</button></div>
    {confirming && !working && <p>This cannot be undone. They will be signed out and can no longer sign in.</p>}</section>
}

export function AddTeam({ user, users, roles, allowed, close, refresh }) {
  const [people, setPeople] = useState(null)
  const [done, setDone] = useState(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const admin = user.role === 'admin'
  async function read(file) {
    setError('')
    setPeople(null)
    if (!file) return
    try {
      const value = JSON.parse(await file.text())
      if (value.type !== 'bih-team' || !value.people.length) throw new Error('Wrong file')
      setPeople(value.people.map(({ name, roles: names, email = '', username = '', password = '' }) => {
        const found = names.map(wanted => roles.find(role => plain(role.name) === plain(wanted)))
        const missing = names.filter((_, index) => !found[index])
        const account = users.find(person => username && person.username === username) || users.find(person => plain(person.name) === plain(name) && person.role !== 'client')
        const problem = missing.length ? 'Create this role first: ' + missing.join(', ') : found.some(role => role.access === 'client') ? 'Add client accounts one at a time'
          : account?.role === 'admin' ? 'Already an admin. Their login stays the same.' : (account && !admin) || [...found.map(role => role.access), ...(account ? accessOf(account) : [])].some(access => !allowed.includes(access)) ? 'Only an administrator can set this' : ''
        // Someone who already has this username was added before, so their password is left alone unless it is chosen again.
        return { name, names, email, username, password, jobRoles: found.map(role => role?._id), account, problem, chosen: Boolean(account) && !problem && account.username !== username }
      }))
    } catch { setError('This is not a team file.') }
  }
  const change = (index, values) => { setError(''); setPeople(current => current.map((person, position) => position === index ? { ...person, ...values } : person)) }
  const usable = (people || []).filter(person => !person.problem)
  const saving = usable.filter(person => person.account ? person.chosen : person.username || person.email.trim())
  async function submit(event) {
    event.preventDefault()
    if (!saving.length && !admin) return setError('No one is selected.')
    setWorking(true)
    setError('')
    try {
      const saved = saving.length ? await api('/people/team', 'POST', { people: saving.map(({ name, email, username, password, jobRoles, account }) => ({ name, email: email.trim(), username, password, jobRoles, account: account?._id || '' })) }) : []
      const known = people.map(person => person.account?._id)
      setDone({ saved, others: admin ? users.filter(person => !['admin', 'client'].includes(person.role) && person._id !== user._id && !known.includes(person._id)) : [] })
      await refresh()
    } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  if (done) {
    const logins = done.saved.filter(person => person.password)
    return <Dialog title={done.saved.length ? 'Your team is ready' : 'Other accounts'} close={close} busy={working} className="team-dialog"><div className="detail-body team-result">
      {logins.length > 0 && <><p><strong>These logins work now.</strong> The CRM cannot show the passwords again after you close this.</p>
        <ul>{logins.map(person => <li key={loginOf(person)}><div><strong>{person.name}</strong><span>{loginOf(person)}</span><code>{person.password}</code></div><CopyButton text={signIn(person)} label="Copy login" /></li>)}</ul></>}
      <OtherAccounts people={done.others} refresh={refresh} setBusy={setWorking} />
      {!logins.length && !done.others.length && <p>There are no other staff accounts.</p>}
      <div className="dialog-actions">{logins.length > 1 && <CopyButton text={logins.map(signIn).join('\n\n')} label="Copy all" />}<button type="button" className="button primary" disabled={working} onClick={close}>Done</button></div>
    </div></Dialog>
  }
  return <Dialog title="Add team from file" close={close} busy={working} className="team-dialog"><form className="form-grid" onSubmit={submit}>
    <label className="wide">Team file<input type="file" accept=".json,application/json" onChange={event => read(event.target.files[0])} /></label>
    {people && <ul className="wide team-rows">{people.map((person, index) => <li key={person.name}><div><strong>{person.name}</strong><span>{person.names.join(' + ')}</span></div>
      {person.problem ? <p>{person.problem}</p> : person.account ? <label className="team-existing"><input type="checkbox" checked={person.chosen} onChange={event => change(index, { chosen: event.target.checked })} />
        <span>Already has an account: {person.account.email || person.account.username}. Set these roles{person.password ? ', username ' + person.username + ' and a new password' : ''}.</span></label>
        : person.username ? <p>New account, username <strong>{person.username}</strong></p>
        : <input type="email" maxLength={254} autoComplete="off" aria-label={'Email of ' + person.name} placeholder="Email" value={person.email} onChange={event => change(index, { email: event.target.value })} />}</li>)}</ul>}
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
      <button className="button primary" disabled={working || !people}>{working ? 'Saving…' : saving.length ? 'Save ' + saving.length + (saving.length === 1 ? ' person' : ' people') : 'Continue'}</button></div>
  </form></Dialog>
}
