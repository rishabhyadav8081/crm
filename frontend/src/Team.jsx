import { adminDecidesSpecialty, managesPeople, accessLabel, specialtyLabel } from '../../shared/workspace.js'
import { useSelectDelete } from './SelectDelete.jsx'
import React, { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { api, Badge, Avatar, RowNumber, latestFirst } from './ui.jsx'

export function Team({ team, user, go }) {
  return <>
    <div className="page-head"><div><h1>Team</h1><p>Your teammates and their roles.</p></div>
      {managesPeople(user) && <button className="button primary" onClick={() => go('people')}><ShieldCheck size={18} />Manage users & roles</button>}
    </div>
    <section className="panel team-list">
      {[...team].sort(latestFirst).map((person, index) => <div className="team-row" key={person._id}>
        <span className="team-avatar"><RowNumber index={index} /><Avatar person={person} /></span>
        <div className="team-row-info"><strong>{person.name}</strong><p>{person.email || person.username}</p>
          {person.role !== 'admin' && <span className={'team-specialty' + (specialtyLabel(person.specialty) === adminDecidesSpecialty ? ' pending' : '')}>{specialtyLabel(person.specialty)}</span>}
          {person.phone && <p>{person.phone}</p>}{person.bio && <p>{person.bio}</p>}
        </div>
        <div className="team-member-controls">
          {person.role && <span className="team-role-label">{accessLabel(person)}</span>}
          {person.active !== undefined && <Badge status={person.active ? 'Active' : 'Suspended'} />}
        </div>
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
      <div className="team-row-info"><strong>{person.name}</strong><p>{[person.email, accessLabel(person)].filter(Boolean).join(' · ')}</p></div>
      <span className="badge neutral">Previously deleted</span>
    </div>)}
  </section>
}
