import React, { useCallback, useEffect, useState } from 'react'
import { ArrowUpRight, ClipboardList, FolderKanban, RefreshCw } from 'lucide-react'
import { currentHandoff, hasActiveProjectWork, projectStepState, stepContributor } from '../../shared/workspace.js'
import { api, Badge, Empty, formatDate, today, RowNumber } from './ui.jsx'

export function ActiveWork({ projects, user, go, reload }) {
  const [tasks, setTasks] = useState(null)
  const [error, setError] = useState('')
  const refreshTasks = useCallback(async () => {
    try {
      setTasks(await api('/tasks'))
      setError('')
    } catch (problem) { setError(problem.message) }
  }, [])
  useEffect(() => {
    void refreshTasks()
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshTasks()
    }, 15_000)
    return () => clearInterval(interval)
  }, [refreshTasks])
  const work = [
    ...projects.filter(project => hasActiveProjectWork(project, user._id))
      .map(project => ({ ...project, type: 'projects', kind: [project.status, stepContributor(project, user._id)?.title].filter(Boolean).join(' / '), progress: stepContributor(project, user._id) ? 'Assigned' : projectStepState(project), message: stepContributor(project, user._id)?.instructions || project.workflow?.[project.step]?.instructions || currentHandoff(project)?.note || project.notes, Icon: FolderKanban })),
    ...(tasks || []).filter(task => task.assignees.includes(user._id) && task.status !== 'Complete')
      .map(task => ({ ...task, type: 'tasks', kind: 'Task', message: task.description, Icon: ClipboardList }))
  ].sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'))
  return <>
    <header className="page-head"><div><h1>Active work</h1><p>Tasks and project steps assigned to you, ordered by deadline.</p></div>
      <button type="button" className="button secondary" onClick={() => { reload(); void refreshTasks() }}><RefreshCw size={15} />Refresh</button>
    </header>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="panel active-work-list">
      {work.length ? <ul className="project-list">{work.map(({ Icon, ...item }, index) => <li key={item.type + item._id}>
        <button className="compact-project-row" onClick={() => go(item.type + '/' + item._id)}>
          <span className="tile orange"><Icon size={17} /></span>
          <span className="project-name"><strong className="project-row-title"><RowNumber index={index} />{item.title}</strong><small className="project-row-meta"><span className="project-row-stage">{item.kind}</span><span className="project-row-separator"> · </span><span className={'project-row-date' + (item.deadline && item.deadline < today() ? ' overdue' : '')}>Due {formatDate(item.deadline)}</span></small>{item.message && <small className="active-assignment-preview">{item.message}</small>}</span>
          <Badge status={item.progress || item.status} /><ArrowUpRight className="project-row-arrow" size={16} aria-hidden="true" />
        </button>
      </li>)}</ul> : tasks === null && !error ? <div className="empty" role="status">Loading assigned work…</div>
        : !error && <Empty title="No active assignments" text="New tasks and project handoffs will appear here." />}
    </section>
  </>
}
