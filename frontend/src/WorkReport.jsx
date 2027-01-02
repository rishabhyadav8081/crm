import React, { useCallback, useEffect, useState } from 'react'
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react'
import { duration, planLabel, taskKinds } from '../../shared/work.js'
import { api, Badge, Dialog, Empty, formatMonth, MonthPicker, Person, today } from './ui.jsx'
import { clockLabel } from './WorkCard.jsx'
import './bulk.css'

export function WorkReport({ showPerson }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    api('/work/report?month=' + month).then(rows => { if (current) { setData({ month, rows }); setError('') } }).catch(problem => { if (current) setError(problem.message) })
    return () => { current = false }
  }, [month])
  const rows = data?.month === month ? data.rows.filter(row => row.given || row.steps || row.ms).sort((a, b) => b.done - a.done || b.given - a.given) : null
  const total = key => rows.reduce((sum, row) => sum + row[key], 0)
  const percent = (part, whole) => whole ? Math.round(part / whole * 100) + '%' : '-'
  return <><section className="panel"><div className="toolbar"><MonthPicker label="Report month" value={month} onChange={setMonth} /></div>
    {error && <p className="error" role="alert">{error}</p>}
    {rows?.length ? <><dl className="wb-numbers wb-report-numbers"><div><dt>Work given</dt><dd>{total('given')}</dd></div><div><dt>Done</dt><dd>{total('done')}</dd></div><div><dt>On time</dt><dd>{percent(total('onTime'), total('timed'))}</dd></div><div><dt>Late now</dt><dd className={total('late') ? 'overdue' : ''}>{total('late')}</dd></div></dl>
      <div className="table-scroll mobile-records wb-report"><table role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader">Person</th><th role="columnheader">Done</th><th role="columnheader">On time</th><th role="columnheader">Late now</th><th role="columnheader">Sent back</th><th role="columnheader">Time worked</th><th role="columnheader">Average</th><th role="columnheader">Project steps</th></tr></thead>
        <tbody role="rowgroup">{rows.map(row => <tr role="row" key={row._id}><th role="rowheader" scope="row"><button type="button" className="row-title" onClick={() => showPerson(row._id)}><Person team={[row]} id={row._id} /></button>
          <small>{Object.entries(row.kinds).filter(([, count]) => count).map(([kind, count]) => count + ' ' + taskKinds[kind].toLowerCase()).join(', ')}</small></th>
          <td role="cell" data-label="Done"><span>{row.done} of {row.given}</span><progress max={Math.max(row.given, 1)} value={row.done} aria-label="Work done" /></td>
          <td role="cell" data-label="On time">{percent(row.onTime, row.timed)}</td><td role="cell" data-label="Late now" className={row.late ? 'overdue' : ''}>{row.late}</td><td role="cell" data-label="Sent back">{row.sentBack}</td>
          <td role="cell" data-label="Time worked">{row.ms > 60_000 ? duration(row.ms) : '-'}</td><td role="cell" data-label="Average">{row.done && row.ms > 60_000 ? duration(row.ms / row.done) : '-'}</td><td role="cell" data-label="Project steps">{row.steps}</td></tr>)}</tbody></table></div></>
      : rows ? <Empty title={'No work is due in ' + formatMonth(month)} /> : !error && <div className="empty" role="status">Loading…</div>}
  </section>
  <p className="wb-note">This counts work by its deadline month. On time means the first hand-in came before the deadline. Time counts only while someone has pressed Start, up to 10 hours in one go. Project steps are the stages finished in Projects.</p></>
}

