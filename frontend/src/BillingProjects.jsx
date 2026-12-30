import React, { useState } from 'react'
import { ChevronRight, FolderPlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { projectTotals, quotationStatus } from '../../shared/client-billing.js'
import { billBalance, billStatus } from '../../shared/workspace.js'
import { Actions, billedWith, useSaving } from './ClientBillingForms.jsx'
import { amount, api, Badge, Dialog, Empty, formatDate, today } from './ui.jsx'

export function ProjectFigures({ totals, quoted = false }) {
  return <><dl className="ci-figures"><div><dt>Total</dt><dd>{amount(totals.billed)}</dd></div><div><dt>Paid</dt><dd>{amount(totals.paid)}</dd></div><div className={totals.due > 0 ? 'due' : ''}><dt>Due</dt><dd>{amount(totals.due)}</dd></div>
    {quoted && <div><dt>Quoted, not invoiced</dt><dd>{amount(totals.quoted)}</dd></div>}</dl>
    {totals.billed > 0 && <progress className="ci-progress" max={totals.billed} value={totals.paid} aria-label="Paid so far" />}</>
}

export function ProjectList({ data, namesOf, open }) {
  const [search, setSearch] = useState('')
  const now = today(), text = search.trim().toLowerCase()
  const projects = data.projects.filter(project => [project.title, project.client && namesOf(project.client)].some(value => value?.toLowerCase().includes(text)))
  return <section className="panel"><div className="toolbar"><input type="search" aria-label="Search projects" placeholder="Search projects" value={search} onChange={event => setSearch(event.target.value)} /></div>
    {projects.length ? <ul className="cp-list ci-projects">{projects.map(project => { const totals = projectTotals(project, data.invoices, data.quotations, now); return <li key={project._id}><button type="button" onClick={() => open(project._id)}>
      <span className="cp-main"><strong>{project.title}</strong><small>{project.client ? namesOf(project.client) : 'No client yet'}{project.date && ' · ' + formatDate(project.date)} · {totals.invoices.length} {totals.invoices.length === 1 ? 'invoice' : 'invoices'}</small></span>
      <span className="cp-amount"><strong>{amount(totals.billed)}</strong><small className={totals.due > 0 ? 'ci-due' : ''}>{totals.due > 0 ? amount(totals.due) + ' due' : totals.billed > 0 ? 'Paid in full' : totals.quoted > 0 ? amount(totals.quoted) + ' quoted' : 'Nothing invoiced'}</small></span><ChevronRight size={17} aria-hidden="true" /></button></li> })}</ul>
      : <Empty title={data.projects.length ? 'No matching projects' : 'No projects yet'} text={data.projects.length ? '' : 'Create one for an event, then add its invoices and quotations.'} />}</section>
}

function ProjectForm({ project, data, close, save }) {
  const { working, error, run } = useSaving(save)
  const locked = project && [...data.invoices, ...data.quotations].some(item => item.project === project._id && item.client)
  return <Dialog title={project ? 'Edit project' : 'New project'} close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    void run({ ...values, client: locked ? project.client : values.client })
  }}>
    <label className="wide">Project name<input name="title" required minLength={2} maxLength={160} defaultValue={project?.title} placeholder="e.g. Diwali event 2027" /></label>
    <label className="wide">Client<select name="client" disabled={locked} defaultValue={project?.client || ''}><option value="">Not a client yet</option>{data.clients.map(client => <option key={client._id} value={client._id}>{client.title}</option>)}</select></label>
    <label className="wide">Event date<small>Optional</small><input name="date" type="date" defaultValue={project?.date} /></label>
    <label className="wide">Notes for your team<small>The client does not see these</small><textarea name="notes" rows={3} maxLength={1000} defaultValue={project?.notes} /></label>
    {error && <p className="error wide" role="alert">{error}</p>}
    <Actions working={working} close={close} label={project ? 'Save changes' : 'Create project'} />
  </form></Dialog>
}

function AddExisting({ project, data, close, save }) {
  const { working, error, setError, run } = useSaving(save)
  const group = project.client && billedWith(data, project.client)
  const fits = item => !item.project && (!group || group.includes(item.client))
  const invoices = data.invoices.filter(fits), quotations = data.quotations.filter(item => fits(item) && !item.invoice)
  const option = (kind, item) => <li key={item._id}><label><input type="checkbox" name={kind} value={item._id} /><span className="cp-main"><strong>{item.number}</strong><small>{item.billTo?.name || item.title} · {formatDate(item.invoiceDate || item.date)}</small></span><strong>{amount(item.amount)}</strong></label></li>
  return <Dialog title="Add to project" context={project.title} close={close} busy={working} className="cp-form"><form className="form-grid" onSubmit={event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget), values = { invoices: form.getAll('invoices'), quotations: form.getAll('quotations') }
    if (!values.invoices.length && !values.quotations.length) return setError('Select at least one.')
    void run(values)
  }}>
    {!invoices.length && !quotations.length && <p className="wide">Every invoice and quotation of this client is already in a project.</p>}
    {invoices.length > 0 && <><h3 className="wide">Invoices</h3><ul className="wide ci-monthly">{invoices.map(item => option('invoices', item))}</ul></>}
    {quotations.length > 0 && <><h3 className="wide">Quotations</h3><ul className="wide ci-monthly">{quotations.map(item => option('quotations', item))}</ul></>}
    {error && <p className="error wide" role="alert">{error}</p>}
    <Actions working={working} close={close} label="Add to project" />
  </form></Dialog>
}

