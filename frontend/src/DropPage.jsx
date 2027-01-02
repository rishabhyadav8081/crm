import React, { useCallback, useEffect, useState } from 'react'
import { CheckCheck, FolderUp, Upload } from 'lucide-react'
import { isContentMaker, isSocialManager, itemClients } from '../../shared/content-calendar.js'
import { approvalModes, assignsWork, isOpen } from '../../shared/work.js'
import { management } from '../../shared/workspace.js'
import { CameraFiles } from './CameraFiles.jsx'
import { BulkUpload } from './BulkUpload.jsx'
import { DropDialog } from './ContentBox.jsx'
import { ContentDetail } from './ContentCalendar.jsx'
import { contentState } from './ContentCalendarGrid.jsx'
import { MediaCollage, MediaThumb } from './ContentMedia.jsx'
import { calendarPath } from './content-upload.js'
import { ReviewPanel } from './ReviewPanel.jsx'
import { api, Badge, Dialog, Empty, formatDate } from './ui.jsx'
import './content-calendar.css'
import './people.css'
import './work.css'

const states = [['waiting', 'Waiting for approval'], ['rejected', 'Sent back'], ['approved', 'Approved'], ['all', 'All']]
export function ApprovalSetting({ field, label }) {
  const [settings, setSettings] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api('/work/settings').then(setSettings).catch(() => {}) }, [])
  if (!settings) return null
  async function change(event) {
    const next = { ...settings, [field]: event.target.value }
    try { setSettings(await api('/work/settings', 'PUT', next)); setError('') } catch (problem) { setError(problem.message) }
  }
  return <label className="cc-filter">{label}<select value={settings[field]} onChange={change}>{Object.entries(approvalModes).map(([mode, text]) => <option key={mode} value={mode}>{text}</option>)}</select>{error && <span className="overdue">{error}</span>}</label>
}

// Everything is shown before it is approved. Take out what is not right, and send that one back on its own.
function ApproveMany({ items, names, close, done }) {
  const [left, setLeft] = useState([])
  const [progress, setProgress] = useState(0)
  const [working, setWorking] = useState(false)
  const chosen = items.filter(item => !left.includes(item.id))
  async function approve() {
    setWorking(true)
    let approved = 0, failed = 0
    for (const item of chosen) {
      try { await api(calendarPath + '/' + item.id + '/review', 'PUT', { version: item.version, decision: 'approve' }); approved++ } catch { failed++ }
      setProgress(approved + failed)
    }
    await done('Your approval is saved for ' + approved + (approved === 1 ? ' post.' : ' posts.') + (failed ? ' ' + failed + ' changed in the meantime. Look at ' + (failed === 1 ? 'it' : 'them') + ' again.' : ''))
  }
  return <Dialog title="Approve several posts" close={close} busy={working} className="cc-dialog bu-dialog"><div className="detail-body">
    <p>Look through these and untick anything that is not right.</p>
    <ul className="am-list">{items.map(item => <li key={item.id}><label><MediaCollage item={item} /><span className="am-title"><input type="checkbox" disabled={working} checked={!left.includes(item.id)} onChange={() => setLeft(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id])} /><span><strong>{item.title}</strong><br />{itemClients(item).map(id => names[id] || 'Client').join(', ')}</span></span></label></li>)}</ul>
    <div className="dialog-actions"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button type="button" className="button primary" disabled={working || !chosen.length} onClick={approve}><CheckCheck size={16} />{working ? 'Approving ' + progress + ' of ' + chosen.length + '…' : 'Approve ' + chosen.length}</button></div>
  </div></Dialog>
}

