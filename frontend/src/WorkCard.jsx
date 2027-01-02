import React, { useEffect, useState } from 'react'
import { Clapperboard, ClipboardList, Clock3, Film, Image, Smartphone, Star } from 'lucide-react'
import { duration, filesNeeded, isCombined, isLate, isOpen, isRunning, taskKinds, timeSpent } from '../../shared/work.js'
import { formatDate } from './ui.jsx'
import './bulk.css'

export const taskIcons = { graphic: Image, story: Smartphone, reel: Film, video: Clapperboard, other: ClipboardList }
export const clockLabel = time => {
  const [hour, minute] = (time || '23:59').split(':').map(Number)
  return (hour % 12 || 12) + (minute ? ':' + String(minute).padStart(2, '0') : '') + (hour < 12 ? ' am' : ' pm')
}
export const dueLabel = task => formatDate(task.deadline).replace(/ \d{4}$/, '') + (task.time ? ', ' + clockLabel(task.time) : '')
// Keeps running timers and late marks current.
export function useNow(every = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), every); return () => clearInterval(timer) }, [every])
  return now
}
export function taskState(task, now) {
  if (task.status === 'Complete') return { key: 'done', label: 'Done' }
  if (task.status === 'In review') return { key: 'review', label: 'Waiting for approval' }
  if (task.rework) return { key: 'rework', label: 'Changes needed' }
  if (task.status === 'Blocked') return { key: 'late', label: 'Blocked' }
  if (isLate(task, now)) return { key: 'late', label: 'Late' }
  if (task.status === 'In progress') return isRunning(task) ? { key: 'working', label: 'Working now' } : { key: 'paused', label: 'Paused' }
  return { key: 'new', label: '' }
}
// How far a combined task is.
export const SentCount = ({ task }) => isCombined(task) && isOpen(task) ? <span className="wb-count"><span>{task.sent || 0} of {filesNeeded(task)} sent</span><progress max={filesNeeded(task)} value={task.sent || 0} aria-label="Files sent" /></span> : null
export function TaskCard({ task, clients, now, number, showDate, canArrange, open, setPriority, drag, className = '', dropProps }) {
  const Icon = taskIcons[task.kind] || ClipboardList
  const state = taskState(task, now)
  const client = clients.find(entry => entry._id === task.client)?.title
  const ms = timeSpent(task, '', now)
  return <div className={'wb-card wb-' + state.key + (task.priority && !['done', 'review'].includes(state.key) ? ' wb-important' : '') + ' ' + className} draggable={Boolean(canArrange && drag)}
    onDragStart={drag && (event => drag.start(event, task))} onDragEnd={drag?.end} {...dropProps}>
    <button type="button" className="wb-open" onClick={() => open(task)}>
      <span className="wb-title">{number && <b className="wb-number">{number}</b>}<span>{task.title}</span></span>
      <span className="wb-meta"><Icon size={13} aria-hidden="true" /><span>{client || taskKinds[task.kind || 'other']}</span></span>
      <span className="wb-meta"><Clock3 size={13} aria-hidden="true" /><span>{showDate ? dueLabel(task) : clockLabel(task.time)}{ms > 60_000 && ' · ' + duration(ms) + ' spent'}</span></span>
      <SentCount task={task} />
      {(task.priority || state.label) && <span className="wb-tags">{task.priority && <i className="wb-tag wb-tag-important">Priority</i>}{state.label && <i className={'wb-tag wb-tag-' + state.key}>{state.label}</i>}</span>}
    </button>
    {setPriority && !['done', 'review'].includes(state.key) && <button type="button" className="icon-button wb-star" aria-pressed={Boolean(task.priority)} title={task.priority ? 'Remove priority' : 'Make priority'}
      aria-label={(task.priority ? 'Remove priority from ' : 'Make priority: ') + task.title} onClick={() => setPriority(task, !task.priority)}><Star size={15} fill={task.priority ? 'currentColor' : 'none'} /></button>}
  </div>
}
