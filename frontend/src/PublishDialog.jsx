import React, { useRef, useState } from 'react'
import { AlertTriangle, CalendarClock, Film, Hand, ImageUp, Layers, Send, Trash2 } from 'lucide-react'
import { contentPlatforms, itemClients } from '../../shared/content-calendar.js'
import { autoPlatforms, fitsPlatform, isVideo, postProblem, postTime, textLength, textLimits, titleLimit } from '../../shared/social.js'
import { calendarPath } from './content-upload.js'
import { PostPreview } from './PostPreview.jsx'
import { MediaCollage, MediaThumb } from './ContentMedia.jsx'
import { api, Dialog, today } from './ui.jsx'
import './social.css'

const coverUrl = id => '/api/social/covers/' + id
// Covers are always sent as JPEG, because that is the only kind every platform accepts.
async function saveCover(source, width, height) {
  const scale = Math.min(1, 1920 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const { id } = await api('/social/covers', 'POST', { image: canvas.toDataURL('image/jpeg', 0.88).split(',')[1] })
  return id
}

function CoverPicker({ item, index, cover, setCover }) {
  const video = useRef(null), picker = useRef(null)
  const [choosing, setChoosing] = useState(false)
  const [length, setLength] = useState(0)
  const [position, setPosition] = useState(0)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function run(action) {
    setWorking(true)
    setError('')
    try { setCover(await action()); setChoosing(false) } catch (problem) { setError(problem.message || 'This picture could not be used.') } finally { setWorking(false) }
  }
  const frame = () => run(() => saveCover(video.current, video.current.videoWidth, video.current.videoHeight))
  const upload = file => run(async () => {
    const picture = await createImageBitmap(file).catch(() => { throw new Error('Choose a JPG, PNG or WebP picture.') })
    try { return await saveCover(picture, picture.width, picture.height) } finally { picture.close() }
  })
  return <div className="sp-cover"><span className="sp-label">Cover</span>
    <div className="sp-cover-row">{cover && <img src={coverUrl(cover)} alt="Chosen cover" />}
      <div className="sp-cover-actions">{!cover && <p>The platform chooses one unless you add it.</p>}
        <button type="button" className="button secondary" disabled={working} onClick={() => { setError(''); setChoosing(value => !value) }}><Film size={15} />{choosing ? 'Close video' : 'Pick from video'}</button>
        <button type="button" className="button secondary" disabled={working} onClick={() => picker.current.click()}><ImageUp size={15} />Upload picture</button>
        {cover && <button type="button" className="icon-button" aria-label="Remove cover" onClick={() => setCover('')}><Trash2 size={16} /></button>}</div>
      <input hidden ref={picker} type="file" accept="image/*" onChange={event => { if (event.target.files[0]) void upload(event.target.files[0]); event.target.value = '' }} /></div>
    {choosing && <div className="sp-frame"><video ref={video} src={'/api' + calendarPath + '/' + item.id + '/files/' + index + '/view'} muted playsInline preload="auto"
      onLoadedMetadata={event => { setLength(event.currentTarget.duration || 0); event.currentTarget.currentTime = 0.1 }} onError={() => { setChoosing(false); setError('This browser cannot show this video. Upload a picture instead.') }} />
      <label>Move to the moment you want<input type="range" min="0" max={length || 1} step="0.05" value={position} onChange={event => { setPosition(Number(event.target.value)); video.current.currentTime = Number(event.target.value) }} /></label>
      <button type="button" className="button primary" disabled={working || !length} onClick={frame}>{working ? 'Saving…' : 'Use this moment'}</button></div>}
    {error && <p className="error" role="alert">{error}</p>}</div>
}

const nextHour = () => { const now = new Date(Date.now() + 5.5 * 3600_000 + 3600_000); return String(now.getUTCHours()).padStart(2, '0') + ':00' }
const laterBy = (time, hours) => String(Math.min(23, Number(time.slice(0, 2)) + hours)).padStart(2, '0') + time.slice(2)

// Everything needed to post: where, when, and the words for each post.
export function PublishDialog({ item, date, connections = {}, clientName, canManage, close, save }) {
  const files = item.attachments
  const saved = item.posts || []
  const chosenBefore = item.destinations.map(value => value.platform)
  const isPosted = platform => item.destinations.some(value => value.platform === platform && value.status === 'posted')
  const [day, setDay] = useState(date || item.date || today())
  const [platforms, setPlatforms] = useState(chosenBefore)
  const [byHand, setByHand] = useState(() => chosenBefore.filter(platform => autoPlatforms.includes(platform) && item.date && !saved.some(post => post.platform === platform)))
  const [separate, setSeparate] = useState(() => files.length > 1 && saved.some(post => post.files.length < files.length))
  const [story, setStory] = useState(saved.some(post => post.type === 'story'))
  const [privacy, setPrivacy] = useState(saved.find(post => post.privacy)?.privacy || 'public')
  const [kids, setKids] = useState(saved.some(post => post.madeForKids))
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const make = (indexes, order, whole) => {
    const own = saved.filter(post => post.files.join() === indexes.join())
    const shared = own.find(post => !post.ownText)
    const base = own[0]?.time || laterBy(date === today() || (!date && !item.date) ? nextHour() : '11:00', whole ? 0 : order)
    return { files: indexes, title: own[0]?.title || (whole || files.length === 1 ? item.title : item.title + ' ' + (order + 1)).slice(0, titleLimit), text: shared?.text ?? (order === 0 || whole ? item.description : '') ?? '', time: base,
      thumbnail: own.find(post => post.thumbnail)?.thumbnail || '', texts: Object.fromEntries(own.filter(post => post.ownText).map(post => [post.platform, post.text])) }
  }
  const [together, setTogether] = useState(() => [make(files.map((_file, index) => index), 0, true)])
  const [apart, setApart] = useState(() => files.map((_file, index) => make([index], index, false)))
  const several = files.length > 1
  const posts = separate ? apart : together
  const change = (order, values) => { setError(''); (separate ? setApart : setTogether)(current => current.map((post, position) => position === order ? { ...post, ...values } : post)) }
  // Changing the order swaps the two times, so the posts keep the same time slots.
  const swap = (first, second) => { setError(''); setApart(current => current.map((post, index) => index === first ? { ...post, time: current[second].time } : index === second ? { ...post, time: current[first].time } : post)) }
  const connected = platform => connections[platform]?.connected
  const auto = platforms.filter(platform => connected(platform) && !byHand.includes(platform) && !isPosted(platform))
  const manual = platforms.filter(platform => !auto.includes(platform) && !isPosted(platform))
  const toggle = platform => { setError(''); setPlatforms(current => current.includes(platform) ? current.filter(value => value !== platform) : [...current, platform]) }
  const filesOf = post => post.files.map(index => files[index])
  const problems = posts.flatMap((post, order) => auto.filter(platform => fitsPlatform(platform, filesOf(post)) || !separate).map(platform => ({ order, platform,
    text: postProblem(platform, { files: filesOf(post), title: post.title, text: post.texts[platform] ?? post.text, type: platform === 'Instagram' && story ? 'story' : 'post' }) })).filter(entry => entry.text))
  const hasVideo = files.some(isVideo)

  async function submit(now) {
    if (!platforms.length) return setError('Choose where to post.')
    if (problems.length) return setError((separate ? 'Post ' + (problems[0].order + 1) + ': ' : '') + problems[0].text)
    const past = !now && auto.length > 0 && posts.find(post => postTime(day, post.time) <= new Date())
    if (past) return setError('The time ' + past.time + ' has already passed. Choose a later time, or select Post now.')
    setWorking(now ? 'now' : 'later')
    setError('')
    try {
      await save({ date: now ? today() : day, now, platforms, auto, options: { instagram: story ? 'story' : 'post', privacy, madeForKids: kids },
        posts: posts.map(({ texts, ...post }) => ({ ...post, texts: Object.fromEntries(Object.entries(texts).filter(([platform]) => auto.includes(platform))) })) })
    } catch (problem) { setError(problem.message); setWorking('') }
  }
  const option = platform => {
    const profile = connections[platform], known = autoPlatforms.includes(platform)
    return <label key={platform} className={'sp-platform' + (platforms.includes(platform) ? ' chosen' : '')}><input type="checkbox" checked={platforms.includes(platform)} disabled={isPosted(platform)} onChange={() => toggle(platform)} />
      <span><strong>{platform}</strong><small>{isPosted(platform) ? 'Already posted' : connected(platform) ? (profile.handle ? '@' + profile.handle : profile.name) : profile?.problem ? 'Needs reconnecting' : known ? 'Not connected' : 'Post by hand'}</small></span></label>
  }
  return <Dialog title={item.date ? 'Edit schedule' : 'Schedule content'} context={clientName} close={close} busy={Boolean(working)} className="cc-dialog sp-dialog sp-wide">
    <form className="sp-form" onSubmit={event => { event.preventDefault(); void submit(false) }}>
      <div className="form-grid">
      <div className="wide cc-schedule-head"><MediaCollage item={item} /><span><strong>{item.title}</strong>{item.isSet && <small><Layers size={14} aria-hidden="true" />Set of {files.length}</small>}</span></div>
      <fieldset className="wide sp-platforms"><legend>Where should this go?</legend><div>{[...new Set([...contentPlatforms, ...chosenBefore])].map(option)}</div>
        {!!manual.length && <p className="sp-note"><Hand size={15} aria-hidden="true" /><span>{manual.join(', ')}: {manual.length === 1 ? 'this' : 'these'} will be on the calendar as a reminder. Post by hand, then mark it as posted.{manual.some(platform => autoPlatforms.includes(platform) && !connected(platform)) && (canManage ? ' To post automatically, connect the account in Social accounts.' : ' A manager can connect the account to post automatically.')}</span></p>}
        {platforms.some(platform => connected(platform) && !isPosted(platform)) && <div className="sp-autos" role="group" aria-label="Post automatically to"><span className="sp-label">Post automatically to</span>{platforms.filter(platform => connected(platform) && !isPosted(platform)).map(platform => <label key={platform} className="ci-check"><input type="checkbox" checked={!byHand.includes(platform)}
          onChange={event => setByHand(current => event.target.checked ? current.filter(value => value !== platform) : [...current, platform])} />{platform}</label>)}</div>}</fieldset>
      {several && <fieldset className="wide cc-mode"><legend>How should this set be posted?</legend>
        <label><input type="radio" name="arrange" checked={!separate} onChange={() => { setSeparate(false); setError('') }} /><span><strong>One post</strong>All {files.length} files together, as a carousel.</span></label>
        <label><input type="radio" name="arrange" checked={separate} onChange={() => { setSeparate(true); setStory(story); setError('') }} /><span><strong>{files.length} separate posts</strong>Each with its own title, description and time.</span></label></fieldset>}
      <label className="wide sp-date">Date<input type="date" required min={item.locked ? undefined : today()} disabled={item.locked} value={day} onChange={event => { setDay(event.target.value); setError('') }} /></label>
      {posts.map((post, order) => { const own = filesOf(post), video = own.length === 1 && isVideo(own[0]); return <fieldset key={post.files.join()} className="wide sp-post"><legend className={separate ? '' : 'sr-only'}>Post {order + 1}</legend>
        <div className="sp-post-grid">{separate && <span className="sp-thumb"><MediaThumb item={item} file={own[0]} backdrop /></span>}
          <div className="sp-fields"><div className="sp-row"><label>Title<input maxLength={titleLimit} value={post.title} onChange={event => change(order, { title: event.target.value })} /></label>
            <label className="sp-time">Time<input type="time" required value={post.time} onChange={event => change(order, { time: event.target.value })} /></label></div>
            <label>Description<textarea rows={separate ? 3 : 5} maxLength={5000} value={post.text} onChange={event => change(order, { text: event.target.value })} placeholder="Caption and hashtags" /></label>
            {!!auto.length && <p className="sp-counts">{auto.filter(platform => post.texts[platform] === undefined).map(platform => { const used = textLength(platform, post.text); return <span key={platform} className={used > textLimits[platform] ? 'over' : ''}>{platform} {used}/{textLimits[platform]}</span> })}</p>}
            {video && auto.some(platform => platform !== 'X') && <CoverPicker item={item} index={post.files[0]} cover={post.thumbnail} setCover={thumbnail => change(order, { thumbnail })} />}
            {auto.length > 1 && <details className="sp-own" open={Object.keys(post.texts).length > 0 || undefined}><summary>Different description for a platform</summary>
              {auto.map(platform => <div key={platform}><label className="ci-check"><input type="checkbox" checked={post.texts[platform] !== undefined} onChange={event => { const { [platform]: _old, ...rest } = post.texts; change(order, { texts: event.target.checked ? { ...rest, [platform]: post.text } : rest }) }} />Write a separate one for {platform}</label>
                {post.texts[platform] !== undefined && <><textarea rows={3} aria-label={'Description for ' + platform} value={post.texts[platform]} onChange={event => change(order, { texts: { ...post.texts, [platform]: event.target.value } })} />
                  <p className="sp-counts"><span className={textLength(platform, post.texts[platform]) > textLimits[platform] ? 'over' : ''}>{textLength(platform, post.texts[platform])}/{textLimits[platform]}</span></p></>}</div>)}</details>}
          </div></div></fieldset> })}
      {auto.includes('Instagram') && <label>Instagram<select value={story ? 'story' : 'post'} onChange={event => { setStory(event.target.value === 'story'); setError('') }}><option value="post">{hasVideo ? 'Post or reel' : 'Post'}</option><option value="story">Story, for 24 hours</option></select></label>}
      {auto.includes('YouTube') && <label>YouTube<select value={privacy} onChange={event => setPrivacy(event.target.value)}><option value="public">Public</option><option value="unlisted">Unlisted, only with the link</option><option value="private">Private</option></select></label>}
      {auto.includes('YouTube') && <label className="wide ci-check"><input type="checkbox" checked={kids} onChange={event => setKids(event.target.checked)} />This video is made for children</label>}
      </div>
      <PostPreview item={item} client={itemClients(item)[0]} clientName={clientName} connections={connections} platforms={platforms} posts={posts} day={day} story={story} privacy={privacy} swap={swap} />
      <div className="sp-foot">
      {!!problems.length && <ul className="wide sp-problems">{problems.slice(0, 4).map(entry => <li key={entry.order + entry.platform}><AlertTriangle size={15} aria-hidden="true" /><span>{separate && 'Post ' + (entry.order + 1) + ': '}{entry.text}</span></li>)}</ul>}
      {!item.canMark && auto.length > 0 && <p className="wide cc-note">This is still waiting for approval. It is posted at the time you choose only if it is approved by then.</p>}
      {error && <p className="error wide" role="alert">{error}</p>}
      <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={Boolean(working)} onClick={close}>Cancel</button>
        {auto.length > 0 && !item.locked && item.canMark && <button type="button" className="button secondary" disabled={Boolean(working)} onClick={() => submit(true)}><Send size={15} />{working === 'now' ? 'Posting…' : 'Post now'}</button>}
        <button className="button primary" disabled={Boolean(working)}><CalendarClock size={16} />{working === 'later' ? 'Saving…' : auto.length ? 'Schedule' : 'Add to calendar'}</button></div>
      </div>
    </form>
  </Dialog>
}
