import React, { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff, Pencil, Plus, Trash2, UserPlus, UsersRound } from 'lucide-react'
import { accessDetails, accessLabel, accessOf, adminDecidesSpecialty, duties, grantableAccess, roleLabel, specialtyLabel } from '../../shared/workspace.js'
import { AddTeam } from './AddTeam.jsx'
import { useSelectDelete } from './SelectDelete.jsx'
import { api, Avatar, Badge, Dialog, Empty } from './ui.jsx'
import './people.css'

const roleName = person => person.role === 'admin' ? 'Admin' : specialtyLabel(person.specialty)

function UserForm({ person, roles, clients, user, close, saved }) {
  const allowed = grantableAccess(user)
  const options = roles.filter(role => allowed.includes(role.access))
  const [picked, setPicked] = useState(() => (person?.jobRoles || []).filter(id => roles.some(role => role._id === id)))
  const [visible, setVisible] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const chosen = picked.map(id => roles.find(role => role._id === id))
  const isClient = chosen.length ? chosen.some(role => role.access === 'client') : person?.role === 'client'
  const summary = [...new Set(chosen.length ? chosen.flatMap(role => role.access === 'staff' ? [accessDetails.staff, duties[role.duty][1]] : [accessDetails[role.access]]) : [])]
  // A client account has no other role, so choosing one clears the rest.
  const toggle = role => setPicked(current => current.includes(role._id) ? current.filter(id => id !== role._id)
    : role.access === 'client' ? [role._id] : [...current.filter(id => roles.find(value => value._id === id).access !== 'client'), role._id])
  async function submit(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    if (!picked.length && (!person || person.jobRoles?.length)) return setError('Select at least one role.')
    const values = { name: form.name, active: form.active === 'true', client: isClient ? form.client : '', ...(picked.length ? { jobRoles: picked } : {}) }
    setWorking(true)
    setError('')
    try {
      await api('/people/users' + (person ? '/' + person._id : ''), person ? 'PATCH' : 'POST', person ? { ...values, ...(form.username ? { username: form.username } : {}), ...(form.password ? { password: form.password } : {}) } : { ...values, username: form.username, email: form.email, password: form.password })
      await saved(person ? values.name + ' was updated.' : values.name + ' was added. Share the username and password with them so they can sign in.')
    } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={person ? 'Edit user' : 'Add user'} context={person && [person.username, person.email].filter(Boolean).join(' · ')} close={close} busy={working} className="team-member-dialog">
    <form className="form-grid" onSubmit={submit}>
      <label className="wide">Full name<input name="name" required minLength={2} maxLength={80} autoComplete="off" defaultValue={person?.name} /></label>
      <label className="wide">Username<small>For signing in, e.g. their first name</small><input name="username" required={!person || Boolean(person.username)} minLength={3} maxLength={30} pattern="[A-Za-z0-9][A-Za-z0-9._\-]*" title="Letters, numbers, dots and dashes" autoCapitalize="none" autoComplete="off" defaultValue={person?.username} /></label>
      {!person && <label className="wide">Email<small>Optional</small><input name="email" type="email" maxLength={254} autoComplete="off" /></label>}
      {(!person || user.role === 'admin') && <label className="wide">{person ? 'New password' : 'Password'}<span className="team-password-field"><input name="password" type={visible ? 'text' : 'password'} required={!person} minLength={8} maxLength={72} autoComplete="new-password" />
          <button type="button" className="icon-button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(value => !value)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></span>
          <small>{person ? 'Leave empty to keep the current one. A new password signs them out.' : 'At least 8 characters. They can change it from their profile.'}</small></label>}
      <fieldset className="wide people-choices"><legend>Roles</legend>{options.map(role => <label key={role._id}>
        <input type="checkbox" checked={picked.includes(role._id)} onChange={() => { toggle(role); setError('') }} />{role.name}</label>)}</fieldset>
      {person && !picked.length && <p className="wide">Current: {roleName(person)}, {accessLabel(person)} access. Choose roles to replace this.</p>}
      {!!summary.length && <ul className="wide people-access">{summary.map(text => <li key={text}>{text}</li>)}</ul>}
      {isClient && <label className="wide">Client<select name="client" required defaultValue={person?.client || ''}><option value="">Select client</option>
        {clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>}
      <label className="wide">Account status<select name="active" defaultValue={String(person?.active ?? true)}><option value="true">Active</option><option value="false">Suspended</option></select></label>
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>{working ? 'Saving…' : person ? 'Save changes' : 'Add user'}</button></div>
    </form>
  </Dialog>
}

function RoleForm({ role, count, user, close, saved }) {
  const [access, setAccess] = useState(role?.access || 'staff')
  const [duty, setDuty] = useState(role?.duty || 'general')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const name = new FormData(event.currentTarget).get('name')
    setWorking(true)
    setError('')
    try {
      await api('/people/roles' + (role ? '/' + role._id : ''), role ? 'PATCH' : 'POST', { name, access, duty })
      await saved(role ? name + ' was updated.' : name + ' was created. You can now give it to people.')
    } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={role ? 'Edit role' : 'Create role'} close={close} busy={working} className="team-member-dialog">
    <form className="form-grid" onSubmit={submit}>
      <label className="wide">Role name<input name="name" required minLength={2} maxLength={60} defaultValue={role?.name} placeholder="e.g. Motion Designer" /></label>
      <label className="wide">Access<select value={access} disabled={count > 0} onChange={event => setAccess(event.target.value)}>
        {grantableAccess(user).map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select>
        <small>{accessDetails[access]}{count > 0 && ' People already have this role, so its access is fixed.'}</small></label>
      {access === 'staff' && <label className="wide">Type of work<select value={duty} onChange={event => setDuty(event.target.value)}>
        {Object.entries(duties).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}</select><small>{duties[duty][1]}</small></label>}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
        <button className="button primary" disabled={working}>{working ? 'Saving…' : role ? 'Save changes' : 'Create role'}</button></div>
    </form>
  </Dialog>
}

export function People({ user, tab, go, refreshTeam }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const view = tab === 'roles' ? 'roles' : 'users'
  const allowed = grantableAccess(user)
  const load = useCallback(async () => {
    try { setData(await api('/people')); setError('') }
    catch (problem) { setError(problem.message) }
  }, [])
  useEffect(() => { void load() }, [load])
  async function saved(message) {
    setDialog(null)
    setNotice(message)
    await Promise.all([load(), refreshTeam().catch(() => {})])
  }
  const users = data?.users || []
  const roles = data?.roles || []
  const clients = data?.clients || []
  const countFor = role => users.filter(person => person.jobRoles?.includes(role._id)).length
  const search = query.trim().toLowerCase()
  const visible = users.filter(person => (!filter || (filter === 'none' ? person.role !== 'admin' && !person.jobRoles?.length : person.jobRoles?.includes(filter))) &&
    [person.name, person.email, person.username, roleName(person)].some(value => value?.toLowerCase().includes(search)))
  const unassigned = users.filter(person => person.role !== 'admin' && !person.jobRoles?.length).length
  const canEdit = person => person._id !== user._id && person.role !== 'admin' && accessOf(person).every(access => allowed.includes(access))
  const selection = useSelectDelete({ enabled: user.role === 'admin' && view === 'users', items: visible.filter(canEdit),
    path: person => '/team/' + person._id, refresh: () => Promise.all([load(), refreshTeam()]), describe: person => person.name,
    warning: 'This permanently deletes the selected accounts and signs them out. Their project and task records are kept. This cannot be undone.' })
  const removal = dialog?.remove
  return <>
    <div className="page-head"><div><h1>Users & roles</h1><p>Create roles, add people and give each person one or more roles.</p></div>
      <div className="people-head-actions">{view === 'users' && <button type="button" className="button secondary" disabled={!data} onClick={() => { setNotice(''); setDialog({ team: true }) }}><UsersRound size={17} />Add team from file</button>}
      <button type="button" className="button primary" disabled={!data} onClick={() => { setNotice(''); setDialog(view === 'roles' ? { role: null } : { person: null }) }}>
        {view === 'roles' ? <><Plus size={17} />Create role</> : <><UserPlus size={17} />Add user</>}</button></div></div>
    <div className="people-tabs" role="group" aria-label="Section">
      <button type="button" aria-pressed={view === 'users'} onClick={() => go('people')}>Users <span>{users.length}</span></button>
      <button type="button" aria-pressed={view === 'roles'} onClick={() => go('people/roles')}>Roles <span>{roles.length}</span></button></div>
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {error && <div className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Retry</button></div>}
    {!data ? !error && <p role="status">Loading…</p> : view === 'users' ? <section className="panel">
      <div className="toolbar"><input type="search" aria-label="Search users" placeholder="Search name, email or role" value={query} onChange={event => setQuery(event.target.value)} />
        <select aria-label="Filter by role" value={filter} onChange={event => setFilter(event.target.value)}><option value="">All roles</option>
          {roles.map(role => <option key={role._id} value={role._id}>{role.name} ({countFor(role)})</option>)}
          {unassigned > 0 && <option value="none">No role chosen ({unassigned})</option>}</select>{selection.controls}</div>{selection.feedback}
      {visible.length ? <ul className="people-list">{visible.map(person => <li key={person._id}>
        <span className="people-avatar">{canEdit(person) && selection.checkbox(person)}<Avatar person={person} /></span>
        <div className="people-info"><strong>{person.name}{person._id === user._id && ' (you)'}</strong><span>{[person.username, person.email].filter(Boolean).join(' · ')}</span></div>
        <div className="people-role"><strong className={person.role !== 'admin' && roleName(person) === adminDecidesSpecialty ? 'people-pending' : ''}>{roleName(person) === adminDecidesSpecialty ? 'No role yet' : roleName(person)}</strong>
          <span>{person.role === 'client' ? clients.find(client => client._id === person.client)?.title || 'No client chosen' : accessLabel(person) + ' access'}</span></div>
        <div className="people-status"><Badge status={person.active ? 'Active' : 'Suspended'} /></div>
        <div className="people-actions">{canEdit(person) && <button type="button" className="button secondary" aria-label={'Edit ' + person.name} onClick={() => { setNotice(''); setDialog({ person }) }}><Pencil size={14} />Edit</button>}</div>
      </li>)}</ul> : <Empty title="No matching users" />}
    </section> : <section className="panel">{roles.length ? <ul className="people-list people-roles">{roles.map(role => <li key={role._id}>
      <div className="people-info"><strong>{role.name}</strong><span>{role.access === 'staff' ? duties[role.duty]?.[0] + '. ' + duties[role.duty]?.[1] : accessDetails[role.access]}</span></div>
      <div className="people-role"><strong>{roleLabel(role.access)} access</strong><span>{countFor(role) === 1 ? '1 person' : countFor(role) + ' people'}</span></div>
      <div className="people-actions">{allowed.includes(role.access) ? <>
        <button type="button" className="button secondary" aria-label={'Edit ' + role.name} onClick={() => { setNotice(''); setDialog({ role }) }}><Pencil size={14} />Edit</button>
        <button type="button" className="icon-button" disabled={countFor(role) > 0} aria-label={'Delete ' + role.name} title={countFor(role) ? 'Move people to another role first' : 'Delete role'} onClick={() => { setNotice(''); setDialog({ remove: role }) }}><Trash2 size={16} /></button></>
        : <span className="people-locked">Admin only</span>}</div>
    </li>)}</ul> : <Empty title="No roles yet" text="Create a role, then give it to people." />}</section>}
    {dialog && 'person' in dialog && <UserForm person={dialog.person} roles={roles} clients={clients} user={user} close={() => setDialog(null)} saved={saved} />}
    {dialog && 'role' in dialog && <RoleForm role={dialog.role} count={dialog.role ? countFor(dialog.role) : 0} user={user} close={() => setDialog(null)} saved={saved} />}
    {dialog?.team && <AddTeam user={user} users={users} roles={roles} allowed={allowed} close={() => setDialog(null)} refresh={() => Promise.all([load(), refreshTeam().catch(() => {})])} />}
    {removal && <RemoveRole role={removal} close={() => setDialog(null)} saved={saved} />}
  </>
}

function RemoveRole({ role, close, saved }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function remove() {
    setWorking(true)
    try { await api('/people/roles/' + role._id, 'DELETE'); await saved(role.name + ' was deleted.') }
    catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={'Delete ' + role.name + '?'} close={close} busy={working}><div className="detail-body">
    <p>No one has this role, so nobody loses access.</p>{error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button>
      <button type="button" className="button project-delete-confirm" disabled={working} onClick={remove}>Delete role</button></div></div></Dialog>
}
