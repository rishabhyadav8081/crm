import { onlyCamera } from '../../shared/work.js'
import { TransferWork } from './Transfers.jsx'
import { ProjectTasks } from './ProjectTasks.jsx'
import { management, accountsAccess } from '../../shared/workspace.js'
import { useSelectDelete } from './SelectDelete.jsx'
import React, { useEffect, useState } from 'react'
import { ArrowUpRight, Download, Pencil, Plus, Search, RefreshCw, ClipboardCheck, Play, CheckCircle2, Share2 } from 'lucide-react'
import { ClientProfiles } from './SocialAccounts.jsx'
import { assignments, billBalance, billPaid, billStatus, contributorSubmitted, currentHandoff, paymentMethods, projectOwner, projectStepState, sections, stages, substageKey } from '../../shared/workspace.js'
import { amount, api, Badge, dateKey, Dialog, Empty, formatDate, formatMonth, MoneyInput, MonthPicker, nameOf, Person, paise, sum, titleOf, today, latestFirst, RowNumber } from './ui.jsx'

import { campaignEstimate, resourceAllocations } from '../../shared/campaigns.js'
import { calendarDate, vendorPayments } from './accounts-data.js'
import { DriveFiles } from './HandoffFiles.jsx'
import { HandoffForm } from './HandoffForm.jsx'
import { WorkflowPath } from './Workflow.jsx'

function BudgetPie({ spent, limit }) {
  const overBudget = spent > limit
  const share = Math.min(spent, limit) / Math.max(spent, limit) * 100
  const second = overBudget ? 'over' : 'remaining'
  const usage = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 }).format(spent / limit)
  return <figure className="budget-breakdown">
    <div className="budget-pie" style={{
      background: `conic-gradient(var(--budget-spent) 0 ${share}%, var(--budget-${second}) ${share}% 100%)`
    }}>
      <div className="budget-pie-center"><strong>{usage}</strong><span>of budget used</span></div>
    </div>
    <figcaption>
      <h3>Budget usage</h3>
      <ul>
        <li><span className="budget-swatch" aria-hidden="true" />{overBudget ? 'Within budget' : 'Spent'}</li>
        <li><span className={'budget-swatch ' + second} aria-hidden="true" />{overBudget ? 'Over budget' : 'Remaining'}</li>
      </ul>
    </figcaption>
  </figure>
}