function ProjectDetail({ project, data, namesOf, close, go, open, move, remove }) {
  const [removing, setRemoving] = useState(false)
  const { working, error, setError, run } = useSaving(action => action())
  const now = today(), totals = projectTotals(project, data.invoices, data.quotations, now)
  const quotations = data.quotations.filter(quotation => quotation.project === project._id)
  const row = (item, kind, status, note) => <li key={item._id}><button type="button" className="ci-open" onClick={() => open(kind === 'invoices' ? { id: item._id, from: project._id } : { quote: item._id, from: project._id })}><span>{item.number} · {item.subject || item.title}<small>{note}</small></span><strong>{amount(item.amount)}</strong><Badge status={status} /></button>
    <button type="button" className="icon-button" disabled={working} aria-label={'Take ' + item.number + ' out of this project'} onClick={() => run(() => move({ [kind]: [item._id] }))}><X size={15} /></button></li>
  return <Dialog title={project.title} context={[project.client ? namesOf(project.client) : 'No client yet', project.date && formatDate(project.date)].filter(Boolean).join(' · ')} close={close} busy={working} className="ci-form"><div className="detail-body cp-detail">
    <ProjectFigures totals={totals} quoted />
    <div className="ci-actions"><button type="button" className="button primary" onClick={() => open({ form: true, from: project._id })}><Plus size={16} />New invoice</button>
      <button type="button" className="button secondary" onClick={() => open({ quote: 'new', from: project._id })}><Plus size={16} />New quotation</button>
      <button type="button" className="button secondary" onClick={() => { setError(''); go('add') }}><FolderPlus size={16} />Add existing</button>
      <button type="button" className="button secondary" onClick={() => go('edit')}><Pencil size={15} />Edit</button></div>
    <section className="ci-section"><h3>Invoices</h3>{totals.invoices.length ? <ul className="ci-log">{totals.invoices.map(item => row(item, 'invoices', billStatus(item, now), billBalance(item) > 0 ? amount(billBalance(item)) + ' due ' + formatDate(item.date) : 'Paid in full'))}</ul> : <p className="cp-notes">No invoices in this project yet.</p>}</section>
    {quotations.length > 0 && <section className="ci-section"><h3>Quotations</h3><ul className="ci-log">{quotations.map(item => row(item, 'quotations', quotationStatus(item, now), 'Valid until ' + formatDate(item.validUntil)))}</ul></section>}
    {project.notes && <section className="ci-section"><h3>Notes for your team</h3><p className="cc-caption">{project.notes}</p></section>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions">{removing ? <><span className="cc-confirm">Delete this project? Its invoices and quotations are kept.</span><button type="button" className="button secondary" onClick={() => setRemoving(false)}>Keep</button>
      <button type="button" className="button project-delete-confirm" disabled={working} onClick={() => run(remove)}>Delete</button></> : <button type="button" className="button secondary" onClick={() => setRemoving(true)}><Trash2 size={15} />Delete project</button>}</div>
  </div></Dialog>
}

export function ProjectDialogs({ id, data, namesOf, reload, close, notify, open }) {
  const [view, setView] = useState(id === 'new' ? 'new' : 'detail')
  const project = data.projects.find(item => item._id === id)
  if (view === 'new') return <ProjectForm data={data} close={close} save={async values => { const saved = await api('/billing-projects', 'POST', values); await reload(); open({ project: saved._id }) }} />
  if (!project) return null
  const move = async (values, target = '') => { await api('/billing-projects/items', 'PUT', { ...values, project: target }); await reload() }
  if (view === 'edit') return <ProjectForm project={project} data={data} close={() => setView('detail')} save={async values => { await api('/billing-projects/' + id, 'PATCH', { ...values, version: project.updatedAt }); await reload(); setView('detail') }} />
  if (view === 'add') return <AddExisting project={project} data={data} close={() => setView('detail')} save={async values => { await move(values, id); setView('detail') }} />
  return <ProjectDetail project={project} data={data} namesOf={namesOf} close={close} go={setView} open={open} move={move}
    remove={async () => { await api('/billing-projects/' + id, 'DELETE', { version: project.updatedAt }); await reload(); close(); notify('Project deleted. Its invoices and quotations are kept.') }} />
}
