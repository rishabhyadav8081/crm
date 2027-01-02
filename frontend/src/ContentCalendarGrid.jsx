import React, { useState } from 'react'
import { Clapperboard, FileText, Image, Layers, Plus } from 'lucide-react'
import { postingSummary } from '../../shared/content-calendar.js'
import { MediaCollage } from './ContentMedia.jsx'
import './content-calendar-grid.css'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const kindIcons = { video: Clapperboard, graphic: Image, other: FileText }

// Calendar dates are kept in UTC so local timezones cannot shift a day.
export function calendarWeeks(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return []
  const first = new Date(month + '-01T00:00:00.000Z')
  const last = new Date(first)
  last.setUTCMonth(last.getUTCMonth() + 1)
  last.setUTCDate(0)
  const count = last.getUTCDate()
  const start = first.getUTCDay()
  const cells = Array.from({ length: Math.ceil((start + count) / 7) * 7 }, (_, index) =>
    index < start || index >= start + count ? null : month + '-' + String(index - start + 1).padStart(2, '0'))
  return Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7))
}

export function contentState(item) {
  const { posted, total, status } = postingSummary(item.destinations)
  if (status === 'posted') return { key: 'posted', label: 'All posted' }
  if (status === 'partial') return { key: 'partial', label: posted + ' of ' + total + ' posted' }
  if (item.saved) return { key: 'planned', label: 'Saved for a later task' }
  if (item.awaitingApproval) return { key: 'planned', label: 'In project review' }
  if (item.review?.state === 'rejected') return { key: 'planned', label: 'Sent back' }
  if (item.ready && item.review?.state === 'waiting') return { key: 'planned', label: 'Waiting for approval' }
  return item.ready ? { key: 'ready', label: 'Ready to post' } : { key: 'planned', label: 'Preparing' }
}

function Card({ item, readyLabel, clientNames, onSelect, startDrag, endDrag }) {
  const state = contentState(item)
  const Icon = kindIcons[item.kind] || FileText
  const names = [...new Set(item.destinations.map(value => clientNames[value.clientId] || 'Unknown client'))]
  // Automatic posts replace the general state with their time, or with what went wrong.
  const posts = item.posts || [], stuck = posts.some(post => ['failed', 'check'].includes(post.state))
  const times = [...new Set(posts.filter(post => ['scheduled', 'working'].includes(post.state)).map(post => post.time))].sort()
  const plan = stuck ? 'Not posted, open to fix' : times.length ? 'Posts at ' + times[0] + (times.length > 1 ? ' + ' + (times.length - 1) + ' more' : '') : ''
  return <button type="button" className={'cc-item cc-' + state.key} onClick={() => onSelect(item)}
    draggable={Boolean(startDrag && item.canSchedule && !item.locked)} onDragStart={event => startDrag(event, item)} onDragEnd={endDrag}>
    <MediaCollage item={item} compact />
    <span className="cc-title">{!item.attachments.length && <Icon size={14} aria-hidden="true" />}{item.title}</span>
    {item.isSet && <span className="cc-set"><Layers size={12} aria-hidden="true" />Set of {item.attachments.length}</span>}
    <span className="cc-clients">{names.join(', ')}</span>
    <span className={'cc-state' + (stuck ? ' cc-stuck-state' : '')}>{plan || (state.key === 'ready' && readyLabel) || state.label}</span>
  </button>
}

export function ContentCalendarGrid({ month, items = [], clientNames = {}, today, readyLabel, onSelect, onAdd, dragging, startDrag, endDrag, onDropDate }) {
  const [over, setOver] = useState('')
  const grouped = Map.groupBy ? Map.groupBy(items, item => item.date)
    : items.reduce((map, item) => map.set(item.date, [...(map.get(item.date) || []), item]), new Map())
  return <table className={'cc-grid' + (dragging ? ' cc-grid-dropping' : '')}>
    <thead><tr>{weekdays.map(day => <th scope="col" key={day}>{day}</th>)}</tr></thead>
    <tbody>{calendarWeeks(month).map((week, index) => <tr key={index}>{week.map((date, day) => {
      if (!date) return <td className="cc-blank" key={day} />
      const list = grouped.get(date) || []
      const label = new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
      return <td className={'cc-day' + (list.length ? '' : ' cc-free') + (date === today ? ' cc-today' : '') + (dragging && over === date ? ' cc-over' : '')} key={day}
        onDragOver={event => { if (dragging) { event.preventDefault(); if (over !== date) setOver(date) } }}
        onDrop={event => { if (dragging) { event.preventDefault(); setOver(''); onDropDate(date) } }}>
        <div className="cc-day-head">
          <span className="cc-day-number" aria-hidden="true">{Number(date.slice(-2))}</span>
          <span className="cc-day-name">{label}{date === today && ' (today)'}</span>
          {onAdd && <button type="button" className="cc-add" aria-label={'Add content for ' + label} onClick={() => onAdd(date)}><Plus size={15} /></button>}
        </div>
        <div className="cc-items">{list.map(item => <Card key={item.id} readyLabel={readyLabel} item={item} clientNames={clientNames} onSelect={onSelect} startDrag={startDrag} endDrag={endDrag} />)}</div>
      </td>
    })}</tr>)}</tbody>
  </table>
}
