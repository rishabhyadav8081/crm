import React, { useEffect, useState } from 'react'
import { onlyCamera } from '../../shared/work.js'
import { api, Badge } from './ui.jsx'
import './work.css'
import { dueLabel } from './WorkCard.jsx'

// Tasks that were filed under this project.
export function ProjectTasks({ project, team, user }) {
  const [tasks, setTasks] = useState([])
  useEffect(() => { if (onlyCamera(user)) return; let current = true; api('/tasks?project=' + project).then(value => { if (current) setTasks(value) }).catch(() => {}); return () => { current = false } }, [project, user])
  if (!tasks.length) return null
  return <section className="panel"><div className="panel-head"><h2>Tasks</h2></div><ul className="po-list pt-list">{tasks.map(task => <li key={task._id}><a className="row-title" href={'#tasks/' + task._id}>{task.title}</a><span>{task.assignees.map(id => team.find(person => person._id === id)?.name || 'Former team member').join(', ') || 'Unassigned'} · {dueLabel(task)}</span><Badge status={task.status} /></li>)}</ul></section>
}
