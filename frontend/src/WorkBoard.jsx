import React, { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react'
import { isContentMaker } from '../../shared/content-calendar.js'
import { inOrder, isCameraWorker, isLate, isOpen, personReport, rankBetween, taskKinds } from '../../shared/work.js'
import { Avatar, Empty, formatDate, today } from './ui.jsx'
import { TaskCard } from './WorkCard.jsx'

export const addDays = (date, count) => new Date(Date.parse(date + 'T00:00:00Z') + count * 86_400_000).toISOString().slice(0, 10)
const weekStart = date => addDays(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7))
const dayName = date => new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })

// Editors and designers are always shown. Others appear once they have work.
function usePeople(team, tasks, person) {
  return useMemo(() => {
    const busy = new Set(tasks.filter(isOpen).flatMap(task => task.assignees))
    return team.filter(entry => entry.active !== false && (person ? entry._id === person : busy.has(entry._id) || (isContentMaker(entry) && !isCameraWorker(entry))))
  }, [team, tasks, person])
}
export function BoardFilters({ team, tasks, clients, filters, setFilters }) {
  const people = usePeople(team, tasks, '')
  const set = key => event => setFilters({ ...filters, [key]: event.target.value })
  return <><label className="cc-filter">Person<select value={filters.person} onChange={set('person')}><option value="">Everyone</option>{people.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select></label>
    <label className="cc-filter">Client<select value={filters.client} onChange={set('client')}><option value="">All clients</option>{clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>
    <label className="cc-filter">Type<select value={filters.kind} onChange={set('kind')}><option value="">All types</option>{Object.entries(taskKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label></>
}
function useDrag(move) {
  const [dragging, setDragging] = useState(null)
  const [over, setOver] = useState('')
  const end = () => { setDragging(null); setOver('') }
  return { dragging, over, setOver, end,
    from: owner => ({ start: (event, task) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', task.title); setDragging({ task, owner }) }, end }),
    zone: (key, target) => dragging ? { onDragOver: event => { event.preventDefault(); if (over !== key) setOver(key) }, onDrop: event => { event.preventDefault(); event.stopPropagation(); const { task, owner } = dragging; end(); move(task, { from: owner, ...target(task) }) } } : {} }
}
function PersonHead({ person, report, late, showLate }) {
  return <div className="wb-person"><Avatar person={person} /><div><strong>{person.name}</strong><span>{report.done} of {report.given} done this month</span>
    <progress max={Math.max(report.given, 1)} value={report.done} aria-label={person.name + ': work done this month'} />
    {late > 0 && <button type="button" className="wb-late-link" onClick={showLate}>{late} late</button>}</div></div>
}

// Everyone's work, day by day. Cards move between days and people.
export function WeekBoard({ team, tasks, allTasks, clients, filters, now, open, move, setPriority, canArrange, showLineUp }) {
  const [start, setStart] = useState(() => weekStart(today()))
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index))
  const people = usePeople(team, allTasks, filters.person)
  const drag = useDrag(move)
  const month = today().slice(0, 7)
  const waiting = tasks.filter(task => !task.assignees.length && isOpen(task)).sort(inOrder)
  return <div className="wb-layout">
    <section className="panel wb-panel">
      <div className="toolbar wb-week"><button type="button" className="icon-button" aria-label="Previous week" onClick={() => setStart(addDays(start, -7))}><ChevronLeft size={19} /></button>
        <strong>{formatDate(days[0]).replace(/ \d{4}$/, '')} to {formatDate(days[6])}</strong>
        <button type="button" className="icon-button" aria-label="Next week" onClick={() => setStart(addDays(start, 7))}><ChevronRight size={19} /></button>
        {start !== weekStart(today()) && <button type="button" className="text-button" onClick={() => setStart(weekStart(today()))}>This week</button>}</div>
      {people.length ? <div className="wb-scroll"><table className={'wb-grid' + (drag.dragging ? ' wb-dropping' : '')}><thead><tr><th scope="col">Person</th>
        {days.map(date => <th scope="col" key={date} className={date === today() ? 'wb-today' : ''}><span>{dayName(date)}</span> {Number(date.slice(-2))}</th>)}</tr></thead>
        <tbody>{people.map(person => { const own = tasks.filter(task => task.assignees.includes(person._id)); return <tr key={person._id}>
          <th scope="row"><PersonHead person={person} report={personReport(allTasks, person._id, month, now)} late={own.filter(task => isLate(task, now)).length} showLate={() => showLineUp(person._id)} /></th>
          {days.map(date => { const key = person._id + date; return <td key={date} className={(date === today() ? 'wb-today' : '') + (drag.over === key ? ' wb-over' : '')} {...drag.zone(key, () => ({ to: person._id, deadline: date }))}>
            {own.filter(task => task.deadline === date).sort((a, b) => Number(!isOpen(a)) - Number(!isOpen(b)) || inOrder(a, b)).map(task => <TaskCard key={task._id} task={task} clients={clients} now={now} open={open} canArrange={canArrange && isOpen(task)} setPriority={canArrange ? setPriority : undefined} drag={drag.from(person._id)} />)}</td> })}
        </tr> })}</tbody></table></div> : <Empty title="No one to show" text="Add editors and designers in Users & roles, or give someone a task." />}
    </section>
    <aside className={'panel wb-unassigned' + (drag.over === 'none' ? ' wb-over' : '')} aria-label="Unassigned work" {...drag.zone('none', () => ({ to: '' }))}>
      <h2><Inbox size={18} aria-hidden="true" />Unassigned <span>{waiting.length}</span></h2>
      <p>{!waiting.length ? 'Everything has a person. Drop work here to take it away from someone.' : canArrange ? 'Drag work onto a person and a day. Drop it back here to take it away.' : 'Work that nobody has yet.'}</p>
      {waiting.length > 0 && <div className="wb-stack">{waiting.map(task => <TaskCard key={task._id} task={task} clients={clients} now={now} showDate open={open} canArrange={canArrange} setPriority={canArrange ? setPriority : undefined} drag={drag.from('')} />)}</div>}
    </aside>
  </div>
}

// Each person's work in the order they should do it. Dropping a card on another puts it before that card.
export function LineUp({ team, tasks, allTasks, clients, filters, now, open, move, setPriority, canArrange }) {
  const people = usePeople(team, allTasks, filters.person)
  const drag = useDrag(move)
  const month = today().slice(0, 7)
  const columns = [...(filters.person ? [] : [{ _id: '', name: 'Unassigned' }]), ...people]
  const place = (list, index, task) => {
    // Priority work always stays above the rest, so a card finds its place among its own kind.
    const same = entry => entry._id !== task._id && Boolean(entry.priority) === Boolean(task.priority)
    const group = list.filter(same), at = list.slice(0, index).filter(same).length
    return rankBetween(group[at - 1], group[at])
  }
  return <div className="wb-columns">{columns.map(person => {
    const own = tasks.filter(task => person._id ? task.assignees.includes(person._id) : !task.assignees.length)
    const list = own.filter(isOpen).sort(inOrder), review = own.filter(task => task.status === 'In review')
    const key = person._id || 'none'
    return <section key={key} className={'panel wb-column' + (drag.over === key ? ' wb-over' : '')} aria-label={person.name} {...drag.zone(key, task => ({ to: person._id, rank: place(list, list.length, task) }))}>
      {person._id ? <PersonHead person={person} report={personReport(allTasks, person._id, month, now)} late={0} /> : <h2 className="wb-column-title"><Inbox size={18} aria-hidden="true" />Unassigned <span>{list.length}</span></h2>}
      <div className="wb-stack">{list.map((task, index) => <TaskCard key={task._id} task={task} number={person._id ? index + 1 : undefined} clients={clients} now={now} showDate open={open} canArrange={canArrange} setPriority={canArrange ? setPriority : undefined}
        drag={drag.from(person._id)} className={drag.over === key + task._id ? 'wb-before' : ''}
        dropProps={drag.dragging && drag.dragging.task._id !== task._id ? { ...drag.zone(key + task._id, moved => ({ to: person._id, rank: place(list, index, moved) })), onDragOver: event => { event.preventDefault(); event.stopPropagation(); if (drag.over !== key + task._id) drag.setOver(key + task._id) } } : undefined} />)}
        {!list.length && <p className="wb-none">{person._id ? 'Nothing in line.' : 'Everything has a person.'}</p>}</div>
      {!!review.length && <details className="wb-review"><summary>{review.length} waiting for approval</summary><div className="wb-stack">{review.map(task => <TaskCard key={task._id} task={task} clients={clients} now={now} showDate open={open} />)}</div></details>}
    </section>
  })}</div>
}
