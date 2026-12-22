import React, { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { billBalance } from '../../shared/workspace.js'
import { accountEntries, accountTypes, shiftMonth } from './accounts-data.js'
import { amount, api, Empty, formatDate, formatMonth, MonthPicker, RowNumber, today } from './ui.jsx'

const cashSeries = [
  ['expenses', 'Direct expenses', 'rust'], ['payments', 'Vendor payments', 'blue']
]
const planningSeries = [
  ['bills', 'Vendor invoices', 'blue'], ['campaigns', 'Campaign estimates', 'purple']
]
const budgetSeries = [
  ['expenses', 'Direct expenses', 'rust'], ['budget', 'Monthly budget', 'green']
]

const balanceSeries = [
  ['notDue', 'Open, not overdue', 'blue'], ['overdue', 'Overdue', 'rust']
]
const vendorSeries = [['vendors', 'New vendors', 'green']]
const count = new Intl.NumberFormat('en-IN')
const chartViews = {
  spending: { label: 'Spending', title: 'Cash outflow by month', series: cashSeries },
  budget: { label: 'Budget', title: 'Direct expenses vs. budget', series: budgetSeries },
  planning: { label: 'Bills & campaigns', title: 'Vendor invoices and campaign estimates', series: planningSeries },
  balances: { label: 'Open balances', title: 'Current open balances by invoice month', series: balanceSeries },
  vendors: { label: 'Vendors', title: 'New vendors by month', series: vendorSeries, format: count.format },
  categories: { label: 'Expense categories' }
}

function MonthComparison({ title, periods, series, format = amount }) {
  const peak = Math.max(0, ...periods.flatMap(period => series.map(([key]) => period[key] || 0)))
  const step = 10 ** Math.floor(Math.log10(Math.max(1, peak)))
  const max = Math.ceil(peak / step) * step || (format === amount ? 100 : 1)
  const firstActive = periods.findIndex(period => series.some(([key]) => period[key] > 0))
  const plottedPeriods = firstActive < 0 ? [] : periods.slice(firstActive)
  const current = periods.at(-1)
  return <div className="analytics-chart" id="analytics-chart">
    <h2>{title}</h2>
    <div className="analytics-legend">{series.map(([key, label, color]) =>
      <span key={key}><i className={'analytics-color ' + color} aria-hidden="true" />{label}
        <strong>{current[key] == null ? '—' : format(current[key])}</strong></span>)}</div>
    {plottedPeriods.length ? <div className="analytics-plot" role="img" aria-label={title + ' grouped by month. Exact amounts are available below.'}>
      <div className="analytics-axis" aria-hidden="true">
        <span>{format(max)}</span><span>{max > 1 && format(Math.round(max / 2))}</span><span>{format(0)}</span>
      </div>
      <div className="analytics-plot-groups" aria-hidden="true" style={{ '--month-count': plottedPeriods.length }}>
        {plottedPeriods.map(({ month, ...period }) => <div key={month}
          className={'analytics-plot-month' + (month === current.month ? ' selected-month' : '')}>
          <div className="analytics-columns">{series.map(([key, label, color]) =>
            <div key={key} className={'analytics-column analytics-color ' + color}
              title={label + ' · ' + (period[key] == null ? 'No data' : format(period[key]))}
              style={{ height: (period[key] || 0) / max * 100 + '%' }} />)}</div>
          <span className="analytics-plot-label">{formatMonth(month)}</span>
        </div>)}
      </div>
    </div> : <Empty title="No data to plot for these months" />}
    <details className="analytics-exact">
      <summary>View all six months</summary>
      <div className="table-scroll"><table>
        <thead><tr><th scope="col">Month</th>{series.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr></thead>
        <tbody>{periods.map(period => <tr key={period.month}><th scope="row">{formatMonth(period.month)}</th>
          {series.map(([key]) => <td key={key}>{period[key] == null ? '—' : format(period[key])}</td>)}</tr>)}</tbody>
      </table></div>
    </details>
  </div>
}

function ExpenseCategories({ entries }) {
  const categoryTotals = new Map()
  for (const entry of entries) if (entry.type === 'expenses') {
    categoryTotals.set(entry.category, (categoryTotals.get(entry.category) || 0) + entry.amount)
  }
  const total = [...categoryTotals.values()].reduce((sum, value) => sum + value, 0)
  return <div className="analytics-chart" id="analytics-chart">
    <h2>Direct expenses by category</h2>
    {!total ? <Empty title="No direct expenses this month" /> : <ul className="analytics-categories">
      {[...categoryTotals.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => <li key={label}>
        <div><span>{label}</span><strong>{amount(value)}</strong></div>
        <span className="analytics-track" aria-hidden="true"><span className="analytics-color rust" style={{ width: value / total * 100 + '%' }} /></span>
      </li>)}
    </ul>}
  </div>
}

export function AccountsAnalytics({ data, routeMonth, go, open, refreshKey }) {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(routeMonth || '') && Number(routeMonth.slice(0, 4)) >= 1001 && Number(routeMonth.slice(0, 4)) <= 9998
    ? routeMonth : today().slice(0, 7)
  const [campaigns, setCampaigns] = useState([])
  const [budgetData, setBudgetData] = useState(null)
  const [campaignProblem, setCampaignProblem] = useState('')
  const [loadingCampaigns, setLoadingCampaigns] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [filter, setFilter] = useState('')
  const [chart, setChart] = useState('spending')
  useEffect(() => {
    let active = true
    setLoadingCampaigns(true)
    setCampaignProblem('')
    api('/campaign-plans').then(items => { if (active) setCampaigns(items) })
      .catch(error => { if (active) setCampaignProblem(error.message) })
      .finally(() => { if (active) setLoadingCampaigns(false) })
    return () => { active = false }
  }, [refresh, refreshKey])
  useEffect(() => {
    let active = true
    const months = Array.from({ length: 6 }, (_, index) => shiftMonth(month, index - 5))
    setBudgetData(null)
    Promise.allSettled(months.map(period => api('/budget/' + period))).then(results => {
      if (!active) return
      const values = new Map(months.map((period, index) => [period, results[index].value?.amount ?? null]))
      setBudgetData({ month, values, failed: results.some(result => result.status === 'rejected') })
    })
    return () => { active = false }
  }, [month, refresh, refreshKey])

  const budgets = budgetData?.month === month ? budgetData : null
  const periods = Array.from({ length: 6 }, (_, index) => {
    const key = shiftMonth(month, index - 5)
    return { month: key, expenses: 0, payments: 0, bills: 0,
      vendors: 0, notDue: 0, overdue: 0, campaigns: campaignProblem || loadingCampaigns ? null : 0, budget: budgets?.values.get(key) }
  })
  const byMonth = new Map(periods.map(period => [period.month, period]))
  const entries = []
  const now = today()
  for (const entry of accountEntries(data, campaignProblem || loadingCampaigns ? [] : campaigns)) {
    const key = entry.date?.slice(0, 7)
    const period = byMonth.get(key)
    if (period) {
      if (entry.type === 'vendors') period.vendors++
      else period[entry.type] += entry.amount
      if (entry.type === 'bills') {
        const { date } = entry.record
        period[date && date < now ? 'overdue' : 'notDue'] += billBalance(entry.record)
      }
    }
    if (key === month) entries.push(entry)
  }
  const current = periods.at(-1)
  const previous = periods.at(-2)
  const spent = current.expenses + current.payments
  const previousSpent = previous.expenses + previous.payments
  const change = spent - previousSpent
  const rows = entries.filter(entry => !filter || filter === entry.type)
    .sort((a, b) => b.date.localeCompare(a.date) || b.record._id.localeCompare(a.record._id))
  const setMonth = value => go('accounts-analytics/' + value)

  function openEntry(entry) {
    if (entry.type === 'campaigns') return go('campaigns/' + entry.record._id + '/' + month)
    return open(entry.type === 'payments' ? 'bills' : entry.type, entry.record)
  }

  return <>
    <header className="page-head">
      <div><h1>Accounts analytics</h1><p>Monthly totals, trends, and activity.</p></div>
      <nav className="accounts-actions analytics-pagination" aria-label="Report month">
        <button type="button" className="button secondary" aria-label="Previous month" disabled={month === '1001-01'} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={17} /></button>
        <MonthPicker label="Analytics month" value={month} onChange={setMonth} />
        <button type="button" className="button secondary" aria-label="Next month" disabled={month === '9998-12'} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={17} /></button>
      </nav>
    </header>
    {(campaignProblem || budgets?.failed) && <div className="analytics-error error" role="alert">
      <span>Some {campaignProblem && budgets?.failed ? 'campaign and budget' : campaignProblem ? 'campaign' : 'budget'} data could not be loaded.</span>
      <button type="button" className="button secondary" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={15} />Retry</button>
    </div>}
    <section className="panel analytics-summary" aria-label={'Summary for ' + formatMonth(month)}>
      <div className="analytics-total"><span>Cash outflow</span><strong>{amount(spent)}</strong>
        <small>{change === 0 ? 'Same as' : amount(Math.abs(change)) + (change > 0 ? ' more than' : ' less than')} {formatMonth(previous.month)}</small></div>
      <div className="analytics-total"><span>Direct expenses</span><strong>{amount(current.expenses)}</strong>
        <small>{current.budget == null ? (budgets ? (budgets.failed ? 'Budget unavailable' : 'No budget set') : 'Loading budget…') : 'Budget ' + amount(current.budget)}</small></div>
      <div className="analytics-total"><span>Vendor payments</span><strong>{amount(current.payments)}</strong>
        <small>{amount(current.bills)} in vendor invoices</small></div>
      <div className="analytics-total"><span>Campaign estimates</span><strong>{current.campaigns == null ? '—' : amount(current.campaigns)}</strong>
        <small>{loadingCampaigns ? 'Loading campaigns…' : campaignProblem ? 'Campaign data unavailable' : entries.filter(entry => entry.type === 'campaigns').length + ' plans'}</small></div>
    </section>
    <section className="panel analytics-report" aria-label="Account charts">
      <div className="analytics-chart-switcher" role="group" aria-label="Choose a chart">
        {Object.entries(chartViews).map(([key, view]) => <button key={key} type="button"
          aria-pressed={chart === key} aria-controls="analytics-chart" onClick={() => setChart(key)}>{view.label}</button>)}
      </div>
      {chart === 'categories' ? <ExpenseCategories entries={entries} />
        : <MonthComparison key={chart} periods={periods} {...chartViews[chart]} />}
    </section>
    <section className="panel">
      <div className="panel-head analytics-activity-head">
        <div><h2>Activity in {formatMonth(month)}</h2><p>{rows.length} {rows.length === 1 ? 'record' : 'records'} · Latest first</p></div>
        <select aria-label="Filter monthly activity" value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="">All activity</option>
          <option value="expenses">Direct expenses</option><option value="payments">Vendor payments</option>
          <option value="bills">Client bills</option><option value="campaigns">Campaign plans</option><option value="vendors">New vendors</option>
        </select>
      </div>
      {rows.length ? <div className="table-scroll mobile-records"><table role="table">
        <thead role="rowgroup"><tr role="row"><th role="columnheader" className="row-number-column" scope="col">No.</th><th role="columnheader" scope="col">Record</th><th role="columnheader" scope="col">Type</th>
          <th role="columnheader" scope="col">Date</th><th role="columnheader" scope="col" className="analytics-amount">Amount</th></tr></thead>
        <tbody role="rowgroup">{rows.map((entry, index) => <tr role="row" key={entry.type + '/' + entry.record._id + '/' + (entry.id || index)}>
          <td role="cell" className="row-number-column"><RowNumber index={index} /></td>
          <th role="rowheader" scope="row"><button type="button" className="row-title" onClick={() => openEntry(entry)}>{entry.title}</button>
            {entry.detail && <small>{entry.detail}</small>}</th>
          <td role="cell" data-label="Type">{accountTypes[entry.type]}</td><td role="cell" data-label="Date">{formatDate(entry.date)}</td>
          <td role="cell" data-label="Amount" className="analytics-amount">{entry.amount == null ? '—' : amount(entry.amount)}</td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No matching activity this month" />}
    </section>
  </>
}
