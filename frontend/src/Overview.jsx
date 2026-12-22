import { management, accountsAccess } from '../../shared/workspace.js'
import React from 'react'
import { AlarmClock, ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, CircleDollarSign, ClipboardList, FolderKanban, Plus } from 'lucide-react'
import { projectOwner, stages } from '../../shared/workspace.js'
import { amount, Badge, Empty, formatDate, sum, titleOf, today, RowNumber } from './ui.jsx'

export function Overview({ data, team, user, go, open, add, unreadAlerts }) {
  const all = data.projects || []
  const recent = all.filter(project => data.recentProjectIds.includes(project._id))
  const active = all.filter(project => project.status !== 'Complete')
  const current = today()
  const month = current.slice(0, 7)
  const weekEnd = new Date(Date.parse(current) + 7 * 86400000).toISOString().slice(0, 10)
  const manage = management(user)
  const stats = [
    [FolderKanban, 'Active projects', active.length, 'projects', 'orange'],
    [CalendarDays, 'Due in 7 days', active.filter(p => p.deadline >= current && p.deadline <= weekEnd).length, 'projects', 'purple'],
    [AlarmClock, 'Red Alerts for you', unreadAlerts, 'alerts', 'red'],
    ...(manage ? [
      [ClipboardList, 'Open purchase requests', data.purchases.filter(item => item.status === 'Pending').length, 'purchases', 'blue']
    ] : [[ClipboardList, 'Waiting on you', active.filter(project => projectOwner(project) === user._id).length, 'projects', 'blue']]),
    ...(accountsAccess(user) ? [[CircleDollarSign, 'Expenses this month', amount(sum(data.expenses.filter(item => item.date?.startsWith(month)))), 'expenses', 'green']] : [])
  ]
  return <>
    <section className="dashboard-hero">
      <div><p>{formatDate(current)}</p>
        <h1>Welcome, {user.name.split(' ')[0]}.</h1><span>Here’s what’s happening across your workspace.</span></div>
      <button className="button hero-button" onClick={() => manage ? add('projects') : go('projects')}>
        {manage ? <Plus size={18} /> : <ArrowUpRight size={18} />}{manage ? 'New project' : 'View projects'}
      </button>
    </section>
    <div className="stat-grid">{stats.map(([Icon, label, value, page, color]) => <button className="stat panel" key={label} onClick={() => go(page)}>
      <div className={'tile ' + color}><Icon size={19} /></div><ArrowUpRight className="stat-arrow" size={17} />
      <strong>{value}</strong><span>{label}</span>
    </button>)}</div>
    <div className="overview-grid">
      <section className="panel">
        <div className="panel-head"><div><h2>Latest projects</h2><p>Five most recently added projects</p></div>
          <button className="text-button" onClick={() => go('projects')}>Open projects <ArrowRight size={15} /></button></div>
        {!recent.length ? <Empty title="No projects yet" text={manage ? 'Create a project to start assigning work.' : 'New team projects will appear here.'} />
          : <ul className="project-list">{recent.map((project, index) => <li key={project._id}>
            <button className="compact-project-row" onClick={() => open('projects', project)}><span className="tile orange"><FolderKanban size={17} /></span><span className="project-name"><strong className="project-row-title"><RowNumber index={index} />{project.title}</strong>
              <small className="project-row-meta"><span className="project-row-stage">{titleOf(data.clients, project.client)}</span><span className="project-row-separator"> · </span><span className="project-row-date">{formatDate(project.deadline)}</span></small></span><Badge status={project.status} /><ArrowUpRight className="overview-mobile-arrow" size={16} aria-hidden="true" /></button>
          </li>)}</ul>}
      </section>
      <section className="panel"><div className="panel-head"><div><h2>Production pipeline</h2><p>Project count by stage</p></div><ArrowDownRight size={19} /></div>
        <div className="pipeline">{[...new Set([...stages, ...all.map(project => project.status).filter(Boolean)])].map((stage, index) => {
          const count = all.filter(project => project.status === stage).length
          return <div key={stage}><div><span>{stage}</span><strong>{count}</strong></div><progress value={count} max={Math.max(all.length, 1)} data-stage={index} aria-label={stage} /></div>
        })}</div>
      </section>
    </div>
  </>
}
