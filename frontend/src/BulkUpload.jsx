import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Clapperboard, FileText, FolderUp, Layers, Split, Trash2 } from 'lucide-react'
import { maxContentFiles, previewType } from '../../shared/content-calendar.js'
import { byFolder, inSets, makeSet, mapToTasks, singles, splitSet } from '../../shared/bulk.js'
import { extraPosts, filesNeeded, isCombined, isOpen, needsFiles, progressLabel } from '../../shared/work.js'
import { management } from '../../shared/workspace.js'
import { DropBox, kindOf, UploadProgress, useUploads } from './ContentBox.jsx'
import { byPath, isHidden, isZip, readZip, unpack } from './unzip.js'
import { api, Dialog } from './ui.jsx'
import './bulk.css'

const most = 200
// Small previews are made one at a time, so a month of large creatives does not slow the page down.
let line = Promise.resolve()
function smallPicture(file) {
  const made = line.then(async () => {
    const picture = await createImageBitmap(file, { resizeWidth: 320, resizeQuality: 'medium' })
    const canvas = document.createElement('canvas')
    canvas.width = picture.width; canvas.height = picture.height
    canvas.getContext('2d').drawImage(picture, 0, 0)
    picture.close()
    return URL.createObjectURL(await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.8)))
  })
  line = made.catch(() => {})
  return made
}
function Preview({ file }) {
  const type = previewType(file.name)
  const [url, setUrl] = useState('')
  useEffect(() => {
    let current = true, own = ''
    if (type === 'image') smallPicture(file).then(value => { own = value; if (current) setUrl(value); else URL.revokeObjectURL(value) }).catch(() => {})
    if (type === 'video') { own = URL.createObjectURL(file); setUrl(own) }
    return () => { current = false; if (own) URL.revokeObjectURL(own) }
  }, [file, type])
  return <span className="bu-picture">{url && type === 'image' ? <img src={url} alt="" draggable={false} /> : url && type === 'video' ? <video src={url + '#t=0.1'} muted playsInline preload="metadata" tabIndex={-1} /> : <FileText size={24} aria-hidden="true" />}
    {type === 'video' && <i aria-hidden="true"><Clapperboard size={13} /></i>}</span>
}

