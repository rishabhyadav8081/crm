import { useSelectDelete } from './SelectDelete.jsx'
import React, { useState } from 'react'
import { ArrowUpRight, RefreshCw, Search } from 'lucide-react'
import { assignments, projectOwner, projectStepState, stages } from '../../shared/workspace.js'
import { Badge, Empty, formatDate, nameOf, Person, titleOf, today, RowNumber, latestFirst } from './ui.jsx'

const states = ['Assigned', 'In progress', 'Completed']
function nextStage(project) {
  if (project.workflow?.length) return project.workflow[project.step + 1]
  if (project.status === 'Complete') return undefined
  const index = stages.indexOf(project.status)
  const next = index === 0 && !project.editor ? 2 : index + 1
  return project[assignments[next]] ? { label: stages[next], assignee: project[assignments[next]] } : undefined
}

export function ProjectMonitor({ projects, clients, team, go, reload }) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState('')
  const search = query.trim().toLowerCase()
  const byState = Object.fromEntries(states.map(value => [value, projects.filter(project => projectStepState(project) === value).length]))
  const visible = projects.filter(project => (!state || projectStepState(project) === state) &&
    [project.title, titleOf(clients, project.client), nameOf(team, projectOwner(project)), project.status]
      .some(value => value?.toLowerCase().includes(search)))
    .sort((a, b) => latestFirst(a, b, 'updatedAt'))
  const selection = useSelectDelete({ enabled: true, items: visible, path: item => '/records/projects/' + item._id, refresh: reload })
  return <>
    <header className="page-head"><div><h1>Project monitor</h1><p>See who owns each project, what’s next, and which steps have started.</p></div>
      <button type="button" className="button secondary" onClick={reload}><RefreshCw size={15} />Refresh</button>
    </header>
    <div className="project-monitor-filters" aria-label="Filter projects by progress">
      {['', ...states].map(value => <button type="button" className="panel project-monitor-filter" key={value}
        aria-pressed={state === value} onClick={() => setState(value)}>
        <span>{value || 'All projects'}</span><strong>{value ? byState[value] : projects.length}</strong>
      </button>)}
    </div>
    <section className="panel">
      <div className="toolbar"><label className="search"><Search size={17} aria-hidden="true" />
        <input type="search" aria-label="Search project monitor" placeholder="Search project, client, or owner" value={query} onChange={event => setQuery(event.target.value)} />
      </label>{selection.controls}</div>{selection.feedback}
      {visible.length ? <div className="table-scroll"><table>
        <thead><tr>{selection.active && <th scope="col">Select</th>}<th scope="col" className="row-number-column">No.</th>{['Project', 'Current step', 'Current owner', 'Next up', 'Deadline', 'Last activity'].map(value => <th scope="col" key={value}>{value}</th>)}
          <th scope="col"><span className="sr-only">Project actions</span></th></tr></thead>
        <tbody>{visible.map((project, index) => {
          const next = nextStage(project)
          const state = projectStepState(project)
          const last = project.history?.at(-1)
          return <tr key={project._id}>
            {selection.active && <td>{selection.checkbox(project)}</td>}
            <td className="row-number-column"><RowNumber index={index} /></td>
            <th scope="row"><button type="button" className="row-title" onClick={() => go('projects/' + project._id)}>{project.title}</button>
              <small>{titleOf(clients, project.client)}</small></th>
            <td><div className="project-monitor-stack">{state !== 'Completed' && <strong>{project.status}</strong>}<Badge status={state} /></div></td>
            <td><Person team={team} id={projectOwner(project)} /></td>
            <td>{next ? <div className="project-monitor-stack"><span>{next.label}</span><Person team={team} id={next.assignee} /></div> : '—'}</td>
            <td className={state !== 'Completed' && project.deadline && project.deadline < today() ? 'overdue' : undefined}>{formatDate(project.deadline)}</td>
            <td>{last ? <div className="project-monitor-stack"><span>{last.action || (last.fromStep ? 'Handoff submitted' : last.status)}</span><small>{formatDate(last.at)}</small></div> : '—'}</td>
            <td><div className="project-monitor-actions">
              <button type="button" className="icon-button" aria-label={'Open ' + project.title} onClick={() => go('projects/' + project._id)}><ArrowUpRight size={17} /></button>
            </div></td>
          </tr>
        })}</tbody>
      </table></div> : <Empty title={projects.length ? 'No matching projects' : 'No projects yet'} />}
    </section>
  </>
}
