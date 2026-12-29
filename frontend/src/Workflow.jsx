import { useSelectDelete } from './SelectDelete.jsx'
import React, { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Circle, Plus, X } from 'lucide-react'
import { contributorSubmitted, defaultWorkflow, projectStepState, substageKey } from '../../shared/workspace.js'
import { api, InlinePanel, Person } from './ui.jsx'

async function checkStageAssignments(steps) {
  if (steps.some(step => step.instructions?.trim() || step.contributors?.length)) {
    const health = await api('/health')
    if (health.stageContributors !== true || (steps.some(step => step.contributors?.some(person => person.substageId)) && health.namedSubstages !== true)) {
      throw new Error('Restart the CRM backend before saving team assignments.')
    }
  }
}

const newWorkflow = () => defaultWorkflow.map(label => ({ label, assignee: '' }))

export function WorkflowPath({ record, team }) {
  const finished = record.status === 'Complete'
  const state = projectStepState(record)
  return <ol className="workflow-path" aria-label="Working pipeline">
    {record.workflow.map((stage, index) => {
      const complete = finished || index < record.step
      const current = !finished && index === record.step
      const substages = stage.contributors || []
      const status = complete ? 'Completed' : current ? state : 'Upcoming'
      return <li key={index} className={current ? 'current' : complete ? 'complete' : 'upcoming'} aria-current={current ? 'step' : undefined}>
        <div className="workflow-node">
          <div className="workflow-node-heading">
            <span className="workflow-marker" aria-hidden="true">{complete ? <Check size={14} /> : <Circle size={10} fill={current ? 'currentColor' : 'none'} />}</span>
            <strong className="workflow-stage">{stage.label}</strong>
            <span className="workflow-state">{status}</span>
          </div>
          <div className="workflow-owner"><Person team={team} id={stage.assignee} /></div>
        </div>
        {!!substages.length && <div className="workflow-branch-scroll">
          <ul className="workflow-branches" aria-label={stage.label + ' parallel substages'} style={{ '--branch-count': substages.length }}>
            {substages.map(person => {
              const done = complete || contributorSubmitted(record, person, index)
              const active = current && !done
              return <li key={substageKey(person)} className={done ? 'complete' : active ? 'current' : 'upcoming'}>
                <div className="workflow-branch-card">
                  <strong>{person.title || 'Assigned work'}</strong>
                  <Person team={team} id={person.assignee} />
                  <span className="workflow-state">{done ? 'Completed' : active ? 'Assigned' : 'Upcoming'}</span>
                  {person.instructions && <details><summary>Instructions</summary><p>{person.instructions}</p></details>}
                </div>
              </li>
            })}
          </ul>
        </div>}
        <div className="workflow-connector" aria-hidden="true"><ArrowDown size={17} /></div>
      </li>
    })}
    <li className={'workflow-finish' + (finished ? ' complete' : '')}>
      <div className="workflow-node"><Check size={18} aria-hidden="true" /><strong>{finished ? 'Project completed' : 'Project completion'}</strong></div>
    </li>
  </ol>
}