// Many creatives at once, from a ZIP or as files. They are arranged into sets and single posts, and linked to the work they belong to.
export function BulkUpload({ user, initialFiles = [], task, client = '', clients, settings, close, saved }) {
  const [files, setFiles] = useState([])
  const [groups, setGroups] = useState([])
  const [chosen, setChosen] = useState([])
  const [clientId, setClientId] = useState(task?.client || client)
  const [work, setWork] = useState({ tasks: [], projects: [] })
  const [under, setUnder] = useState(task ? 'task:' + task._id : null)
  const [size, setSize] = useState(3)
  const [opening, setOpening] = useState('')
  const { progress, error, setError, working, start, retry, leave } = useUploads(settings, saved)
  const next = useRef(0), alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    if (!task) Promise.all([api('/work/options'), api('/tasks')]).then(([options, tasks]) => setWork({ projects: options.projects, tasks: tasks.filter(entry => isOpen(entry) && needsFiles(entry) && (management(user) || entry.assignees.includes(user._id)))
      .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.title.localeCompare(b.title, 'en', { numeric: true })) })).catch(problem => setError(problem.message))
  }, [task, user, setError])
  const tasks = task ? [task] : work.tasks.filter(entry => entry.client === clientId), projects = work.projects.filter(entry => entry.client === clientId)
  const combined = tasks.filter(isCombined), separate = tasks.filter(entry => !isCombined(entry))
  // The client's combined creative task is the usual choice. Without one, each post completes one open task.
  const target = under ?? (combined.length ? 'task:' + (combined.find(entry => entry.kind === 'graphic') || combined[0])._id : separate.length > 1 ? 'each' : '')
  const each = target === 'each', single = target.startsWith('task:') && tasks.find(entry => 'task:' + entry._id === target)
  const byKey = useMemo(() => Object.fromEntries(files.map(file => [file.key, file])), [files])
  const folders = files.some(file => file.path.includes('/'))
  const arrange = value => { setChosen([]); setGroups(value) }
  // Filled in by itself until someone chooses another task.
  const chosenTasks = groups.map(group => group.task).filter(Boolean)
  const suggested = each ? mapToTasks(groups.map(group => group.task === undefined ? group : { files: [-1] }), separate.filter(entry => !chosenTasks.includes(entry._id)), key => key >= 0 && previewType(byKey[key]?.name || '') === 'video') : []
  const taskOf = (group, index) => group.task ?? (suggested[index] || 'later')
  // What goes beyond the work is saved, and offered again in the client's next task.
  const beyond = single && isCombined(single) ? extraPosts(groups.map(group => group.files.length), filesNeeded(single) - (single.sent || 0)) : []
  const isLater = (group, index) => target === 'later' || (each ? taskOf(group, index) === 'later' : Boolean(beyond[index]))

  async function add(list) {
    setError('')
    const added = []
    try {
      for (const file of Array.from(list)) {
        if (!isZip(file)) { if (!isHidden(file.name)) added.push({ file, name: file.name, path: file.name }); continue }
        setOpening('Opening ' + file.name + '…')
        const entries = await readZip(file)
        if (!entries.length) throw new Error(file.name + ' has no files in it.')
        if (entries.length + added.length + files.length > most) throw new Error('Upload up to ' + most + ' files at a time.')
        for (const [index, entry] of entries.entries()) {
          if (!alive.current) return
          setOpening('Opening file ' + (index + 1) + ' of ' + entries.length + '…')
          const unpacked = await unpack(file, entry)
          added.push({ file: unpacked, name: unpacked.name, path: entry.path })
        }
      }
      if (added.length + files.length > most) throw new Error('Upload up to ' + most + ' files at a time.')
      if (added.some(entry => isZip(entry.file))) throw new Error('There is a ZIP inside this ZIP. Open it on your computer first.')
      const fresh = added.sort(byPath).map(entry => ({ ...entry, key: next.current++ }))
      setFiles(current => [...current, ...fresh])
      setGroups(current => [...current, ...byFolder(fresh)])
    } catch (problem) { if (alive.current) setError(problem.message) }
    finally { if (alive.current) setOpening('') }
  }
  const began = useRef(false)
  useEffect(() => { if (initialFiles.length && !began.current) { began.current = true; void add(initialFiles) } })
  const choose = key => { setError(''); setChosen(current => current.includes(key) ? current.filter(value => value !== key) : [...current, key]) }
  function remove(key) {
    setFiles(current => current.filter(file => file.key !== key))
    setGroups(current => current.map(group => ({ ...group, files: group.files.filter(value => value !== key) })).filter(group => group.files.length))
    setChosen(current => current.filter(value => value !== key))
  }
  const change = (index, values) => setGroups(current => current.map((group, position) => position === index ? { ...group, ...values } : group))
  function submit(event) {
    event.preventDefault()
    if (!files.length) return setError('Add a ZIP or some files first.')
    if (groups.some(group => group.files.length > maxContentFiles)) return setError('A set can have up to ' + maxContentFiles + ' files.')
    const taken = each ? groups.map(taskOf).filter(id => id && id !== 'later') : []
    if (new Set(taken).size !== taken.length) return setError('Two posts have the same task. Give each post its own.')
    start(groups.map((group, index) => {
      const own = group.files.map(key => byKey[key].file), later = isLater(group, index), mine = each && !later ? taskOf(group, index) : '', link = later ? '' : each ? mine && 'task:' + mine : target
      const name = group.title.trim(), parent = single || (each && separate.find(entry => entry._id === mine))
      // "Set 1" or "02" says nothing on its own in the content box.
      const title = (parent && /^(set )?\W*\d+$/i.test(name) ? parent.title.slice(0, 120) + ' - ' + name : name).slice(0, 160)
      return { files: own, uploaded: 0, later, details: { title, clientId, kind: kindOf(own[0]), isSet: own.length > 1, ...(link ? { [link.startsWith('task:') ? 'taskId' : 'projectId']: link.slice(link.indexOf(':') + 1) } : {}) } }
    }))
  }
  const counted = each ? groups.map(taskOf).filter(id => id && id !== 'later').length : 0
  const kept = groups.filter(isLater), sending = groups.filter((group, index) => !isLater(group, index)), sentFiles = sending.reduce((total, group) => total + group.files.length, 0)
  const after = single && isCombined(single) ? { ...single, sent: (single.sent || 0) + sentFiles, status: 'In progress' } : null
  return <Dialog title="Bulk upload" context={task?.title} close={() => leave(close)} busy={working} className="cc-dialog bu-dialog">
    {progress ? <UploadProgress progress={progress} error={error} retry={retry} /> : <form className="form-grid" onSubmit={submit}>
      <label>Client<select required disabled={Boolean(task?.client)} value={clientId} onChange={event => { setClientId(event.target.value); setUnder(null); setGroups(current => current.map(({ task: _task, ...group }) => group)) }}>
        <option value="">Select client</option>{clients.map(entry => <option key={entry._id} value={entry._id}>{entry.title}</option>)}</select></label>
      <label>Which work is this?<select disabled={Boolean(task) || !clientId} value={target} onChange={event => { setUnder(event.target.value) }}>
        {!!combined.length && <optgroup label="Monthly work">{combined.map(entry => <option key={entry._id} value={'task:' + entry._id}>{entry.title} ({progressLabel(entry)})</option>)}</optgroup>}
        {separate.length > 1 && <option value="each">Separate tasks, one for each post ({separate.length} open)</option>}
        {!!separate.length && <optgroup label="One task">{separate.map(entry => <option key={entry._id} value={'task:' + entry._id}>{entry.title}</option>)}</optgroup>}
        {!!projects.length && <optgroup label="Projects">{projects.map(entry => <option key={entry._id} value={'project:' + entry._id}>{entry.title}</option>)}</optgroup>}
        <option value="later">Save for a later task</option><option value="">Something else</option></select></label>
      <div className="wide cc-form-files">{settings?.enabled ? <DropBox choose={list => { if (!opening) void add(list) }} label={opening || (files.length ? 'Drop more files or another ZIP' : 'Drop a ZIP or all creatives here')} />
        : settings && <p className="error">Google Drive uploads are not connected. Ask your admin to check the Drive connection.</p>}</div>
      {!files.length && <p className="wide wb-note">In a ZIP, every folder becomes one set and loose files become single posts. You can change this before you send.</p>}
      {files.length > 1 && <div className="wide bu-tools"><div role="group" aria-label="Arrange all files"><span className="sp-label">Arrange all</span>
        <button type="button" className="button secondary" onClick={() => arrange(singles(files))}>Single posts</button>
        <button type="button" className="button secondary" onClick={() => arrange(inSets(files, size))}><Layers size={15} />Sets of {size}</button>
        <input type="number" min={2} max={20} value={size} aria-label="Files in each set" onChange={event => setSize(Math.min(20, Math.max(2, Number(event.target.value) || 2)))} />
        {folders && <button type="button" className="button secondary" onClick={() => arrange(byFolder(files))}><FolderUp size={15} />By folder</button>}</div>
        <div className="bu-choose" role="status">{chosen.length ? <><span>{chosen.length} selected</span>
          <button type="button" className="button primary" disabled={chosen.length < 2} onClick={() => { setGroups(current => makeSet(current, chosen)); setChosen([]) }}><Layers size={15} />Make a set</button>
          <button type="button" className="text-button" onClick={() => setChosen([])}>Clear</button></> : <span>To make your own set, tap the creatives in the order they should be posted.</span>}</div></div>}
      {!!groups.length && <ul className="wide bu-groups">{groups.map((group, index) => { const set = group.files.length > 1; return <li key={group.files.join()} className={(set ? 'bu-set' : '') + (isLater(group, index) ? ' bu-later' : '')} style={set ? { '--count': Math.min(group.files.length, 4) } : undefined}>
        <div className="bu-files">{group.files.map(key => { const order = chosen.indexOf(key); return <div key={key} className={'bu-file' + (order >= 0 ? ' bu-on' : '')}>
          <button type="button" className="bu-pick" aria-pressed={order >= 0} aria-label={'Select ' + byKey[key].name} title={byKey[key].path} onClick={() => choose(key)}><Preview file={byKey[key].file} />{order >= 0 && <b>{order + 1}</b>}</button>
          <button type="button" className="icon-button bu-remove" aria-label={'Remove ' + byKey[key].name} onClick={() => remove(key)}><Trash2 size={14} /></button></div> })}</div>
        <div className="bu-name"><input aria-label={set ? 'Title of this set' : 'Title of this post'} required maxLength={160} value={group.title} onChange={event => change(index, { title: event.target.value })} />
          {set && <button type="button" className="icon-button" aria-label={'Split ' + group.title} title="Split into single posts" onClick={() => setGroups(current => splitSet(current, index, Object.fromEntries(files.map(file => [file.key, file.name]))))}><Split size={15} /></button>}</div>
        {isLater(group, index) && !each && <span className="bu-tag">{target === 'later' ? 'Saved for later' : 'Extra, saved for later'}</span>}
        {each && <select aria-label={'Task for ' + group.title} value={taskOf(group, index)} onChange={event => { setError(''); change(index, { task: event.target.value }) }}><option value="later">Save for a later task</option><option value="">No task, send for approval</option>{separate.map(entry => <option key={entry._id} value={entry._id}>{entry.title}</option>)}</select>}
      </li> })}</ul>}
      {!!files.length && after && <p className="wide wb-note">After this upload: {progressLabel(after)}.</p>}
      {!!files.length && each && <p className="wide wb-note">{counted} of {separate.length} open tasks will be marked as sent. The others stay open.</p>}
      {!!kept.length && <p className="wide wb-note">{kept.length === 1 ? '1 post is' : kept.length + ' posts are'} saved, not sent for approval. You can use {kept.length === 1 ? 'it' : 'them'} in this client’s next task, such as next month’s.</p>}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={!settings?.enabled || Boolean(opening)}>{!files.length ? 'Send for approval' : !sending.length ? 'Save for later' : 'Send ' + sending.length + (sending.length === 1 ? ' post' : ' posts') + ' for approval' + (kept.length ? ', save ' + kept.length : '')}</button></div>
    </form>}
  </Dialog>
}
