import React, { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight, CalendarDays, Download, Pencil, Plus } from 'lucide-react'
import { campaignCategories, campaignCategoryFor, campaignEstimate, campaignResourceId, campaignUsage, shootChecklist } from '../../shared/campaigns.js'
import { amount, api, Empty, formatDate, MoneyInput, paise, RowNumber } from './ui.jsx'
import { useSelectDelete } from './SelectDelete.jsx'

const path = '/campaign-plans'
const newLine = (resource = '', category = 'Miscellaneous') => ({ key: crypto.randomUUID(), resource, category })
const readMoney = value => value ? paise(value) || 0 : 0

function CampaignForm({ record, close, onSave, backLabel }) {
  const [lines, setLines] = useState(() => record?.lines.map((line, index) => ({ ...line, key: campaignResourceId(line, index) })) || [newLine()])
  const [estimate, setEstimate] = useState(() => campaignEstimate(record?.lines || []))
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  function addResource() {
    setLines(previous => previous.length < 40 ? [...previous, newLine()] : previous)
  }
  function selectCategory(key, category) {
    setLines(previous => previous.map(line => line.key === key ? { ...line, category } : line))
  }
  function readLines(form) {
    const data = new FormData(form)
    return lines.filter(line => data.has(line.key + ':resource')).map(({ key, actual }) => ({
      resourceId: key,
      resource: data.get(key + ':resource'),
      category: data.get(key + ':category'),
      quantity: Number(data.get(key + ':quantity')),
      rate: readMoney(data.get(key + ':rate')),
      // Older API versions require this field, even when no actual cost was entered.
      actual: actual ?? null
    }))
  }
  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setWorking(true)
    setError('')
    try {
      await onSave(await api(path + (record ? '/' + record._id : ''), record ? 'PATCH' : 'POST', {
        title: data.get('title'), project: data.get('project'), date: data.get('date'), notes: data.get('notes'),
        lines: readLines(form), version: record?.updatedAt
      }))
    } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  return <form onSubmit={submit} onChange={event => setEstimate(campaignEstimate(readLines(event.currentTarget)))}>
    <header className="page-head"><div><h1>{record ? 'Edit campaign plan' : 'New campaign plan'}</h1></div>
      <button type="button" className="button secondary" disabled={working} onClick={close}>{backLabel}</button>
    </header>
    <fieldset className="campaign-editor" disabled={working}>
      <section className="panel campaign-panel form-grid">
        <label>Campaign name<input name="title" maxLength={160} required defaultValue={record?.title} placeholder="ORO model shoot" /></label>
        <label>Project or client <small>Optional</small><input name="project" maxLength={160} defaultValue={record?.project} /></label>
        <label>Campaign date <small>Optional</small><input name="date" type="date" defaultValue={record?.date} /></label>
        <label className="wide">Notes <small>Optional</small><textarea name="notes" rows={2} maxLength={2000} defaultValue={record?.notes} /></label>
      </section>
      <section className="panel campaign-panel">
        <div className="campaign-heading"><div><h2>Resources and costs</h2><p>Enter a quantity and rate for each resource.</p></div>
          <div className="accounts-actions">
            {!record && lines.length + shootChecklist.length <= 40 && <button type="button" className="button secondary" onClick={event => {
              const current = readLines(event.currentTarget.form)
              const existing = new Set(current.map(row => row.resource.trim().toLowerCase()))
              const additions = shootChecklist.filter(([resource]) => !existing.has(resource.toLowerCase()))
              setLines(previous => [...previous.filter((_, index) => current[index].resource || current[index].rate || current[index].actual != null),
                ...additions.map(([resource, category]) => newLine(resource, category))])
            }}>Add shoot checklist</button>}
            <button type="button" className="button secondary" disabled={lines.length === 40} onClick={addResource}><Plus size={16} /> Add resource</button>
          </div>
        </div>
        <div className="campaign-lines">{lines.map((line, index) => <fieldset key={line.key} className="campaign-line">
          <legend>Resource {index + 1}</legend>
          <label>Resource<input name={line.key + ':resource'} maxLength={160} required defaultValue={line.resource}
            onChange={event => selectCategory(line.key, campaignCategoryFor(event.target.value))} /></label>
          <label>Category<select name={line.key + ':category'} value={line.category}
            onChange={event => selectCategory(line.key, event.target.value)}>
            {campaignCategories.map(category => <option key={category}>{category}</option>)}
          </select></label>
          <label>Qty<input name={line.key + ':quantity'} type="number" min={1} max={999} required defaultValue={line.quantity ?? 1} /></label>
          <label>Rate (₹)<MoneyInput name={line.key + ':rate'} value={line.rate ?? 0} allowZero /></label>
          <button type="button" className="button secondary" disabled={lines.length === 1} aria-label={'Remove resource ' + (index + 1)} onClick={event => {
            setEstimate(campaignEstimate(readLines(event.currentTarget.form).filter((_, position) => position !== index)))
            setLines(previous => previous.filter(item => item.key !== line.key))
          }}>Remove</button>
        </fieldset>)}</div>
        <div className="campaign-add-bottom">
          <button type="button" className="button secondary" disabled={lines.length === 40} onClick={addResource}><Plus size={16} /> Add resource</button>
        </div>
      </section>
      <section className="panel expense-metrics" aria-label="Campaign totals" aria-live="polite">
        <div><span>Estimated total</span><strong>{amount(estimate)}</strong></div>
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="accounts-actions"><button className="button primary">{working ? 'Saving…' : 'Save campaign plan'}</button></div>
    </fieldset>
  </form>
}

