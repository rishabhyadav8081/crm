import React, { useState } from 'react'
import { ArrowUpRight, Plus } from 'lucide-react'
import { billBalance, billStatus } from '../../shared/workspace.js'
import { amount, Badge, Empty, formatDate, MonthPicker, sum, titleOf, today, RowNumber, latestFirst } from './ui.jsx'

import { vendorPayments } from './accounts-data.js'

export function Accounts({ data, add, open, go }) {
  const [month, setMonth] = useState(today().slice(0, 7))
  const [view, setView] = useState('outstanding')
  const now = today()
  const outstanding = data.bills.filter(bill => billBalance(bill) > 0)
  const overdue = outstanding.filter(bill => bill.date && bill.date < now)
  const expenses = data.expenses.filter(expense => expense.date?.startsWith(month))
  const payments = vendorPayments(data.bills).filter(payment => payment.date?.startsWith(month))
  const metrics = [
    { key: 'outstanding', label: 'Outstanding bills', rows: outstanding, total: outstanding.reduce((total, bill) => total + billBalance(bill), 0) },
    { key: 'overdue', label: 'Overdue bills', rows: overdue, total: overdue.reduce((total, bill) => total + billBalance(bill), 0) },
    { key: 'payments', label: 'Vendor payments this period', rows: payments, total: sum(payments) },
    { key: 'expenses', label: 'Direct expenses this period', rows: expenses, total: sum(expenses) }
  ]
  const selected = metrics.find(metric => metric.key === view)
  const isExpense = view === 'expenses'
  const isPayment = view === 'payments'
  const isBill = !isExpense && !isPayment
  const rows = [...selected.rows].sort((a, b) => isBill
    ? (a.date || '9999').localeCompare(b.date || '9999') || latestFirst(a, b)
    : latestFirst(a, b, 'date'))
  return <>
    <header className="page-head"><div><h1>Accounts overview</h1><p>See what’s due and where money went.</p></div>
      <div className="accounts-actions">
        {data.vendors.length > 0 && <button className="button secondary" onClick={() => add('vendors')}><Plus size={16} />New vendor</button>}
        <button className="button primary" onClick={() => add(data.vendors.length ? 'bills' : 'vendors')}>
          <Plus size={16} />{data.vendors.length ? 'New bill' : 'Add first vendor'}</button>
        <button className="button secondary" onClick={() => add('expenses')}><Plus size={16} />New expense</button>
      </div>
    </header>
    <section className="panel expense-summary">
      <div className="panel-head"><h2>Balances and spending</h2>
        <MonthPicker label="Spending month" value={month} onChange={setMonth} /></div>
      <div className="expense-metrics accounts-metrics">{metrics.map(({ key, label, total }) =>
        <button type="button" key={key} className="accounts-metric" aria-pressed={view === key}
          aria-controls="accounts-records" onClick={() => setView(key)}><span>{label}</span><strong>{amount(total)}</strong></button>)}</div>
    </section>
    <section className="panel" id="accounts-records">
      <div className="panel-head"><div><h2>{selected.label}</h2><p>{isBill ? 'Earliest due date first' : 'Latest first'}</p></div>
        <button className="button secondary" onClick={() => go(isExpense ? 'expenses/' + month : 'bills')}>
          {isExpense ? 'Open expenses' : 'View all bills'} <ArrowUpRight size={15} />
        </button>
      </div>
      {rows.length ? <div className="table-scroll"><table>
        <thead><tr><th scope="col" className="row-number-column">No.</th><th>{isExpense ? 'Expense' : 'Invoice'}</th><th>{isBill ? 'Due date' : 'Date'}</th>
          <th>{isBill ? 'Balance' : 'Amount'}</th><th>{isExpense ? 'Category' : isPayment ? 'Payment method' : 'Status'}</th></tr></thead>
        <tbody>{rows.map((row, index) => {
          const bill = isPayment ? row.bill : row
          const record = isExpense ? row : bill
          return <tr key={isPayment ? bill._id + '/' + row._id : row._id}>
            <td className="row-number-column"><RowNumber index={index} /></td>
            <th scope="row">
              <button className="row-title" onClick={() => open(isExpense ? 'expenses' : 'bills', record)}>{record.title}</button>
              <small>{isExpense ? row.campaign || 'General' : titleOf(data.vendors, bill.vendor)}</small>
            </th>
            <td>{formatDate(row.date)}</td><td>{amount(isBill ? billBalance(bill) : row.amount)}</td>
            <td>{isExpense ? row.category || '—' : isPayment ? row.method || '—' : <Badge status={billStatus(bill, now)} />}</td>
          </tr>
        })}</tbody>
      </table></div> : <Empty title={isBill ? 'No bills to display' : 'No records for this month'} />}
    </section>
  </>
}
