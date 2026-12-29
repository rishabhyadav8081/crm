import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, Mic, Square, Upload } from 'lucide-react'

import { awaitsApproval, isContentMaker, isShootStage } from '../../shared/content-calendar.js'
import { PostMode } from './ContentBox.jsx'
import { HandoffFiles } from './HandoffFiles.jsx'

const UploadTest = import.meta.env.DEV ? React.lazy(() => import('./UploadTest.jsx')) : null

const limit = 512 * 1024
const audioTypes = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/x-m4a']
const recordingTypes = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
const baseType = file => file.type.split(';')[0]
function encode(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ type: baseType(file), data: reader.result.split(',')[1] })
    reader.onerror = () => reject(new Error('Could not read the voice message.'))
    reader.readAsDataURL(file)
  })
}

export function HandoffForm({ project, label, actions, onSubmit, busy, contributor, user }) {
  const [sendToBox, setSendToBox] = useState(true)
  const [mode, setMode] = useState('')
  const offersBox = ['staff', 'manager'].includes(user.role) && isContentMaker(user) && !isShootStage(project.status)
  const [attachments, setAttachments] = useState([])
  const [pendingFiles, setPendingFiles] = useState(false)
  const [note, setNote] = useState('')
  const [voice, setVoice] = useState(null)
  const [preview, setPreview] = useState('')
  const [recording, setRecording] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState('')
  const recorder = useRef(null)
  const timer = useRef(null)
  const mounted = useRef(false)
  const input = useRef(null)
  const submitting = useRef(false)
  const [encoding, setEncoding] = useState(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
      const active = recorder.current
      if (active?.state === 'recording') active.stop()
      active?.stream.getTracks().forEach(track => track.stop())
    }
  }, [])
  useEffect(() => {
    if (!voice) { setPreview(''); return }
    const url = URL.createObjectURL(voice)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [voice])

  function attach(file) {
    if (!audioTypes.includes(baseType(file)) || !file.size || file.size > limit) {
      setError('Choose a supported audio file up to 512 KB, or record a shorter message.')
      return
    }
    setError('')
    setVoice(file)
  }
  async function record() {
    setConnecting(true)
    setError('')
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mounted.current) { stream.getTracks().forEach(track => track.stop()); return }
      const mimeType = recordingTypes.find(type => MediaRecorder.isTypeSupported(type))
      const active = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48_000 })
      recorder.current = active
      const chunks = []
      active.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      active.onstop = () => {
        clearTimeout(timer.current)
        stream.getTracks().forEach(track => track.stop())
        if (!mounted.current) return
        setRecording(false)
        attach(new Blob(chunks, { type: active.mimeType }))
      }
      active.start()
      setRecording(true)
      timer.current = setTimeout(() => { if (active.state === 'recording') active.stop() }, 30_000)
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      if (mounted.current) setError('Could not start the microphone. You can attach an audio file instead.')
    } finally {
      if (mounted.current) setConnecting(false)
    }
  }
  async function submit(event) {
    event.preventDefault()
    const index = Number(event.nativeEvent.submitter?.value ?? actions.length - 1)
    if (submitting.current || busy || pendingFiles || !note.trim() || recording || connecting || !actions[index]) return
    const [action] = actions[index]
    const choosesMode = offersBox && sendToBox && attachments.length > 1
    if (choosesMode && !mode) { setError('Choose whether these files are a set or single posts.'); return }
    submitting.current = true
    setEncoding(true)
    setError('')
    try {
      const audio = voice ? await encode(voice) : undefined
      await onSubmit({ ...(typeof action === 'string' ? { status: action } : action), note: note.trim(), voice: audio, attachments,
        ...(offersBox ? { contentBox: { send: sendToBox, isSet: choosesMode && mode === 'set' } } : {}) })
    } catch (problem) { if (mounted.current) setError(problem.message) }
    finally {
      submitting.current = false
      if (mounted.current) setEncoding(false)
    }
  }

  return <form className="panel handoff-form" onSubmit={submit}>
    <h2>{contributor ? 'Submit your work' : 'Submit your step'}</h2>
    <label>{contributor ? 'Work update' : /description|brief/i.test(label) ? 'Description' : 'Handoff update'}
      <textarea value={note} onChange={event => setNote(event.target.value)} required maxLength={4000}
        placeholder="Add the details the next person needs." rows={4} disabled={encoding || busy} />
    </label>
    <HandoffFiles project={project} attachments={attachments} setAttachments={setAttachments} setPending={setPendingFiles} disabled={encoding || busy} />
    {offersBox && attachments.length > 0 && <div className="handoff-box">
      <label><input type="checkbox" checked={sendToBox} disabled={encoding || busy} onChange={event => setSendToBox(event.target.checked)} />
        <span><strong>Send to the content box</strong>{awaitsApproval(project) ? 'The social media team can post these files once the review is approved.' : 'The social media team can post these files straight away.'}</span></label>
      {sendToBox && attachments.length > 1 && <PostMode count={attachments.length} mode={mode} setMode={value => { setMode(value); setError('') }} />}
    </div>}
    {UploadTest && <details>
      <summary>Try the upload test (local only)</summary>
      <React.Suspense fallback={<p>Loading upload test…</p>}><UploadTest /></React.Suspense>
    </details>}
    <div className="handoff-voice">
      <div><strong>Voice message</strong><small>Optional · Record up to 30 seconds or attach audio up to 512 KB.</small></div>
      <input ref={input} type="file" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg" hidden onChange={event => {
        const file = event.target.files[0]
        if (file) attach(file)
        event.target.value = ''
      }} />
      <div className="handoff-audio-actions">
        {globalThis.MediaRecorder && globalThis.navigator?.mediaDevices?.getUserMedia && (recording
          ? <button type="button" className="button secondary" onClick={() => recorder.current?.stop()}><Square size={15} />Stop recording</button>
          : <button type="button" className="button secondary" disabled={encoding || busy || connecting} onClick={record}><Mic size={15} />{connecting ? 'Opening microphone…' : 'Record'}</button>)}
        <button type="button" className="button secondary" disabled={encoding || busy || recording || connecting} onClick={() => input.current.click()}><Upload size={15} />Attach audio</button>
      </div>
      {preview && <div className="handoff-preview"><audio controls src={preview} aria-label="Voice message preview" />
        <button type="button" className="text-button" disabled={encoding || busy || recording || connecting} onClick={() => setVoice(null)}>Remove</button></div>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions">{actions.map(([, text], index) =>
      <button type="submit" key={text} value={index} disabled={encoding || busy || pendingFiles || recording || connecting || !note.trim()}
        className={'button ' + (index === actions.length - 1 ? 'primary' : 'secondary')}>
        {busy || encoding ? 'Sending…' : text}{index === actions.length - 1 && <ArrowRight size={16} />}
      </button>)}</div>
  </form>
}
