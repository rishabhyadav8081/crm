import React, { useState } from 'react'
import { api, Dialog } from './ui.jsx'

export function useSelectDelete({ enabled, items, path, refresh, selectLabel = 'Select', describe = item => item.title, warning = 'This permanently removes the selected records and any history or attachments stored with them.' }) {
  const [selecting, setSelecting] = useState(false)
  const [ids, setIds] = useState([])
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const selected = items.filter(item => ids.includes(item._id))

  function start() {
    setResult('')
    setIds([])
    setSelecting(true)
  }
  async function remove() {
    setBusy(true)
    const removed = []
    const errors = []
    for (const item of pending) {
      try {
        await api(path(item), 'DELETE', { version: item.updatedAt })
        removed.push(item._id)
      } catch (error) {
        errors.push(describe(item) + ' — ' + error.message)
      }
    }
    setIds(previous => previous.filter(id => !removed.includes(id)))
    try {
      await refresh(removed)
    } catch (error) {
      errors.push(error.message)
    }
    setResult([removed.length ? 'Deleted ' + removed.length + (removed.length === 1 ? ' item.' : ' items.') : '', ...errors].filter(Boolean).join(' '))
    setPending(null)
    setBusy(false)
    if (!errors.length) {
      setSelecting(false)
      setIds([])
    }
  }

  const active = enabled && selecting
  return {
    active,
    controls: enabled && <div className="selection-controls">
      {active ? <>
        <button type="button" className="button secondary" onClick={() => { setSelecting(false); setIds([]) }}>Cancel selection</button>
        <button type="button" className="button project-delete-confirm" disabled={!selected.length}
          onClick={() => setPending(selected)}>Delete selected ({selected.length})</button>
      </> : <button type="button" className="button secondary" disabled={!items.length} onClick={start}>{selectLabel}</button>}
    </div>,
    checkbox: item => active && <input className="record-checkbox" type="checkbox" aria-label={'Select ' + describe(item)}
      checked={ids.includes(item._id)} onChange={event => {
        const checked = event.target.checked
        setIds(previous => checked ? [...previous, item._id] : previous.filter(id => id !== item._id))
      }} />,
    feedback: enabled && <>
      {result && <p className="selection-result" role="status">{result}</p>}
      {pending && <Dialog title={'Delete ' + pending.length + (pending.length === 1 ? ' selected item?' : ' selected items?')}
        busy={busy} close={() => setPending(null)}>
        <div className="detail-body">
          <p>{warning}</p>
          <ul className="selection-preview">{pending.map(item => <li key={item._id}>{describe(item)}</li>)}</ul>
          <div className="dialog-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
            <button type="button" className="button project-delete-confirm" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Confirm deletion'}</button>
          </div>
        </div>
      </Dialog>}
    </>
  }
}
