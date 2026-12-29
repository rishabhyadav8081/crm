import React, { useState } from 'react'
import { Plus } from 'lucide-react'
import { amount, Empty, formatDate, latestFirst } from './ui.jsx'
import './people.css'

// For managers without Accounts: record an expense and see your own entries. Totals stay with the accounts team.
export function MyExpenses({ items, add }) {
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const visible = items.filter(item => [item.title, item.category, item.reference].some(value => value?.toLowerCase().includes(search)))
    .sort((a, b) => latestFirst(a, b, 'date'))
  return <>
    <div className="page-head"><div><h1>My expenses</h1><p>Record an expense for the accounts team. You see only the entries you added.</p></div>
      <button type="button" className="button primary" onClick={add}><Plus size={17} />Add expense</button></div>
    <section className="panel">
      {items.length > 0 && <div className="toolbar"><input type="search" aria-label="Search my expenses" placeholder="Search my expenses" value={query} onChange={event => setQuery(event.target.value)} /></div>}
      {visible.length ? <ul className="people-list expense-list">{visible.map(item => <li key={item._id}>
        <div className="people-info"><strong>{item.title}</strong><span>{[item.category, item.reference].filter(Boolean).join(' · ') || 'No category'}</span></div>
        <span>{formatDate(item.date)}</span><strong>{amount(item.amount)}</strong></li>)}</ul>
        : <Empty title={items.length ? 'No matching expenses' : 'No expenses added yet'} text={items.length ? '' : 'To correct an entry after saving, ask the accounts team.'} />}
    </section>
  </>
}
