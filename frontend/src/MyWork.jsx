import React, { useEffect, useState } from 'react'
import { Check, Pause, Play, Upload } from 'lucide-react'
import { duration, inOrder, isCombined, isLate, isOpen, isRunning, needsFiles, personReport, suitsTask, taskKinds, timeSpent } from '../../shared/work.js'
import { api, Empty, today } from './ui.jsx'
import { dueLabel, SentCount, TaskCard, taskIcons, taskState } from './WorkCard.jsx'

// One person's work, in order. The first one is what to do now.
export function MyWork({ user, tasks, clients, now, open, update, busy }) {
  const [saved, setSaved] = useState([])
  useEffect(() => { api('/saved-work').then(setSaved).catch(() => {}) }, [tasks])
  const savedFor = task => needsFiles(task) ? saved.filter(item => item.client === task.client && suitsTask(item, task)).reduce((total, item) => total + item.files, 0) : 0
  const own = tasks.filter(task => task.assignees.includes(user._id))
  const list = own.filter(isOpen).sort(inOrder)
  const review = own.filter(task => task.status === 'In review')
  const month = today().slice(0, 7)
  const report = personReport(own, user._id, month, now)
  const done = own.filter(task => task.status === 'Complete' && task.deadline.startsWith(month)).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''))
  return <>
    <dl className="wb-numbers"><div><dt>In line</dt><dd>{list.length}</dd></div><div><dt>Late</dt><dd className={list.some(task => isLate(task, now)) ? 'overdue' : ''}>{list.filter(task => isLate(task, now)).length}</dd></div>
      <div><dt>Waiting for approval</dt><dd>{review.length}</dd></div><div><dt>Done this month</dt><dd>{report.done} of {report.given}</dd></div></dl>
    {list.length ? <ol className="mw-list">{list.map((task, index) => {
      const Icon = taskIcons[task.kind] || taskIcons.other, state = taskState(task, now), running = isRunning(task, user._id), ms = timeSpent(task, user._id, now)
      const comment = task.rework && task.activity.findLast?.(entry => entry.kind === 'Changes needed')?.text
      return <li key={task._id} className={'panel' + (task.priority ? ' wb-important' : '') + (index === 0 ? ' mw-first' : '')}>
        <b className="wb-number">{index + 1}</b>
        <button type="button" className="mw-main" onClick={() => open(task)}><strong>{task.title}</strong>
          <span className="wb-meta"><Icon size={14} aria-hidden="true" /><span>{taskKinds[task.kind || 'other']}{task.client && ' · ' + (clients.find(client => client._id === task.client)?.title || 'Client')} · Due {dueLabel(task)}</span></span>
          <SentCount task={task} />
          {(task.priority || state.label) && <span className="wb-tags">{task.priority && <i className="wb-tag wb-tag-important">Priority</i>}{state.label && <i className={'wb-tag wb-tag-' + state.key}>{state.label}</i>}</span>}
          {savedFor(task) > 0 && <span className="sw-hint">{savedFor(task)} saved {savedFor(task) === 1 ? 'file' : 'files'} can be used here</span>}
          {comment && <span className="mw-comment">{comment}</span>}</button>
        <div className="mw-actions"><span className="mw-time">{ms > 60_000 || running ? duration(ms) : ''}</span>
          {running ? <button type="button" className="button secondary" disabled={busy} onClick={() => update(task, { action: 'timer', running: false })}><Pause size={15} />Pause</button>
            : <button type="button" className={'button ' + (index === 0 ? 'primary' : 'secondary')} disabled={busy} onClick={() => update(task, { action: 'timer', running: true })}><Play size={15} />{ms > 0 ? 'Continue' : 'Start'}</button>}
          {needsFiles(task) ? <button type="button" className="button secondary" onClick={() => open(task)}><Upload size={15} />{isCombined(task) ? 'Upload' : 'Send files'}</button>
            : <button type="button" className="button secondary" disabled={busy} onClick={() => update(task, { action: 'status', status: 'Complete' })}><Check size={15} />Done</button>}</div>
      </li>
    })}</ol> : <section className="panel"><Empty title="Nothing in line" text="New work appears here in the order to do it." /></section>}
    {!!review.length && <section className="mw-section"><h2>Waiting for approval</h2><div className="mw-cards">{review.map(task => <TaskCard key={task._id} task={task} clients={clients} now={now} showDate open={open} />)}</div></section>}
    {!!done.length && <section className="mw-section"><h2>Done this month</h2><div className="mw-cards">{done.map(task => <TaskCard key={task._id} task={task} clients={clients} now={now} showDate open={open} />)}</div></section>}
  </>
}
