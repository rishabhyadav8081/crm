import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import './calendar-preview.css'
import PreviewComposer from './CalendarPreviewComposer.jsx'
import { monthlyClientProgress } from '../../shared/content-calendar.js'

const names = { c1: 'Client A', c2: 'Client B' }
const demoItems = [
    { id: '1', title: 'Campaign video', date: '2026-12-03', kind: 'video', ready: true, destinations: [{ clientId: 'c1', platform: 'Instagram', status: 'posted' }, { clientId: 'c2', platform: 'Facebook', status: 'pending' }] },
    { id: '2', title: 'Launch graphic', date: '2026-12-15', kind: 'graphic', ready: false, destinations: [{ clientId: 'c1', platform: 'Instagram', status: 'pending' }] }
]
function SampleTargets({ items, month }) {
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null
return <section className="detail"><h2>Sample monthly targets — preview only</h2><p>Each client has a sample target of 4 videos and 6 graphics. An item is posted when all its platforms for that client are posted.</p>{Object.entries(names).map(([clientId, name]) => { const progress = monthlyClientProgress(items, clientId, month, { video: 4, graphic: 6 }); return <div key={clientId}><strong>{name}</strong>{['video', 'graphic'].map(kind => <p key={kind}>{kind}: {progress[kind].scheduled} scheduled · {progress[kind].ready} ready · {progress[kind].posted} posted · {progress[kind].remainingToTarget} remaining to target</p>)}</div> })}</section>
}
function Preview() {
    const [month, setMonth] = useState('2026-12')
    const [items, setItems] = useState(demoItems)
    const [selected, setSelected] = useState(null)
    const item = items.find(value => value.id === selected)
    function toggle(clientId, platform) {
        setItems(current => current.map(value => value.id !== selected ? value : { ...value, destinations: value.destinations.map(d => d.clientId === clientId && d.platform === platform ? { ...d, status: d.status === 'posted' ? 'pending' : 'posted', hasPostingHistory: true } : d) }))
    }
    return (
        <main className="preview">
            <header><p className="eyebrow">LOCAL PREVIEW · SAMPLE DATA</p><h1>Content calendar</h1><p>Explore the layout and per-client posting status. This is not connected to the CRM; changes reset on refresh. No files are uploaded or posted.</p></header>
            <PreviewComposer onAdd={value => { setItems(current => [...current, value]); setMonth(value.date.slice(0, 7)); setSelected(value.id) }} />
                <label className="month">Month <input type="month" value={month} onChange={event => setMonth(event.target.value)} /></label>
            <SampleTargets items={items} month={month} />
            <FullCalendar key={month} plugins={[dayGridPlugin]} initialView="dayGridMonth" initialDate={`${month}-01`} headerToolbar={false} height="auto" events={items.map(value => ({ id: value.id, title: value.title, start: value.date, allDay: true, extendedProps: { ready: value.ready, destinations: value.destinations } }))} eventClick={({ event }) => setSelected(event.id)} eventContent={({ event }) => <div><strong>{event.title}</strong><div>{event.extendedProps.ready ? 'Ready' : 'Preparing'}</div>{event.extendedProps.destinations.map(d => <div key={d.clientId + d.platform}>{names[d.clientId]} · {d.platform}: {d.status === 'posted' ? 'Posted' : 'Remaining'}</div>)}</div>} />
            {item && <section className="detail"><label>Reschedule (demo) <input type="date" value={item.date} disabled={item.destinations.some(d => d.status === 'posted' || d.hasPostingHistory)} onChange={event => { const date = event.target.value; if (!date) return; setItems(current => current.map(value => value.id === selected ? { ...value, date } : value)); setMonth(date.slice(0, 7)) }} /></label><p>Dates lock after a destination has posting history.</p><h2>{item.title}</h2><p>Project: {item.project || 'Sample project'} · Demo file name: {item.fileName || 'None'}</p><p>{item.date} · {item.kind} · {item.ready ? 'Ready' : 'Preparing'}</p><p>Demo only: a selected file name simulates readiness; toggle each destination separately. No file is uploaded.</p>{item.destinations.map(d => <button key={d.clientId + d.platform} disabled={!item.ready} onClick={() => toggle(d.clientId, d.platform)}>{names[d.clientId]} · {d.platform}: {d.status === 'posted' ? 'Posted' : 'Remaining'}</button>)}</section>}
        </main>
    )
}

createRoot(document.getElementById('root')).render(<Preview />)
