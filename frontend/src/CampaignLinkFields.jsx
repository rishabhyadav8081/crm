import React, { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { allocationLineAmount, campaignResourceId, resourceAllocations } from '../../shared/campaigns.js'
import { amount, api, MoneyInput } from './ui.jsx'

const blankRow = () => ({ key: crypto.randomUUID(), resourceId: '', quantity: 1 })

export function CampaignLinkFields({ record, disabled, onTotalChange }) {
  const [plans, setPlans] = useState(null)
  const [error, setError] = useState('')
  const [campaign, setCampaign] = useState(record?.campaignId || '')
  const [rows, setRows] = useState(() => {
    const saved = record ? resourceAllocations(record) : []
    return saved.length ? saved.map(row => ({ ...row, unitCost: Math.round(row.amount / row.quantity), saved: row, key: crypto.randomUUID() })) : [blankRow()]
  })
  useEffect(() => {
    let active = true
    api('/campaign-plans').then(value => { if (active) setPlans(value) })
      .catch(() => { if (active) setError('Campaigns could not load. Reopen this form to retry.') })
    return () => { active = false }
  }, [])
  useEffect(() => {
    const total = campaign && plans
      ? rows.reduce((sum, row) => sum + allocationLineAmount(row.quantity, row.unitCost || 0, row.saved?.resourceId === row.resourceId ? row.saved : null), 0) : null
    onTotalChange(total)
  }, [campaign, plans, rows, onTotalChange])
  const plan = plans?.find(item => item._id === campaign)
  const resources = plan?.lines.map((line, index) => ({
    ...line, id: campaignResourceId(line, index)
  })) || []
  return <section className="wide campaign-link-panel">
    <label>Campaign
      <select name="campaignId" value={campaign} disabled={!plans || disabled} onChange={event => {
        setCampaign(event.target.value)
        setRows([blankRow()])
      }}>
        <option value="">{plans ? 'No campaign' : error ? 'Campaigns unavailable' : 'Loading campaigns…'}</option>
        {campaign && !plan && <option value={campaign}>{record?.campaign || 'Saved campaign'}</option>}
        {plans?.map(item => <option key={item._id} value={item._id}>{item.title}{item.project ? ' · ' + item.project : ''}</option>)}
      </select>
      {record?.campaign && !record.campaignId && !campaign && <small>Existing label: {record.campaign}</small>}
    </label>
    {campaign && plans && <>
      <div className="campaign-allocation-head"><h3>Resources used</h3>
        <button type="button" className="button secondary" disabled={disabled || rows.length >= resources.length || rows.length >= 40}
          onClick={() => setRows(previous => [...previous, blankRow()])}><Plus size={15} /> Add resource</button></div>
      {rows.map((row, index) => {
        const line = resources.find(item => item.id === row.resourceId)
        return <div className="campaign-allocation-row" key={row.key}>
          <label>Resource
            <select name="allocationResource" required value={row.resourceId} onChange={event => {
              const resourceId = event.target.value
              setRows(previous => previous.map(item => item.key === row.key ? { ...item, resourceId } : item))
            }}>
              <option value="">Select a resource</option>
              {row.resourceId && !line && <option value={row.resourceId}>{row.resource || 'Previously linked resource'}</option>}
              {resources.map(item => <option key={item.id} value={item.id}
                disabled={rows.some(other => other.key !== row.key && other.resourceId === item.id)}>{item.resource} · {item.category}</option>)}
            </select>
            {line && <small>{line.quantity} planned at {amount(line.rate)} each</small>}
          </label>
          <label>Quantity<input name="allocationQuantity" type="number" min="1" max="999" required value={row.quantity} onChange={event => {
            const quantity = event.target.value === '' ? '' : Number(event.target.value)
            setRows(previous => previous.map(item => item.key === row.key ? { ...item, quantity } : item))
          }} /></label>
          <label>Unit cost (₹)<MoneyInput name="allocationUnitCost" value={row.unitCost} allowZero onAmountChange={value =>
              setRows(previous => previous.map(item => item.key === row.key ? { ...item, unitCost: value } : item))} />
            <small>Line total: {amount(allocationLineAmount(row.quantity, row.unitCost || 0, row.saved?.resourceId === row.resourceId ? row.saved : null))}</small></label>
          {rows.length > 1 && <button type="button" className="button secondary" disabled={disabled} aria-label={'Remove resource ' + (index + 1)}
              onClick={() => setRows(previous => previous.filter(item => item.key !== row.key))}>Remove</button>}
        </div>
      })}
    </>}
    {error && <p className="error" role="status">{error}</p>}
  </section>
}