function ExpensesSummary({ month, setMonth, items, refreshKey, user, vendors, payments, vendor, setVendor }) {
  const [loadedBudget, setBudget] = useState(null)
  const [plans, setPlans] = useState(null)
  const [plansUnavailable, setPlansUnavailable] = useState(false)
  useEffect(() => {
    let active = true
    api('/campaign-plans').then(value => {
      if (active) { setPlans(value); setPlansUnavailable(false) }
    }).catch(() => { if (active) setPlansUnavailable(true) })
    return () => { active = false }
  }, [refreshKey])
  const [resolvedMonth, setResolvedMonth] = useState('')
  const budget = loadedBudget?.month === month ? loadedBudget : null
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [working, setWorking] = useState(false)
  useEffect(() => {
    let current = true
    setBudget(null)
    setError('')
    setResolvedMonth('')
    api('/budget/' + month).then(value => {
      if (current) { setBudget(value); setResolvedMonth(month) }
    })
      .catch(problem => { if (current) setError(problem.message) })
    return () => { current = false }
  }, [month, refreshKey])
  async function save(event) {
    event.preventDefault()
    setWorking(true)
    setError('')
    try {
      const form = new FormData(event.currentTarget)
      const vendorBudgets = vendors.map(item => ({ vendor: item._id, amount: paise(form.get('budget-' + item._id) || '0') }))
        .filter(item => item.amount > 0)
      setBudget(await api('/budget/' + month, 'PUT', { amount: paise(form.get('budget') || '0'), vendorBudgets }))
      setEditing(false)
    } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  const selection = useSelectDelete({ enabled: user.role === 'admin', selectLabel: 'Select budget',
    items: budget?.month === month ? [{ ...budget, title: 'Budget for ' + formatMonth(month) }] : [],
    path: item => '/budget/' + item.month,
    refresh: removed => { if (removed.includes(budget?._id)) setBudget(null) } })
  const allocations = new Map((budget?.vendorBudgets || []).map(item => [item.vendor, item.amount]))
  const direct = sum(items)
  const campaignBudget = plans?.reduce((total, plan) =>
    (plan.date || calendarDate(plan.createdAt)).startsWith(month) ? total + campaignEstimate(plan.lines) : total, 0)
  const vendorBudget = [...allocations.values()].reduce((total, value) => total + value, 0)
  const limit = vendor ? allocations.get(vendor) || 0 : (budget?.amount || 0) + vendorBudget
  const total = (vendor ? 0 : direct) + sum(payments)
  const over = limit > 0 && total > limit
  const campaigns = new Map()
  for (const item of items) campaigns.set(item.campaign || 'General', (campaigns.get(item.campaign || 'General') || 0) + item.amount)
  return <section className="panel expense-summary">
    <div className="panel-head monthly-spending-head"><h2>Monthly spending</h2>
      <div className="accounts-actions">
        <MonthPicker label="Expense month" value={month} onChange={value => { setEditing(false); setMonth(value) }} />
        <select aria-label="Filter monthly spending by vendor" value={vendor} onChange={event => setVendor(event.target.value)}>
          <option value="">All spending</option>{vendors.map(item => <option key={item._id} value={item._id}>{item.title}</option>)}
        </select>
        <button className="button secondary" disabled={resolvedMonth !== month} onClick={() => { setError(''); setEditing(true) }}><Pencil size={15} />{budget ? 'Edit budget' : 'Set budget'}</button>
      </div>
    </div>
    <div className={'monthly-spending-body' + (limit > 0 ? ' has-budget' : '')}>
      <div className="monthly-spending-details">
        <dl className="monthly-spending-totals">
          <div><dt>{vendor ? 'Vendor payments' : 'Total spent'}</dt><dd>{amount(total)}</dd>
          </div>
          {!vendor && <div><dt>Direct expenses</dt><dd>{amount(direct)}</dd></div>}
          {!vendor && <div><dt>Vendor expenses paid</dt><dd>{amount(sum(payments))}</dd></div>}
          <div><dt>{budget && selection.checkbox({ ...budget, title: 'Budget for ' + formatMonth(month) })} {vendor ? 'Vendor budget' : 'Total budget'}</dt>
            <dd>{limit ? amount(limit) : '—'}</dd>
            {!vendor && budget && <small>{amount(budget.amount)} direct · {amount(vendorBudget)} vendor</small>}
            {!vendor && <small>{plansUnavailable ? 'Campaign estimates unavailable' : campaignBudget == null
              ? 'Loading campaign estimates…' : amount(campaignBudget) + ' planned across campaigns'}</small>}</div>
          <div className={over ? 'over-budget' : ''}>
            <dt>{over ? 'Over budget' : 'Budget remaining'}</dt>
            <dd>{limit ? amount(Math.abs(limit - total)) : '—'}</dd>
          </div>
        </dl>
        {((!vendor && campaigns.size > 0) || (user.role === 'admin' && budget)) && <div className="monthly-spending-footer">
          {!vendor && !!campaigns.size && <div className="campaigns">{[...campaigns.entries()].sort((a, b) => b[1] - a[1]).map(([campaign, value]) =>
            <span key={campaign}>{campaign} <strong>{amount(value)}</strong></span>)}</div>}
          {user.role === 'admin' && budget && selection.controls}
        </div>}
        {selection.feedback}
      </div>
      {limit > 0 && <BudgetPie spent={total} limit={limit} />}
    </div>
    {error && !editing && <p className="error" role="alert">{error}</p>}
    {editing && <Dialog title="Set monthly budget" busy={working} close={() => setEditing(false)}><form className="form-grid" onSubmit={save}>
      <label className="wide">Direct expenses budget for {formatMonth(month)} (₹)<MoneyInput name="budget" value={budget?.amount} required={false} allowZero /></label>
      {!!vendors.length && <h3 className="wide">Vendor allocations</h3>}
      {vendors.map(item => <label key={item._id}>{item.title} (₹)
        <MoneyInput name={'budget-' + item._id} value={allocations.get(item._id)} required={false} allowZero />
      </label>)}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={() => setEditing(false)}>Cancel</button><button className="button primary" disabled={working}>Save budget</button></div>
    </form></Dialog>}
  </section>

}
export function RecordsView({ section, vendorId, expenseMonth, setExpenseMonth, data, team, user, add, open, refreshKey, reload }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [expenseOrder, setExpenseOrder] = useState('latest')
  const [spendingType, setSpendingType] = useState('')
  const [projectView, setProjectView] = useState('recent')
  const [dateField, setDateField] = useState('createdAt')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [ownerFilter, setOwnerFilter] = useState('')
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(expenseMonth || '') && Number(expenseMonth.slice(0, 4)) >= 1001 && Number(expenseMonth.slice(0, 4)) <= 9998 ? expenseMonth : today().slice(0, 7)
  const [expenseVendor, setExpenseVendor] = useState('')
  const [vendor, setVendor] = useState(vendorId || '')
  const { label, singular, description } = sections[section]
  const manage = (['bills', 'expenses', 'vendors'].includes(section) ? accountsAccess(user) : management(user))
  const archive = section === 'projects' && manage && projectView === 'all'
  let items = data[section]
  const directExpenses = section === 'expenses' ? items.filter(item => item.date?.startsWith(month)) : []
  const payments = section === 'expenses' ? vendorPayments(data.bills).filter(payment =>
    payment.date?.startsWith(month) && (!expenseVendor || payment.bill.vendor === expenseVendor)) : []
  if (section === 'expenses') items = [
    ...(!expenseVendor && spendingType !== 'payment' ? directExpenses : []),
    ...(expenseVendor || spendingType !== 'direct' ? payments.map(payment => ({
      _id: 'payment/' + payment.bill._id + '/' + payment._id,
      title: payment.bill.title, amount: payment.amount, date: payment.date, bill: payment.bill,
      category: titleOf(data.vendors, payment.bill.vendor), campaign: payment.bill.campaign,
      reference: payment.reference, method: payment.method
    })) : [])
  ]
  if (section === 'projects' && projectView !== 'all') {
    const ids = new Set(projectView === 'recent' ? data.recentProjectIds : data.assignedProjectIds)
    items = items.filter(item => ids.has(item._id))
  }
  const statusOptions = {
    projects: [...new Set([...stages, ...items.map(item => item.status).filter(Boolean)])], bills: ['Unpaid', 'Partially paid', 'Overdue', 'Paid']
  }[section]
  const columns = {
    projects: ['Project', 'Current owner', 'Deadline', 'Stage'],
    clients: ['Company', 'Contact', 'Email', 'Phone'],
    vendors: ['Vendor', 'Contact', 'Category', 'Outstanding'],
    bills: ['Invoice', 'Due date', 'Total', 'Balance', 'Status'],
    expenses: ['Entry', 'Type', 'Category / vendor', 'Campaign', 'Date', 'Amount']
  }[section]
  const mobileColumns = {
    projects: ['Current owner', 'Deadline', 'Stage'],
    clients: ['Contact', 'Phone'],
    vendors: ['Contact', 'Outstanding'],
    bills: ['Due date', 'Balance', 'Status'],
    expenses: ['Type', 'Date', 'Amount']
  }[section]
  const reference = item => section === 'projects' ? titleOf(data.clients, item.client) : section === 'bills' ? titleOf(data.vendors, item.vendor) : ''
  const search = query.trim().toLowerCase()
  const now = today()
  const vendorBalances = new Map()
  if (section === 'vendors') for (const bill of data.bills) {
    vendorBalances.set(bill.vendor, (vendorBalances.get(bill.vendor) || 0) + billBalance(bill))
  }
  const filtered = items.filter(item => {
    if (status && (section === 'bills' ? billStatus(item, now) : item.status) !== status) return false
    if (section === 'bills' && vendor && item.vendor !== vendor) return false
    if (archive) {
      const value = item[dateField]
      const date = dateField === 'createdAt' && value
        ? dateKey(new Date(value)) : value
      if ((from || to) && (!date || (from && date < from) || (to && date > to))) return false
      if (ownerFilter && !(item.workflow?.length
        ? item.workflow.some(stage => stage.assignee === ownerFilter || stage.contributors?.some(person => person.assignee === ownerFilter))
        : assignments.some(key => item[key] === ownerFilter))) return false
    }
    return [item.title, ...resourceAllocations(item).map(resource => resource.resource), item.category, item.gstin, item.reference, item.method, item.campaign, item.contact, item.email, item.phone, reference(item)]
      .some(value => value?.toLowerCase().includes(search))
  }).sort((a, b) => section === 'expenses'
    ? (expenseOrder === 'oldest' ? latestFirst(b, a, 'date') : latestFirst(a, b, 'date'))
    : latestFirst(a, b))
  function cells(item) {
    if (section === 'projects') return [
      <Person team={team} id={projectOwner(item)} />,
      <span className={item.status !== 'Complete' && item.deadline < today() ? 'overdue' : ''}>{formatDate(item.deadline)}</span>,
      <Badge status={item.status} />
    ]
    if (section === 'expenses') return [
      <span className={'spending-type' + (item.bill ? ' spending-type-vendor' : '')}>{item.bill ? 'Vendor payment' : 'Direct expense'}</span>,
      item.category || '—', item.campaign || 'General', formatDate(item.date), amount(item.amount)
    ]
    if (section === 'bills') return [formatDate(item.date), amount(item.amount), amount(billBalance(item)), <Badge status={billStatus(item, now)} />]
    if (section === 'vendors') return [item.contact || '—', item.category || '—', amount(vendorBalances.get(item._id) || 0)]
    return [item.contact, item.email || '—', item.phone || '—']
  }
  const selection = useSelectDelete({ enabled: user.role === 'admin', items: filtered.filter(item => !item.bill),
    path: item => '/records/' + section + '/' + item._id, refresh: reload })
  const openItem = item => open(item.bill ? 'bills' : section, item.bill || item)
  return <>
    <div className="page-head"><div><h1>{label}</h1><p>{description}</p></div>
      {manage && (section === 'bills' && !data.vendors.length
        ? <button className="button primary" onClick={() => add('vendors')}><Plus size={18} />Add first vendor</button>
        : <button className="button primary" onClick={() => add(section, section === 'bills' && vendor ? { vendor } : undefined)}><Plus size={18} />New {singular}</button>)}</div>
    {section === 'expenses' && <ExpensesSummary month={month} setMonth={setExpenseMonth} items={directExpenses} refreshKey={refreshKey} user={user}
      vendors={data.vendors} payments={payments} vendor={expenseVendor} setVendor={setExpenseVendor} />}
    <section className="panel">
      {section === 'expenses' && <div className="panel-head"><h2>Spending activity</h2></div>}
      {section === 'projects' && <div className="toolbar project-filters">
        <label>Project view<select value={projectView} onChange={event => { setProjectView(event.target.value); setStatus('') }}>
          <option value="recent">Latest 5 projects</option>
          {manage ? <option value="all">All projects</option> : <option value="assigned">My assigned projects</option>}
        </select></label>
        {archive && <>
          <label>Filter dates by<select value={dateField} onChange={event => setDateField(event.target.value)}>
            <option value="createdAt">Created date</option><option value="deadline">Deadline</option></select></label>
          <label>From<input type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} /></label>
          <label>To<input type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} /></label>
          <label>Assigned employee<select value={ownerFilter} onChange={event => setOwnerFilter(event.target.value)}>
            <option value="">Everyone</option>{team.map(person => <option value={person._id} key={person._id}>{person.name}</option>)}
          </select></label>
        </>}
        <button className="button secondary" onClick={reload}><RefreshCw size={15} />Refresh</button>
      </div>}
      <div className="toolbar"><label className="search"><Search size={17} /><input type="search" aria-label={'Search ' + label.toLowerCase()} placeholder={section === 'expenses' ? 'Search spending' : 'Search ' + label.toLowerCase()} value={query} onChange={event => setQuery(event.target.value)} /></label>
        {section === 'expenses' && !expenseVendor && <select aria-label="Spending type" value={spendingType} onChange={event => setSpendingType(event.target.value)}>
          <option value="">All entries</option><option value="direct">Direct expenses</option><option value="payment">Vendor payments</option>
        </select>}
        {section === 'expenses' && <select aria-label="Sort spending" value={expenseOrder} onChange={event => setExpenseOrder(event.target.value)}>
          <option value="latest">Latest first</option><option value="oldest">Oldest first</option>
        </select>}
        {statusOptions && <select aria-label="Filter by status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>
          {statusOptions.map(value => <option key={value}>{value}</option>)}</select>}
        {section === 'bills' && <select aria-label="Filter by vendor" value={vendor} onChange={event => setVendor(event.target.value)}>
          <option value="">All vendors</option>{data.vendors.map(item => <option key={item._id} value={item._id}>{item.title}</option>)}
        </select>}
        {selection.controls}
      </div>{selection.feedback}
      {filtered.length ? <div className="table-scroll mobile-records"><table role="table"><thead role="rowgroup"><tr role="row">{selection.active && <th role="columnheader" scope="col">Select</th>}<th role="columnheader" className="row-number-column" scope="col">No.</th>{columns.map(column => <th role="columnheader" scope="col" key={column}>{column}</th>)}<th role="columnheader" scope="col"><span className="sr-only">Open record</span></th></tr></thead>
        <tbody role="rowgroup">{filtered.map((item, index) => <tr role="row" key={item._id}>
          {selection.active && <td role="cell" className="mobile-record-select">{!item.bill && selection.checkbox(item)}</td>}
          <td role="cell" className="row-number-column"><RowNumber index={index} /></td>
          <th role="rowheader" scope="row"><button className="row-title" onClick={() => openItem(item)}>{item.title}</button>{reference(item) && <small>{reference(item)}</small>}</th>
          {cells(item).map((cell, index) => {
            const column = columns[index + 1]
            return <td role="cell" key={column} data-label={column} className={mobileColumns.includes(column) ? undefined : 'mobile-record-extra'}>{cell}</td>
          })}
          <td role="cell" className="mobile-record-open"><button className="icon-button" aria-label={'View ' + item.title} onClick={() => openItem(item)}><ArrowUpRight size={17} /></button></td>
        </tr>)}</tbody></table></div>
        : <Empty title={items.length ? 'No matching records' : 'No ' + label.toLowerCase() + ' yet'} text={items.length ? 'Try another search or filter.' : 'Records will appear here as they’re added.'} />}
    </section>
  </>
}
export function RecordDetail({ section, record, data, team, user, close, edit, change, viewBills, addBill, reload }) {
  const [social, setSocial] = useState(false)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [paying, setPaying] = useState('')
  const [selectedSubstage, setSelectedSubstage] = useState('')
  const manage = (['bills', 'expenses', 'vendors'].includes(section) ? accountsAccess(user) : management(user))
  const index = stages.indexOf(record.status)
  const isProject = section === 'projects'
  const owner = isProject ? projectOwner(record) : undefined
  const isOwner = owner === user._id && Boolean(owner)
  const activeStage = isProject ? record.workflow?.[record.step] : undefined
  const contributors = activeStage?.contributors || []
  const myAssignments = contributors.filter(person => person.assignee === user._id)
  const myPending = myAssignments.filter(person => !contributorSubmitted(record, person))
  const myContribution = myPending.find(person => substageKey(person) === selectedSubstage) || myPending[0]
  const pending = contributors.filter(person => !contributorSubmitted(record, person)).length
  const legacyPath = isProject && !record.workflow?.length && index >= 0
    ? stages.slice(0, -1).flatMap((label, position) => record[assignments[position]]
      ? [{ label, assignee: record[assignments[position]], position }] : [])
    : null
  const path = legacyPath?.length ? {
    workflow: legacyPath, status: record.status, stepStartedAt: record.stepStartedAt, history: record.history,
    step: legacyPath.filter(step => step.position < index).length
  } : null
  const workflow = record.workflow?.length ? record : path
  let actions = []
  if (isProject && isOwner && !record.workflow?.length && index >= 0 && index < stages.length - 1) {
    const direct = index === 0 && !record.editor
    actions = [[{ status: direct ? 'Manager review' : stages[index + 1], version: record.updatedAt },
      direct ? 'Send for review' : ['Send to editing', 'Send for review', 'Mark complete'][index]]]
    if (manage && index === 2) actions.unshift([{ status: record.editor ? 'Editing' : 'Production', version: record.updatedAt }, record.editor ? 'Return to editing' : 'Return to production'])
  }
  if (isProject && isOwner && activeStage && !pending) {
    const next = record.workflow[record.step + 1]
    actions = [[{ handoff: true, step: record.step, version: record.updatedAt },
      next ? 'Pass to ' + nameOf(team, next.assignee) : 'Mark complete']]
  }
  if (myContribution) {
    actions = [[{ submitContribution: true, step: record.step, version: record.updatedAt, substageId: myContribution.substageId }, 'Submit substage']]
  }
  const editable = manage && record.status !== 'Paid'
  async function advance(status) {
    setWorking(true)
    setError('')
    try { await change(status); return true } catch (problem) { setError(problem.message); return false }
    finally { setWorking(false) }
  }
  async function pay(event) {
    event.preventDefault()
    const payment = Object.fromEntries(new FormData(event.currentTarget))
    payment.amount = paying === 'full' ? billBalance(record) : paise(payment.amount)
    if (await advance({ payment, version: record.updatedAt })) setPaying('')
  }
  function display(key, type) {
    const value = record[key]
    if (type === 'person' || type === 'manager') return <Person team={team} id={value} />
    if (type === 'client') return titleOf(data.clients, value)
    if (type === 'vendor') return titleOf(data.vendors, value)
    if (type === 'money') return amount(value)
    if (type === 'date') return formatDate(value)
    return value || '—'
  }
  const fields = sections[section].fields.slice(1)
  const assignment = isProject && (isOwner || myAssignments.length > 0) ? currentHandoff(record) : undefined
  const stepState = isProject ? projectStepState(record) : ''
  function voiceMessage(entry) {
    return <audio controls preload="none" aria-label={'Voice message from ' + entry.actor}
      src={'/api/projects/' + record._id + '/voice/' + entry.voiceKey} />
  }
  if (isProject) return <article className="project-page">
    <button type="button" className="text-button project-back" onClick={close}>‹ Back to projects</button>
    <header className="page-head"><div><h1>{record.title}</h1><p>{titleOf(data.clients, record.client)} · Due {formatDate(record.deadline)}</p></div>
      {editable && <button type="button" className="button secondary" disabled={working} onClick={edit}><Pencil size={15} />Edit project</button>}
    </header>
    <section className="panel project-page-brief">
      <div className="project-detail-meta"><div className="project-step-badges"><Badge status={record.status} />
        {stepState !== 'Completed' && <Badge status={stepState} />}</div>
        {owner && <span className="project-current-owner">Current owner <Person team={team} id={owner} /></span>}
      </div>
      {record.notes && <div className="project-brief"><h2>Project brief</h2><p>{record.notes}</p></div>}
    </section>
    {!!contributors.length && <section className="panel project-assignment stage-team-panel">
      <div className="project-assignment-head"><div><h2>{record.status} substages</h2><p>{contributors.length - pending} of {contributors.length} substages completed</p></div></div>
      <ul>{contributors.map(person => <li key={substageKey(person)}>
        <div>{person.title && <strong className="substage-name">{person.title}</strong>}<Person team={team} id={person.assignee} />{person.instructions && <p>{person.instructions}</p>}</div>
        <Badge status={contributorSubmitted(record, person) ? 'Completed' : 'Assigned'} />
      </li>)}</ul>
      {isOwner && pending > 0 && <p>Waiting for all substages to be submitted before this stage can be passed on.</p>}
    </section>}
    {(isOwner || myAssignments.length > 0) && <section className={'panel project-assignment personal-assignment' + (!isOwner && !myContribution ? ' assignment-finished' : '')}>
      <div className="project-assignment-head">
        <div className="assignment-title-group">
          <span className="assignment-icon" aria-hidden="true">{!isOwner && !myContribution ? <CheckCircle2 size={24} /> : <ClipboardCheck size={24} />}</span>
          <div><span className="assignment-kicker">{!isOwner && !myContribution ? 'Your substages are complete' : 'Assigned to you'}</span>
            <h2>{myContribution?.title || record.status}</h2>
            {myContribution?.title && myContribution.title !== record.status && <p>{record.status}</p>}
            <Badge status={!isOwner ? (myContribution ? 'Assigned' : 'Completed') : stepState} />
          </div>
        </div>
        {isOwner && stepState === 'Assigned' && <button type="button" className="button primary assignment-start" disabled={working}
          onClick={() => advance({ startWork: true, version: record.updatedAt })}><Play size={16} fill="currentColor" />Start working</button>}
      </div>
      {myPending.length > 1 && <label className="substage-picker">Your substage
        <select value={substageKey(myContribution)} onChange={event => setSelectedSubstage(event.target.value)}>
          {myPending.map(person => <option key={substageKey(person)} value={substageKey(person)}>{person.title || 'Assigned work'}</option>)}
        </select>
      </label>}
      {(myContribution?.instructions || (isOwner && activeStage?.instructions)) && <p className="stage-instructions">{myContribution?.instructions || activeStage.instructions}</p>}
      {assignment && <div className="project-assignment-message">
        <span className="assignment-message-label">Handoff from</span>
        <Person team={team} id={assignment.actorId} fallback={assignment.actor} />
        {assignment.note && <p>{assignment.note}</p>}
        {assignment.voiceKey && voiceMessage(assignment)}
        <DriveFiles files={assignment.attachments} />
      </div>}
      {(isOwner || myContribution) && !onlyCamera(user) && <div className="project-transfer"><TransferWork key={record.step + (myContribution ? substageKey(myContribution) : '')} type="project" id={record._id} part={myContribution ? substageKey(myContribution) : ''} title={record.title} user={user} moved={async () => { await reload?.() }} /></div>}
    </section>}
    {actions.length > 0 && <HandoffForm user={user} contributor={Boolean(myContribution)} project={record} key={record.step + ':' + record.status + ':' + (myContribution ? substageKey(myContribution) : 'handoff')} label={myContribution?.title || record.status} actions={actions} onSubmit={advance} busy={working} />}
    {error && <p className="error" role="alert">{error}</p>}
    {workflow && <section className="panel project-workflow">
      <h2>Working pipeline</h2><WorkflowPath record={workflow} team={team} />
    </section>}
    <ProjectTasks project={record._id} team={team} user={user} />
    {!!record.history?.length && <details className="panel project-handoffs">
      <summary>Activity history <span>{record.history.length}</span></summary>
      <ol>{[...record.history].reverse().map((entry, index) => <li key={entry.voiceKey || entry.at + ':' + index}>
        <strong>{entry.fromStep ? entry.fromStep + ' completed → ' + entry.status : entry.action ? entry.status + ' · ' + entry.action : entry.status}</strong>
        <div className="project-activity-meta"><Person team={team} id={entry.actorId} fallback={entry.actor} />
          <span>{formatDate(entry.at)}</span>
          {entry.recipient && <span>Sent to <Person team={team} id={entry.recipient} /></span>}
        </div>
        {entry !== assignment && entry.note && <p>{entry.note}</p>}
        {entry !== assignment && entry.voiceKey && voiceMessage(entry)}
        {entry !== assignment && <DriveFiles files={entry.attachments} />}
      </li>)}</ol>
    </details>}
  </article>
  const isBill = section === 'bills'
  const detailFields = fields.filter(([key, , type, optional]) =>
    (!isBill || key !== 'amount') && (!optional || (type === 'money' ? record[key] != null : record[key])))
  const paid = isBill ? billPaid(record) : 0
  const balance = isBill ? billBalance(record) : 0
  if (social) return <ClientProfiles client={record} close={() => setSocial(false)} saved={async () => { setSocial(false) }} />
  return <Dialog title={record.title} context={sections[section].label} className="record-dialog"
    status={isBill ? billStatus(record, today()) : record.status} close={close} busy={working}>
    <div className="detail-body">
      {isBill && <section className="invoice-summary" aria-label="Payment summary">
        <div><span>Invoice total</span><strong>{amount(record.amount)}</strong></div>
        <div><span>Paid to date</span><strong>{amount(paid)}</strong></div>
        <div><span>Outstanding</span><strong>{amount(balance)}</strong></div>
        {record.amount > 0 && <progress className="invoice-progress" value={paid} max={record.amount} aria-label="Invoice amount paid" />}
      </section>}
      <dl className="detail-grid">
        {resourceAllocations(record).length > 0 && <>
          {isBill && <div><dt>Campaign</dt><dd>{record.campaign}</dd></div>}
          <div className="wide"><dt>Campaign resources</dt><dd>{resourceAllocations(record).map(item =>
            <div key={item.resourceId}>{item.resource} · {item.quantity} used · {amount(item.amount)}</div>)}</dd></div>
        </>}
        {detailFields.map(([key, label, type]) =>
        <div key={key} className={type === 'textarea' ? 'wide' : ''}><dt>{label}</dt><dd>{display(key, type)}</dd></div>)}
        {section === 'vendors' && <div><dt>Outstanding balance</dt><dd>{amount(data.bills
          .filter(bill => bill.vendor === record._id).reduce((total, bill) => total + billBalance(bill), 0))}</dd></div>}
      </dl>
      {section === 'bills' && record.payments?.length > 0 && <div className="history record-history">
        <h3>Payments</h3><ul>{[...record.payments].reverse().map(payment => <li key={payment._id}>
          <div><strong>{amount(payment.amount)}</strong><small>{payment.method}{payment.reference && ' · ' + payment.reference}</small></div>
          <div className="record-history-meta"><span>{formatDate(payment.date)}</span><small>{payment.actor}</small></div>
        </li>)}</ul>
      </div>}
      {paying && <form id="bill-payment" className="form-grid payment-form" onSubmit={pay}>
        <label>Payment amount (₹){paying === 'full'
          ? <input readOnly value={amount(billBalance(record))} />
          : <MoneyInput name="amount" max={billBalance(record)} value={billBalance(record)} />}</label>
        <label>Payment date<input name="date" type="date" required defaultValue={today()} min={record.invoiceDate || undefined} max={today()} /></label>
        <label>Payment method<select name="method" required defaultValue=""><option value="">Select method</option>{paymentMethods.map(method => <option key={method}>{method}</option>)}</select></label>
        <label>Payment reference <small>Optional</small><input name="reference" maxLength={160} /></label>
      </form>}
      {!!record.history?.length && <div className="history record-history"><h3>Activity</h3><ul>{[...record.history].reverse().map((entry, i) =>
        <li key={i}><Badge status={entry.status} /><div className="record-history-meta"><Person team={team} id={entry.actorId} fallback={entry.actor} /><small>{formatDate(entry.at)}</small></div></li>)}</ul></div>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions record-footer">
      {section === 'bills' && manage && !paying && <a className="button secondary"
        href={'/api/bills/' + record._id + '/invoice.pdf'} download><Download size={15} /> Download invoice PDF</a>}
      {editable && !paying && <button type="button" className="button secondary" disabled={working} onClick={edit}><Pencil size={15} />Edit</button>}
      {section === 'clients' && <button type="button" className="button primary" onClick={() => setSocial(true)}><Share2 size={15} />Social profiles</button>}
      {section === 'vendors' && <>
        <button type="button" className="button secondary" onClick={() => viewBills(record._id)}>View bills</button>
        {manage && <button type="button" className="button primary" onClick={() => addBill(record._id)}>New bill</button>}
      </>}
      {section === 'bills' && manage && billBalance(record) > 0 && (paying ? <>
        <button type="button" className="button secondary" disabled={working} onClick={() => { setPaying(''); setError('') }}>Cancel</button>
        <button type="submit" form="bill-payment" className="button primary" disabled={working}>{paying === 'full' ? 'Confirm paid' : 'Save payment'}</button>
      </> : <>
        <button type="button" className="button secondary" onClick={() => setPaying('partial')}>Record payment</button>
        <button type="button" className="button primary" onClick={() => setPaying('full')}>Mark paid</button>
      </>)}
    </div>
  </Dialog>
}
