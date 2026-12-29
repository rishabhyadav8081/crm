import React, { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { ContentCalendarGrid } from './ContentCalendarGrid.jsx'
import { MediaGallery } from './ContentMedia.jsx'
import { calendarPath } from './content-upload.js'
import { Profile } from './Profile.jsx'
import { api, Avatar, Badge, Brand, Dialog, Empty, formatDate, formatMonth, MonthPicker, today } from './ui.jsx'
import './content-calendar.css'
import './people.css'

const shift = (month, by) => {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}

// Everything a client account can open: its own scheduled content and its profile.
export function ClientPortal({ user, onLogout, onProfile }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  const [profile, setProfile] = useState(false)
  const load = useCallback(async () => {
    setError('')
    try { setData({ ...await api(calendarPath + '?month=' + month), month }) }
    catch (problem) { if (problem.status === 401) onLogout(); else setError(problem.message) }
  }, [month, onLogout])
  useEffect(() => { void load() }, [load])
  const shown = data?.month === month ? data : null
  const title = Object.values(data?.clients || {})[0]
  return <div className="client-shell">
    <header className="client-bar"><Brand /><button type="button" className="account-profile" onClick={() => setProfile(true)} aria-label="Open profile and account settings"><Avatar person={user} />{user.name}</button></header>
    <main className="content">
      <div className="page-head"><div><h1>{title ? title + ' content' : 'Your content'}</h1><p>See what is scheduled and what has been posted.</p></div></div>
      {error && <div className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Retry</button></div>}
      <section className="panel cc-panel"><div className="toolbar cc-toolbar"><div className="cc-month">
        <button type="button" className="icon-button" aria-label="Previous month" onClick={() => setMonth(shift(month, -1))}><ChevronLeft size={19} /></button>
        <MonthPicker label="Calendar month" value={month} onChange={setMonth} />
        <button type="button" className="icon-button" aria-label="Next month" onClick={() => setMonth(shift(month, 1))}><ChevronRight size={19} /></button></div></div>
        {!shown ? !error && <div className="empty" role="status">Loading calendar…</div> : <>
          {!shown.items.length && <Empty title={'Nothing scheduled for ' + formatMonth(month)} />}
          <ContentCalendarGrid month={month} items={shown.items} clientNames={shown.clients} today={today()} onSelect={setSelected} readyLabel="Scheduled" /></>}
      </section>
    </main>
    {selected && <Dialog title={selected.title} context={formatDate(selected.date)} close={() => setSelected(null)} className="cc-dialog cc-detail-dialog"><div className="detail-body cc-detail">
      <MediaGallery item={selected} />
      {selected.description && <section><h3>Description</h3><p className="cc-caption">{selected.description}</p></section>}
      <section><h3>Platforms</h3><ul className="cc-posting">{selected.destinations.map(value => <li key={value.platform}><span><strong>{value.platform}</strong>
        {value.postedAt && <small>Posted {formatDate(value.postedAt)}</small>}</span><Badge status={value.status === 'posted' ? 'Posted' : 'Scheduled'} /></li>)}</ul></section>
    </div></Dialog>}
    {profile && <Profile user={user} onLogout={onLogout} close={() => setProfile(false)} saved={value => { onProfile(value); setProfile(false) }} />}
  </div>
}