function Steps({ steps, setSteps, team, locked = 0 }) {
  function change(index, values) {
    setSteps(steps.map((step, position) => position === index ? { ...step, ...values } : step))
  }
  function move(index, direction) {
    const reordered = [...steps]
    const destination = index + direction
    const stage = reordered[index]
    reordered[index] = reordered[destination]
    reordered[destination] = stage
    setSteps(reordered)
  }
  const people = team.filter(person => person.active)
  return <div className="wide workflow-editor">
    {steps.map((step, index) => <div className="workflow-edit-row" key={index}>
      <label>Step {index + 1}<input required maxLength={80} disabled={index < locked} value={step.label} onChange={event => change(index, { label: event.target.value })} /></label>
      <label>Step {index + 1} owner<select required disabled={index < locked} value={step.assignee} onChange={event => change(index, { assignee: event.target.value })}>
        <option value="">Select employee</option>
        {step.assignee && !people.some(person => person._id === step.assignee) && <option value={step.assignee}>Inactive employee</option>}
        {people.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}
      </select></label>
      <div className="workflow-controls">
        {index >= locked && <button type="button" className="text-button workflow-add-substage" aria-label={'Add substage to step ' + (index + 1)} disabled={(step.contributors?.length || 0) >= 10}
          onClick={() => change(index, { contributors: [...(step.contributors || []), { substageId: crypto.randomUUID(), title: '', assignee: '', instructions: '' }] })}>
          <Plus size={14} />Add substage
        </button>}

        <button type="button" className="icon-button" disabled={index <= locked} aria-label={'Move step ' + (index + 1) + ' up'} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
        <button type="button" className="icon-button" disabled={index < locked || index === steps.length - 1} aria-label={'Move step ' + (index + 1) + ' down'} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
        <button type="button" className="icon-button" disabled={index < locked || steps.length <= Math.max(1, locked + 1)} aria-label={'Remove step ' + (index + 1)} onClick={() => setSteps(steps.filter((_, position) => position !== index))}><X size={16} /></button>
      </div>
      {((step.contributors?.length || 0) > 0 || step.instructions) && <div className="stage-distribution">
        {(step.contributors || []).map((person, row) => {
          const update = values => change(index, { contributors: step.contributors.map((item, offset) =>
            offset === row ? { ...item, ...values } : item) })
          const readOnly = index < locked
          return <div className="stage-contributor-edit named-substage" key={person.substageId || row}>
            <label>Substage name<input maxLength={80} disabled={readOnly} required={Boolean(person.substageId)}
              value={person.title || ''} placeholder="e.g. Edit the reel"
              onChange={event => update({ title: event.target.value || undefined })} /></label>
            <label>Assigned to<select required disabled={readOnly} value={person.assignee}
              onChange={event => update({ assignee: event.target.value })}>
              <option value="">Select employee</option>
              {person.assignee && !people.some(item => item._id === person.assignee) && <option value={person.assignee}>Inactive employee</option>}
              {people.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
            </select></label>
            <label>Instructions<input maxLength={1000} disabled={readOnly} required={!person.substageId} value={person.instructions}
              placeholder="Optional details" onChange={event => update({ instructions: event.target.value })} /></label>
            <button type="button" className="icon-button" aria-label="Remove substage" disabled={readOnly}
              onClick={() => change(index, { contributors: step.contributors.filter((_, offset) => offset !== row) })}><X size={16} /></button>
          </div>
        })}
        {step.instructions && <label>Owner’s work<input maxLength={1000} disabled={index < locked}
          value={step.instructions} onChange={event => change(index, { instructions: event.target.value })} /></label>}
      </div>}
    </div>)}
    {locked < 15 && <button type="button" className="button secondary" disabled={steps.length >= 15 || (locked > 0 && locked === steps.length)} onClick={() => setSteps([...steps, { label: '', assignee: '' }])}><Plus size={16} />Add step</button>}
  </div>
}

export function ProjectForm({ record, team, user, data, save, close }) {
  const [steps, setSteps] = useState(() => record?.workflow || newWorkflow())
  const [templates, setTemplates] = useState([])
  const [templateId, setTemplateId] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [templateError, setTemplateError] = useState('')
  const [templateNotice, setTemplateNotice] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const selection = useSelectDelete({ enabled: user.role === 'admin', items: templates,
    path: item => '/workflow-templates/' + item._id, refresh: async removed => {
      if (removed.includes(templateId)) setTemplateId('')
      setTemplates(previous => previous.filter(item => !removed.includes(item._id)))
      setTemplates(await api('/workflow-templates'))
    } })
  const locked = record?.step || 0
  useEffect(() => {
    let active = true
    api('/workflow-templates').then(value => { if (active) setTemplates(value) })
      .catch(problem => { if (active) setTemplateError(problem.message) })
    return () => { active = false }
  }, [])
  function applyTemplate(id) {
    const template = templates.find(item => item._id === id)
    setTemplateId(id)
    setTemplateName(template?.title || '')
    setSteps(template?.workflow || newWorkflow())
    setTemplateNotice('')
  }
  async function saveTemplate(update) {
    setWorking(true)
    setTemplateError('')
    setTemplateNotice('')
    try {
      await checkStageAssignments(steps)
      const selected = templates.find(item => item._id === templateId)
      const saved = await api('/workflow-templates' + (update ? '/' + templateId : ''), update ? 'PUT' : 'POST', {
        title: templateName, workflow: steps, ...(update ? { updatedAt: selected.updatedAt } : {})
      })
      setTemplates(previous => [...previous.filter(item => item._id !== saved._id), saved].sort((a, b) => a.title.localeCompare(b.title)))
      setTemplateId(saved._id)
      setTemplateNotice('Template saved.')
    } catch (problem) { setTemplateError(problem.message) }
    finally { setWorking(false) }
  }
  async function submit(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true)
    setError('')
    try {
      await checkStageAssignments(steps)
      await save({ ...values, workflow: steps, version: record?.updatedAt })
    }
    catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  return <InlinePanel title={record ? 'Edit project' : 'New project'} close={close} busy={working}>
    <form className="form-grid" onSubmit={submit}>
      <label className="wide">Project name<input name="title" required maxLength={160} defaultValue={record?.title} /></label>
      <label>Client<select name="client" required defaultValue={record?.client || ''}><option value="">Select client</option>
        {data.clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>
      <label>Deadline<input name="deadline" type="date" required defaultValue={record?.deadline} /></label>
      <label className="wide">Brief / deliverables<textarea name="notes" rows={3} maxLength={4000} defaultValue={record?.notes} /></label>
      <h3 className="wide">Working pipeline</h3>
      {!locked && <details className="wide workflow-template-options">
        <summary>Workflow templates{templateName && ' · ' + templateName}</summary>
        <div className="workflow-template-body">
          <label>Workflow template<select value={templateId} onChange={event => applyTemplate(event.target.value)}>
            <option value="">Default production workflow</option>
            {templates.map(template => <option key={template._id} value={template._id}>{template.title}</option>)}
          </select></label>
          {user.role === 'admin' && templates.length > 0 && <div className="wide">
            {selection.controls}
            {selection.active && <ul className="selection-options">{templates.map(item =>
              <li key={item._id}><label>{selection.checkbox(item)} {item.title}</label></li>
            )}</ul>}
          </div>}
          <div className="template-actions">
            <label>Template name<input value={templateName} maxLength={80} onChange={event => setTemplateName(event.target.value)} /></label>
            <button type="button" className="button secondary" disabled={working || !templateName.trim()} onClick={() => saveTemplate(false)}>Save as template</button>
            {templateId && <button type="button" className="button secondary" disabled={working || !templateName.trim()} onClick={() => saveTemplate(true)}>Update template</button>}
          </div>
        </div>
      </details>}
      <Steps steps={steps} setSteps={setSteps} team={team} locked={locked} />
      {templateNotice && <p className="wide" role="status">{templateNotice}</p>}
      {templateError && <p className="wide error" role="alert">{templateError}</p>}
      {error && <p className="wide error" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" onClick={close} disabled={working}>Cancel</button>
        <button className="button primary" disabled={working}>Save project</button></div>
    </form>
    {selection.feedback}
  </InlinePanel>
}