function CampaignUsage({ plan, entries, open }) {
  const rows = campaignUsage(plan, entries.expenses, entries.bills)
  const planned = campaignEstimate(plan.lines)
  const usedCost = rows.reduce((total, line) => total + line.cost, 0)
  const difference = planned - usedCost
  const records = [
    ...entries.expenses.map(record => ({ section: 'expenses', record })),
    ...entries.bills.map(record => ({ section: 'bills', record }))
  ].filter(({ record }) => record.campaignId === plan._id)
    .sort((a, b) => (b.record.invoiceDate || b.record.date || '').localeCompare(a.record.invoiceDate || a.record.date || ''))
  const usage = planned > 0 ? Math.round(usedCost / planned * 100) : null
  return <div className="campaign-report">
    <section className="panel campaign-usage">
      <dl className="campaign-budget-summary" aria-label="Campaign budget">
        <div><dt>Planned budget</dt><dd>{amount(planned)}</dd></div>
        <div><dt>Used</dt><dd>{amount(usedCost)}</dd></div>
        <div className={difference < 0 ? 'campaign-budget-over' : 'campaign-budget-remaining'}><dt>{difference < 0 ? 'Over budget' : 'Remaining'}</dt><dd>{amount(Math.abs(difference))}</dd></div>
      </dl>
      {usage !== null && <div className={'campaign-usage-meter' + (difference < 0 ? ' over' : '')}>
        <progress aria-label="Campaign budget used" value={Math.min(usedCost, planned)} max={planned} />
        <span>{usage}% of budget used</span>
      </div>}
      <div className="panel-head campaign-usage-heading"><h2>Resource usage</h2></div>
      <div className="table-scroll mobile-records"><table role="table">
        <thead role="rowgroup"><tr role="row">{['Resource', 'Planned', 'Used', 'Quantity status'].map(label =>
          <th role="columnheader" scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody role="rowgroup">{rows.map(line => {
          const remaining = line.quantity - line.used
          return <tr role="row" key={line.id}>
            <th role="rowheader" scope="row">{line.resource}{line.removed && <small>Removed from plan</small>}</th>
            <td role="cell" data-label="Planned"><strong>{line.quantity}</strong> <small>· {amount(line.quantity * line.rate)}</small></td>
            <td role="cell" data-label="Used"><strong>{line.used}</strong> <small>· {amount(line.cost)}</small></td>
            <td role="cell" data-label="Quantity status"><span className={'campaign-quantity-status' + (remaining < 0 ? ' resource-over' : '')}>
              {remaining < 0 ? Math.abs(remaining) + ' over plan' : remaining === 0 ? 'Fully used' : remaining + ' left'}
            </span></td>
          </tr>
        })}</tbody>
      </table></div>
    </section>
    {!!records.length && <details className="panel campaign-linked-records">
      <summary>Linked expenses and bills <span>{records.length}</span></summary>
      <div className="table-scroll mobile-records"><table role="table">
        <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Entry</th><th role="columnheader" scope="col">Type</th><th role="columnheader" scope="col">Date</th><th role="columnheader" scope="col">Amount</th></tr></thead>
        <tbody role="rowgroup">{records.map(({ section, record }) => <tr role="row" key={section + '/' + record._id}>
          <th role="rowheader" scope="row"><button type="button" className="row-title" onClick={() => open(section, record)}>{record.title}</button></th>
          <td role="cell" data-label="Type">{section === 'bills' ? 'Client bill' : 'Expense'}</td>
          <td role="cell" data-label="Date">{formatDate(section === 'bills' ? record.invoiceDate : record.date)}</td><td role="cell" data-label="Amount">{amount(record.amount)}</td>
        </tr>)}</tbody>
      </table></div>
    </details>}
    {plan.notes && <section className="panel campaign-report-notes"><h2>Campaign notes</h2><p>{plan.notes}</p></section>}
  </div>
}

export function Campaigns({ user, planId, returnMonth, go, entries, open }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [editor, setEditor] = useState(null)
  const [downloading, setDownloading] = useState(null)
  const [downloadError, setDownloadError] = useState('')
  async function download(item) {
    setDownloading(item._id)
    setDownloadError('')
    try {
      const { downloadCampaignPdf } = await import('./downloadCampaignPdf.js')
      await downloadCampaignPdf(item)
    } catch {
      setDownloadError('Could not generate the campaign PDF. Try downloading it again.')
    } finally { setDownloading(null) }
  }
  const load = useCallback(async () => {
    try { setItems(await api(path)); setError('') }
    catch (problem) { setError(problem.message) }
  }, [])
  useEffect(() => { void load() }, [load])
  const selection = useSelectDelete({ enabled: user.role === 'admin', items: items || [],
    path: item => path + '/' + item._id,
    refresh: removed => setItems(previous => previous.filter(item => !removed.includes(item._id))) })
  const linkedPlan = planId && items?.find(item => item._id === planId)
  if (linkedPlan) return <>
    <button type="button" className="text-button campaign-back" onClick={() => go(returnMonth ? 'accounts-analytics/' + returnMonth : 'campaigns')}>
      <ArrowLeft size={16} />{returnMonth ? 'Back to analytics' : 'Back to plans'}
    </button>
    <header className="page-head campaign-report-head">
      <div><h1>{linkedPlan.title}</h1>
        {(linkedPlan.project || linkedPlan.date) && <div className="campaign-report-meta">
          {linkedPlan.project && <span>{linkedPlan.project}</span>}
          {linkedPlan.date && <span><CalendarDays size={15} />{formatDate(linkedPlan.date)}</span>}
        </div>}
      </div>
      <button type="button" className="button secondary" disabled={Boolean(downloading)} onClick={() => download(linkedPlan)}>
        <Download size={15} />{downloading ? 'Preparing…' : 'Download plan PDF'}
      </button>
    </header>
    {downloadError && <p className="error" role="alert">{downloadError}</p>}
    <CampaignUsage plan={linkedPlan} entries={entries} open={open} />
  </>
  if (editor) return <CampaignForm key={editor.record?._id || 'new'} record={editor.record}
    close={() => setEditor(null)} backLabel="Back to plans" onSave={saved => {
    setItems(previous => [saved, ...(previous || []).filter(item => item._id !== saved._id)])
    setEditor(null)
  }} />
  return <>
    <header className="page-head"><div><h1>Campaign planner</h1><p>Plan resources and estimate campaign costs.</p></div>
      <button className="button primary" onClick={() => setEditor({})}><Plus size={17} /> New campaign plan</button></header>
    {error && <div className="error" role="alert">{error} <button className="button secondary" onClick={load}>Retry</button></div>}
    {planId && items && !linkedPlan && <p className="error" role="alert">This campaign plan could not be found.</p>}
    {downloadError && <p className="error" role="alert">{downloadError}</p>}
    {items && <section className="panel">
      <div className="toolbar">{selection.controls}<button className="button secondary" onClick={load}>Refresh</button></div>
      {selection.feedback}
      {items.length ? <div className="table-scroll mobile-records campaign-mobile-list"><table role="table">
        <thead role="rowgroup"><tr role="row">{selection.active && <th role="columnheader">Select</th>}<th role="columnheader" scope="col" className="row-number-column">No.</th><th role="columnheader">Campaign</th><th role="columnheader">Date</th><th role="columnheader">Resources</th><th role="columnheader">Estimate</th><th role="columnheader"><span className="sr-only">Campaign actions</span></th></tr></thead>
        <tbody role="rowgroup">{items.map((item, index) => {
          return <tr role="row" key={item._id}>{selection.active && <td role="cell" className="mobile-record-select">{selection.checkbox(item)}</td>}
            <td role="cell" className="row-number-column"><RowNumber index={index} /></td>
            <th role="rowheader" scope="row"><button className="row-title" onClick={() => go('campaigns/' + item._id)}>{item.title}<ArrowUpRight className="campaign-title-arrow" size={15} aria-hidden="true" /></button>{item.project && <small>{item.project}</small>}</th>
            <td role="cell" data-label="Date">{formatDate(item.date)}</td><td role="cell" className="mobile-record-extra">{item.lines.length}</td><td role="cell" data-label="Estimate">{amount(campaignEstimate(item.lines))}</td>
            <td role="cell" className="mobile-record-actions"><div className="campaign-row-actions">
              <button className="button secondary campaign-open-action" onClick={() => go('campaigns/' + item._id)}>Open</button>
              <button type="button" className="button secondary campaign-edit-action" aria-label={'Edit ' + item.title} onClick={() => setEditor({ record: item })}><Pencil className="campaign-edit-icon" size={15} aria-hidden="true" /><span>Edit</span></button>
              <button type="button" className="button secondary campaign-download-action" disabled={Boolean(downloading)} onClick={() => download(item)}
                aria-label={'Download PDF for ' + item.title}><Download size={15} /><span>{downloading === item._id ? 'Preparing…' : 'Download PDF'}</span></button>
            </div></td>
          </tr>
        })}</tbody>
      </table></div> : <Empty title="No campaign plans yet" text="Start with the shoot checklist or add your own resources." />}
    </section>}
    {!items && !error && <p role="status">Loading campaign plans…</p>}
  </>
}