// Finished work from each person, and its approval. Staff see their own. The camera team's raw files are on the second tab.
export function DropPage({ user, team, route, go, refreshCounts }) {
  const assign = assignsWork(user), reviews = management(user)
  const [state, setState] = useState(reviews ? 'waiting' : 'all')
  const [person, setPerson] = useState('')
  const [client, setClient] = useState('')
  const [data, setData] = useState(null)
  const [options, setOptions] = useState({ clients: [], projects: [], tasks: [] })
  const [settings, setSettings] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const camera = route === 'camera' && assign
  const [drive, setDrive] = useState('')
  const checkDrive = useCallback(() => { if (user.role === 'admin') api('/drive-check').then(result => setDrive(result.problem)).catch(() => {}) }, [user.role])
  useEffect(() => { checkDrive() }, [checkDrive])
  const load = useCallback(async () => {
    const result = await api('/drop-box?state=' + state + (person ? '&person=' + person : ''))
    setData({ ...result, state, person })
    setError('')
    void refreshCounts()
    return result
  }, [state, person, refreshCounts])
  const refresh = useCallback(() => load().catch(problem => setError(problem.message)), [load])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    api('/handoff-drive').then(setSettings).catch(() => setSettings({ enabled: false }))
    Promise.all([api('/work/options'), api('/tasks')]).then(([names, tasks]) => setOptions({ ...names, tasks: tasks.filter(task => isOpen(task) && task.assignees.includes(user._id)) })).catch(problem => setError(problem.message))
  }, [user._id])
  // A link from a task opens the item that was sent back.
  const linked = /^[a-f\d]{24}$/.test(route || '') ? route : ''
  useEffect(() => { if (linked) { setState('all'); setDialog({ id: linked }) } }, [linked])
  const current = data?.state === state && data.person === person ? data : null
  const names = Object.fromEntries((data?.clients || []).map(entry => [entry._id, entry.title]))
  const nameOf = id => data?.people.find(entry => entry._id === id)?.name || 'Former team member'
  const items = (current?.items || []).filter(item => !client || itemClients(item).includes(client))
  const approvable = items.filter(item => item.canApprove)
  const selected = dialog?.id && data?.items.find(item => item.id === dialog.id)
  async function review(item, details) {
    setBusy(item.id)
    try {
      const result = await api(calendarPath + '/' + item.id + '/review', 'PUT', { version: item.version, ...details })
      setNotice(details.decision === 'reject' ? '“' + item.title + '” was sent back with your comment.' : result.state === 'approved' ? '“' + item.title + '” is approved and ready to post.' : 'Your approval of “' + item.title + '” is saved. One more approval is needed.')
      await load()
    } catch (problem) { await refresh(); setError(problem.message) }
    finally { setBusy('') }
  }
  return <>
    <div className="page-head"><div><h1>Drop box</h1><p>{assign ? 'Finished work from the team, and raw files from the camera team.' : 'Drop what you finished. You can follow its approval here.'}</p></div>
      {!camera && <div className="db-head"><button type="button" className="button secondary" disabled={!data} onClick={() => { setNotice(''); setDialog({ mode: 'bulk' }) }}><FolderUp size={17} />Bulk upload</button><button type="button" className="button primary" disabled={!data} onClick={() => { setNotice(''); setDialog({ mode: 'drop' }) }}><Upload size={17} />Drop finished work</button></div>}</div>
    {assign && <div className="people-tabs" role="group" aria-label="Section"><button type="button" aria-pressed={!camera} onClick={() => go('dropbox')}>Finished work</button><button type="button" aria-pressed={camera} onClick={() => go('dropbox/camera')}>Camera files</button></div>}
    {error && <p className="error" role="alert">{error} <button type="button" className="text-button" onClick={refresh}>Retry</button></p>}
    {drive && <p className="error" role="alert"><strong>Uploads are not working.</strong> {drive} <button type="button" className="text-button" onClick={checkDrive}>Check again</button></p>}
    {notice && <p className="team-notice" role="status">{notice}</p>}
    {camera ? <CameraFiles user={user} assign team={team} options={options} go={go} /> : <>
      <div className="wb-filters"><label className="cc-filter">Status<select value={state} onChange={event => { setNotice(''); setState(event.target.value) }}>{states.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {assign && <label className="cc-filter">Person<select value={person} onChange={event => setPerson(event.target.value)}><option value="">Everyone</option>{(data?.people || []).map(entry => <option key={entry._id} value={entry._id}>{entry.name}</option>)}</select></label>}
        <label className="cc-filter">Client<select value={client} onChange={event => setClient(event.target.value)}><option value="">All clients</option>{(data?.clients || []).map(entry => <option key={entry._id} value={entry._id}>{entry.title}</option>)}</select></label>
        {user.role === 'admin' && <ApprovalSetting field="posts" label="Every post needs" />}
        {reviews && approvable.length > 1 && <button type="button" className="button secondary db-many" onClick={() => { setNotice(''); setDialog({ mode: 'approve' }) }}><CheckCheck size={16} />Approve several ({approvable.length})</button>}</div>
      {!current ? !error && <p role="status">Loading…</p> : items.length ? <ul className="db-grid">{items.map(item => <li key={item.id} className="panel">
        <button type="button" className="db-open" onClick={() => { setNotice(''); setDialog({ id: item.id }) }}><span className="cc-cover">{item.attachments[0] && <MediaThumb item={item} file={item.attachments[0]} backdrop />}{item.attachments.length > 1 && <span className="cc-count">{item.attachments.length} files</span>}</span>
          <strong>{item.title}</strong><span className="db-by">By {nameOf(item.createdBy)}</span><span className="wb-note">{itemClients(item).map(id => names[id] || 'Client').join(', ')}{item.date ? ' · Planned for ' + formatDate(item.date) : ''}</span>
          {item.source && <span className="wb-note">{item.source.type === 'task' ? 'Task' : 'Project'}: {item.source.title}</span>}</button>
        {item.review && (item.ready || item.review.state === 'rejected') ? <ReviewPanel compact item={item} busy={busy === item.id} act={details => review(item, details)} /> : <Badge status={contentState(item).label} />}
        {item.review?.state === 'rejected' && item.createdBy === user._id && <button type="button" className="button primary" onClick={() => setDialog({ id: item.id })}>Change files and send again</button>}
      </li>)}</ul> : <section className="panel"><Empty title={state === 'waiting' ? 'Nothing is waiting for approval' : state === 'rejected' ? 'Nothing was sent back' : 'Nothing here yet'} text={isContentMaker(user) ? 'Drop finished work to send it for approval.' : ''} /></section>}
    </>}
    {dialog?.mode === 'approve' && <ApproveMany items={approvable} names={names} close={() => setDialog(null)} done={async message => { setDialog(null); setNotice(message); await refresh() }} />}
    {dialog?.mode === 'bulk' && <BulkUpload user={user} clients={options.clients} settings={settings} client={client} close={() => setDialog(null)}
      saved={async count => { setDialog(null); if (count) setNotice(count === 1 ? 'Sent for approval.' : count + ' posts sent for approval.'); await refresh() }} />}
    {dialog?.mode === 'drop' && <DropDialog user={user} clients={options.clients} options={options} settings={settings} client={client} close={() => setDialog(null)}
      saved={async count => { setDialog(null); if (count) setNotice(count === 1 ? 'Sent for approval.' : count + ' posts sent for approval.'); await refresh() }} />}
    {selected && <ContentDetail key={selected.id} item={selected} settings={settings} project={selected.source?.title} names={names} team={(data?.people || []).map(entry => ({ ...entry, active: true }))} socialManagers={team.filter(entry => isSocialManager(entry))} user={user} manage={reviews}
      close={() => { setDialog(null); if (linked) go('dropbox') }} reload={load} edit={() => go('calendar')} schedule={() => go('calendar')} viewOnly />}
  </>
}
