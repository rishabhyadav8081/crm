import React, { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { accessOf } from '../../shared/workspace.js'
import { api, Dialog } from './ui.jsx'

const plain = value => value.toLowerCase().replace(/\s+/g, ' ').trim()
const signIn = person => 'Your Brands in House CRM login\n' + location.origin + '\nEmail: ' + person.email + '\nTemporary password: ' + person.password + '\nPlease change the password from your profile after you sign in.'

function CopyButton({ text, label, className = 'button secondary' }) {
  const [state, setState] = useState('')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('Copied') } catch { setState('Could not copy') }
    setTimeout(() => setState(''), 2500)
  }
  return <button type="button" className={className} onClick={copy}>{state === 'Copied' ? <Check size={15} /> : <Copy size={15} />}{state || label}</button>
}

export function AddTeam({ users, roles, allowed, close, refresh }) {
  const [people, setPeople] = useState(null)
  const [done, setDone] = useState(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function read(file) {
    setError('')
    setPeople(null)
    if (!file) return
    try {
      const value = JSON.parse(await file.text())
      if (value.type !== 'bih-team' || !value.people.length) throw new Error('Wrong file')
      setPeople(value.people.map(({ name, roles: names, email = '' }) => {
        const found = names.map(wanted => roles.find(role => plain(role.name) === plain(wanted)))
        const missing = names.filter((_, index) => !found[index])
        const account = users.find(user => plain(user.name) === plain(name))
        const problem = missing.length ? 'Create this role first: ' + missing.join(', ') : found.some(role => role.access === 'client') ? 'Add client accounts one at a time'
          : account?.role === 'admin' ? 'Already an admin' : [...found.map(role => role.access), ...(account ? accessOf(account) : [])].some(access => !allowed.includes(access)) ? 'Only an administrator can set this' : ''
        return { name, names, email, jobRoles: found.map(role => role?._id), account, problem, chosen: Boolean(account) && !problem }
      }))
    } catch { setError('This is not a team file.') }
  }
  const change = (index, values) => setPeople(current => current.map((person, position) => position === index ? { ...person, ...values } : person))
  const usable = (people || []).filter(person => !person.problem)
  const adding = usable.filter(person => !person.account && person.email.trim())
  const updating = usable.filter(person => person.account && person.chosen)
  async function submit(event) {
    event.preventDefault()
    if (!adding.length && !updating.length) return setError('Type at least one email.')
    setWorking(true)
    setError('')
    try {
      // New accounts come first: if an email is wrong, nothing has changed yet.
      const added = adding.length ? await api('/people/team', 'POST', { people: adding.map(({ name, email, jobRoles }) => ({ name, email: email.trim(), jobRoles })) }) : []
      const failed = []
      for (const { account, jobRoles } of updating) {
        try { await api('/people/users/' + account._id, 'PATCH', { name: account.name, active: account.active, client: '', jobRoles }) } catch (problem) { failed.push(account.name + ': ' + problem.message) }
      }
      setDone({ added, updated: updating.length - failed.length, failed })
      await refresh()
    } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  if (done) return <Dialog title="Team added" close={close} className="team-dialog"><div className="detail-body team-result">
    {done.added.length > 0 && <><p><strong>Copy these logins now.</strong> For safety, the passwords cannot be shown again after you close this.</p>
      <ul>{done.added.map(person => <li key={person.email}><div><strong>{person.name}</strong><span>{person.email}</span><code>{person.password}</code></div><CopyButton text={signIn(person)} label="Copy login" /></li>)}</ul></>}
    {done.updated > 0 && <p>Roles were set for {done.updated} {done.updated === 1 ? 'person' : 'people'} who already had an account. Their password is unchanged.</p>}
    {done.failed.map(text => <p key={text} className="error" role="alert">{text}</p>)}
    <div className="dialog-actions">{done.added.length > 1 && <CopyButton text={done.added.map(signIn).join('\n\n')} label="Copy all" />}<button type="button" className="button primary" onClick={close}>Done</button></div>
  </div></Dialog>
  return <Dialog title="Add team from file" close={close} busy={working} className="team-dialog"><form className="form-grid" onSubmit={submit}>
    <label className="wide">Team file<input type="file" accept=".json,application/json" onChange={event => read(event.target.files[0])} /></label>
    {people && <><p className="wide">Type each person’s email. Leave it empty to add someone later.</p>
      <ul className="wide team-rows">{people.map((person, index) => <li key={person.name}><div><strong>{person.name}</strong><span>{person.names.join(' + ')}</span></div>
        {person.problem ? <p>{person.problem}</p> : person.account ? <label className="team-existing"><input type="checkbox" checked={person.chosen} onChange={event => change(index, { chosen: event.target.checked })} /><span>Has an account: {person.account.email}. Set these roles.</span></label>
          : <input type="email" maxLength={254} autoComplete="off" aria-label={'Email of ' + person.name} placeholder="Email" value={person.email} onChange={event => { change(index, { email: event.target.value }); setError('') }} />}</li>)}</ul></>}
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
      <button className="button primary" disabled={working || !people}>{working ? 'Adding…' : adding.length ? 'Add ' + adding.length + (adding.length === 1 ? ' person' : ' people') : 'Save'}</button></div>
  </form></Dialog>
}
