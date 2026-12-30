import React, { useEffect, useState } from 'react'
import { Check, MessageSquareWarning } from 'lucide-react'
import { missingApproval } from '../../shared/work.js'
import { api, formatDate } from './ui.jsx'
import './work.css'

// Who approved a post, who still has to, and the two choices for a manager or admin.
export function ReviewPanel({ item, busy, act, compact }) {
  const [rejecting, setRejecting] = useState(false)
  const [mode, setMode] = useState('both')
  const { review } = item
  const waiting = review?.state === 'waiting'
  useEffect(() => { if (waiting && item.canReview) api('/work/settings').then(value => setMode(value.posts)).catch(() => {}) }, [waiting, item.canReview])
  if (!review || (!item.ready && review.state !== 'rejected')) return null
  const missing = waiting ? missingApproval(review.approvals, mode) : []
  return <section className={'rv-panel rv-' + review.state}>
    {review.state === 'rejected' ? <><strong><MessageSquareWarning size={16} aria-hidden="true" />Sent back by {review.name}</strong><p className="rv-comment">{review.comment}</p></>
      : <><strong>{waiting ? 'Waiting for approval' : 'Approved'}</strong>
        <ul className="rv-steps">{review.approvals.map(entry => <li key={entry.role} className="rv-done"><Check size={14} aria-hidden="true" />{entry.name} <span>{entry.role === 'admin' ? 'Admin' : 'Manager'}, {formatDate(entry.at)}</span></li>)}
          {missing.map(role => <li key={role}><i aria-hidden="true" />{role[0].toUpperCase() + role.slice(1)} still has to approve</li>)}</ul></>}
    {waiting && item.canReview && (rejecting ? <form className="rv-form" onSubmit={event => { event.preventDefault(); act({ decision: 'reject', comment: new FormData(event.currentTarget).get('comment') }) }}>
      <label>What needs to change?<textarea name="comment" required minLength={3} maxLength={2000} rows={compact ? 2 : 3} autoFocus /></label>
      <div><button type="button" className="button secondary" disabled={busy} onClick={() => setRejecting(false)}>Cancel</button><button className="button project-delete-confirm" disabled={busy}>Send back</button></div></form>
      : <div className="rv-actions">{item.canApprove && <button type="button" className="button primary" disabled={busy} onClick={() => act({ decision: 'approve' })}><Check size={16} />Approve</button>}
        <button type="button" className="button secondary" disabled={busy} onClick={() => setRejecting(true)}>Send back</button></div>)}
    {!compact && item.reviewLog?.some(entry => entry.action === 'Sent back') && review.state !== 'rejected' && <details><summary>Earlier comments</summary><ul>{item.reviewLog.filter(entry => entry.comment).map(entry => <li key={entry.at}>{entry.name}, {formatDate(entry.at)}: {entry.comment}</li>)}</ul></details>}
  </section>
}