function FixedForm({ plan, client, clients, people, close, saved }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [kind, setKind] = useState(plan?.kind || 'graphic')
  const [set, setSet] = useState(plan?.setOf > 1)
  const [together, setTogether] = useState(plan ? Boolean(plan.together) : true)
  const thisMonth = today().slice(0, 7)
  const next = new Date(thisMonth + '-15T00:00:00Z'); next.setUTCMonth(next.getUTCMonth() + 1)
  const nextMonth = next.toISOString().slice(0, 7), used = Boolean(plan?.month)
  async function submit(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true); setError('')
    try {
      await api('/fixed-work' + (plan ? '/' + plan._id : ''), plan ? 'PATCH' : 'POST', { client: client?._id || form.client || plan.client, kind, setOf: Number(form.setOf) || 1, name: form.name, quantity: Number(form.quantity), assignee: form.assignee, time: form.time, together, dueDay: Number(form.dueDay) || plan?.dueDay || 10, active: plan ? form.active === 'on' : true, startMonth: form.startMonth || plan.startMonth })
      await saved()
    } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title={plan ? 'Edit fixed work' : 'Add fixed monthly work'} close={close} busy={working}><form className="form-grid" onSubmit={submit}>
    {!client && <label>Client<select name="client" required disabled={used} defaultValue={plan?.client || ''}><option value="">Select client</option>{clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>}
    <label>Type<select disabled={used} value={kind + (kind === 'graphic' && set ? '-set' : '')} onChange={event => { const [next, sets] = event.target.value.split('-'); setKind(next); setSet(Boolean(sets)) }}><option value="graphic">Single creative</option><option value="graphic-set">Creative set (carousel)</option>{Object.entries(taskKinds).filter(([key]) => key !== 'graphic').map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    {kind === 'graphic' && set && <label>Posts in each set<input name="setOf" type="number" min={2} max={20} required defaultValue={plan?.setOf > 1 ? plan.setOf : 4} /></label>}
    <label>{kind === 'graphic' && set ? 'How many sets each month' : 'How many each month'}<input name="quantity" type="number" min={1} max={100} required defaultValue={plan?.quantity || 12} /></label>
    <label className="wide">How should it appear?<select value={together ? 'one' : 'each'} onChange={event => setTogether(event.target.value === 'one')}><option value="one">One combined monthly task</option><option value="each">Separate task for each one</option></select></label>
    {together && <label>Due on day<small>Of every month</small><input name="dueDay" type="number" min={1} max={31} required defaultValue={plan?.dueDay || 10} /></label>}
    <label>Due time<input name="time" type="time" required defaultValue={plan?.time || '18:00'} /></label>
    <label className="wide">Give to<select name="assignee" defaultValue={plan?.assignee || ''}><option value="">Nobody yet, put in Unassigned</option>{people.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}</select></label>
    <label>Name on the task<small>Optional</small><input name="name" maxLength={60} defaultValue={plan?.name} placeholder="Creative" /></label>
    {!plan && <label>Start<select name="startMonth" defaultValue={Number(today().slice(-2)) > 20 ? nextMonth : thisMonth}><option value={thisMonth}>{formatMonth(thisMonth)}, now</option><option value={nextMonth}>{formatMonth(nextMonth)}</option></select></label>}
    {plan && <label className="wide ci-check"><input type="checkbox" name="active" defaultChecked={plan.active} />Create this work every month</label>}
    <p className="wide wb-note">{together ? 'The CRM creates one task at the start of each month. The designer uploads everything to it, all at once or in parts. If the day has already passed, it is due at the end of the month.' : 'The CRM creates the tasks at the start of each month and spreads the deadlines from Monday to Saturday.'} {plan && used && together && !plan.together && 'This month’s tasks that nobody has started are combined now. '}{plan && 'A higher number adds tasks this month. A lower number counts from next month.'}</p>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : 'Save'}</button></div>
  </form></Dialog>
}
// Shows every client, or one client on their own page. `plans` are given to someone who can only look.
export function FixedWork({ client: only, clients, team, reload, plans: given }) {
  const [loaded, setPlans] = useState(null)
  const plans = given || (only ? loaded?.filter(plan => plan.client === only._id) : loaded)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(() => api('/fixed-work').then(value => { setPlans(value); setError('') }).catch(problem => setError(problem.message)), [])
  useEffect(() => { if (!given) void load() }, [load, given])
  const name = id => clients.find(client => client._id === id)?.title || 'Deleted client'
  const groups = [...new Set((plans || []).map(plan => plan.client))].sort((a, b) => name(a).localeCompare(name(b)))
  async function remove(plan) {
    try { await api('/fixed-work/' + plan._id, 'DELETE'); setDialog(null); await load() } catch (problem) { setDialog(null); setError(problem.message) }
  }
  const loose = given || only ? [] : (plans || []).filter(plan => !plan.together && plan.quantity > 1 && ['graphic', 'story'].includes(plan.kind))
  async function combine(event) {
    event.preventDefault()
    const dueDay = Number(new FormData(event.currentTarget).get('dueDay'))
    try { const result = await api('/fixed-work/combine', 'POST', { dueDay }); setDialog(null); setNotice(result.combined ? result.combined + ' separate tasks were put into combined ones.' : 'From now on these come as one task for each client.'); await Promise.all([load(), reload()]) } catch (problem) { setDialog(null); setError(problem.message) }
  }
  return <section className="panel"><div className="panel-head"><div><h2>{only ? 'Every month' : 'Fixed monthly work'}</h2><p>{only ? 'Creatives, sets, reels, videos and stories this client gets.' : 'What each client gets every month.'} The CRM creates these tasks for you.</p></div>
    {!given && <button type="button" className="button primary" onClick={() => setDialog({})}><Plus size={16} />{only ? 'Add monthly content' : 'Add fixed work'}</button>}</div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {loose.length > 0 && <div className="tr-box"><p><strong>Creatives and stories come as separate tasks for {new Set(loose.map(plan => plan.client)).size} {new Set(loose.map(plan => plan.client)).size === 1 ? 'client' : 'clients'}.</strong> Combine them to get one card for each client, with its own progress.</p><div><button type="button" className="button primary" onClick={() => setDialog({ combine: true })}><Layers size={15} />Combine them</button></div></div>}
    {plans?.length ? groups.map(client => <div className="fw-client" key={client}>{!only && <h3>{name(client)}</h3>}<ul>{plans.filter(plan => plan.client === client).map(plan => <li key={plan._id}>
      <strong>{planLabel(plan)}: {plan.quantity} a month{plan.setOf > 1 && <small>{plan.setOf} posts in each set</small>}</strong><span>{plan.assignee ? <Person team={team} id={plan.assignee} /> : 'Unassigned box'}</span><span>{plan.together ? 'One task, due on day ' + (plan.dueDay || 10) : 'Separate tasks'}, {clockLabel(plan.time)}</span>
      <span>{!plan.active ? <Badge status="Paused" /> : plan.month ? 'Created for ' + formatMonth(plan.month) : 'Starts ' + formatMonth(plan.startMonth)}</span>
      {!given && <div><button type="button" className="icon-button" aria-label={'Edit ' + planLabel(plan) + ' for ' + name(client)} onClick={() => setDialog({ plan })}><Pencil size={15} /></button>
        <button type="button" className="icon-button" aria-label={'Delete ' + planLabel(plan) + ' for ' + name(client)} onClick={() => setDialog({ remove: plan })}><Trash2 size={15} /></button></div>}</li>)}</ul></div>)
      : plans ? <Empty title="No fixed work yet" text={given ? '' : 'For example, 12 creatives, 12 stories and 5 videos every month.'} /> : !error && <div className="empty" role="status">Loading…</div>}
    {dialog?.combine && <Dialog title="Combine creatives and stories" close={() => setDialog(null)} className="cc-dialog"><form className="form-grid" onSubmit={combine}>
      <p className="wide">This month’s tasks that nobody has started become one task for each client and person. Work that was started or sent stays as it is. From next month, only the combined task is created.</p>
      <label className="wide">Due on day<small>Of every month. If it has already passed, this month is due on the last day.</small><input name="dueDay" type="number" min={1} max={31} required defaultValue={10} /></label>
      <div className="dialog-actions wide"><button type="button" className="button secondary" onClick={() => setDialog(null)}>Cancel</button><button className="button primary">Combine</button></div></form></Dialog>}
    {dialog && !dialog.remove && !dialog.combine && <FixedForm plan={dialog.plan} client={only} clients={clients} people={team.filter(person => person.active !== false)} close={() => setDialog(null)} saved={async () => { setDialog(null); await Promise.all([load(), reload()]) }} />}
    {dialog?.remove && <Dialog title="Stop this fixed work?" close={() => setDialog(null)}><div className="detail-body"><p>No new tasks will be created. Tasks that already exist stay on the board.</p><div className="dialog-actions"><button type="button" className="button secondary" onClick={() => setDialog(null)}>Keep</button><button type="button" className="button project-delete-confirm" onClick={() => remove(dialog.remove)}>Stop and delete</button></div></div></Dialog>}
  </section>
}
