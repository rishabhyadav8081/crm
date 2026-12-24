import { roleLabel } from '../../shared/workspace.js'
import { useSelectDelete } from './SelectDelete.jsx'
import React, { useEffect, useState } from 'react'
import { api, Badge, Avatar, RowNumber, latestFirst } from './ui.jsx'

export function Team({ team, user, refresh }) {
  const accountManager = team.find(person => person.role === 'account_manager')
  const [error, setError] = useState('')
  const [working, setWorking] = useState('')
  async function update(event, person) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError('')
    setWorking(person._id)
    try {
      await api('/team/' + person._id, 'PATCH', { role: form.get('role'), active: form.get('active') === 'true' })
      await refresh()
    } catch (problem) { setError(problem.message) }
    finally { setWorking('') }
  }
  const selection = useSelectDelete({ enabled: user.role === 'admin', items: team.filter(person => person.role !== 'admin'),
    path: person => '/team/' + person._id, refresh, describe: person => person.name,
    warning: 'This permanently deletes the selected user accounts from the database and signs them out. Their existing project and task records are kept. This action cannot be undone.' })
  return <>
    <div className="page-head"><div><h1>Team</h1><p>{user.role === 'admin' ? 'Manage roles, suspend access, or delete team accounts.' : 'Your active teammates.'}</p></div></div>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="panel team-list">
      {user.role === 'admin' && <div className="toolbar">{selection.controls}</div>}{selection.feedback}
      {[...team].sort(latestFirst).map((person, index) => <div className="team-row" key={person._id + person.active + person.role}>
        <span className="team-avatar"><RowNumber index={index} />{person.role !== 'admin' && selection.checkbox(person)}<Avatar person={person} /></span>
        <div className="team-row-info"><strong>{person.name}</strong><p>{[person.email, person.specialty].filter(Boolean).join(' · ')}</p>{person.phone && <p>{person.phone}</p>}{person.bio && <p>{person.bio}</p>}</div>
        {user.role === 'admin' && person.role !== 'admin' ? <form onSubmit={event => update(event, person)}>
          <select aria-label={'Role for ' + person.name} name="role" defaultValue={person.role}><option value="staff">Staff</option><option value="manager">Manager</option>
            {(person.role === 'staff' || person.role === 'account_manager') && <option value="account_manager"
              disabled={Boolean(accountManager && accountManager._id !== person._id)}>Account Manager</option>}</select>
          <select aria-label={'Access for ' + person.name} name="active" defaultValue={String(person.active)}><option value="false">Suspended</option><option value="true">Active</option></select>
          <button className="button secondary" disabled={Boolean(working)}>{working === person._id ? 'Saving…' : 'Save'}</button>
        </form> : person.role && <span className="capitalize">{roleLabel(person.role)}</span>}
        {person.active !== undefined && <Badge status={person.active ? 'Active' : 'Suspended'} />}
      </div>)}
    </section>
    {user.role === 'admin' && <PreviouslyDeletedAccounts />}
  </>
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
