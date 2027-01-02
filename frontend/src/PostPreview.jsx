import React, { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Bookmark, ChevronLeft, ChevronRight, Clapperboard, Clock3, Copy, Globe, Grid3x3, Heart, MessageCircle, MoreHorizontal, Play, Repeat2, Send, Share2, ThumbsUp } from 'lucide-react'
import { previewType } from '../../shared/content-calendar.js'
import { autoPlatforms, fitsPlatform, isVideo, postTime } from '../../shared/social.js'
import { calendarPath } from './content-upload.js'
import { api } from './ui.jsx'
import './post-preview.css'

const count = value => value === undefined ? '–' : new Intl.NumberFormat('en-IN', { notation: value > 9999 ? 'compact' : 'standard' }).format(value)
const dayOf = at => at.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long' })
const clockOf = at => at.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })
const coverUrl = id => '/api/social/covers/' + id
const fileUrl = (item, index) => '/api' + calendarPath + '/' + item + '/files/' + index
// The CRM adds a blurred border to feed pictures outside these shapes, so the preview does the same.
const feedShape = ratio => Math.min(1.91, Math.max(0.8, ratio || 1))

function Avatar({ client, platform, name }) {
  const [failed, setFailed] = useState(false)
  return <span className="pv-avatar" aria-hidden="true">{failed ? (name || '?').slice(0, 1).toUpperCase() : <img src={'/api/social/avatars/' + client + '/' + platform} alt="" onError={() => setFailed(true)} />}</span>
}
// One picture or video. `fit` is contain when the platform shows all of it, and cover when the platform cuts it.
function Shot({ item, index, name, cover, poster, fit = 'cover', blur = false, playable = false, measured }) {
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const video = previewType(name) === 'video', base = fileUrl(item, index)
  const report = (width, height, seconds) => width && height && measured?.({ ratio: width / height, seconds })
  const sources = video ? [] : [base + '/thumbnail?size=large', base + '/view']
  const picture = video ? poster || (cover && coverUrl(cover)) : sources[step]
  return <span className={'pv-shot pv-' + fit}>
    {blur && picture && <img className="pv-blur" src={picture} alt="" />}
    {video && step === 0 ? <video src={base + '/view' + (playing ? '' : '#t=0.1')} muted={!playing} autoPlay={playing} controls={playing} playsInline preload="metadata" tabIndex={playing ? 0 : -1}
      onLoadedMetadata={event => report(event.currentTarget.videoWidth, event.currentTarget.videoHeight, event.currentTarget.duration)} onError={() => setStep(1)} />
      : video && !picture ? <img src={base + '/thumbnail?size=large'} alt="" onError={event => { event.currentTarget.hidden = true }} /> : null}
    {picture && !playing && <img src={picture} alt="" onLoad={event => !video && report(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} onError={() => !video && setStep(value => value + 1)} />}
    {!video && !picture && <span className="pv-missing">No preview for this file type</span>}
    {video && playable && !playing && step === 0 && <button type="button" className="pv-play" aria-label="Play video" onClick={() => setPlaying(true)}><Play size={22} fill="currentColor" /></button>}
  </span>
}
// Long text is folded where the platform folds it. Hashtags, mentions and links are coloured.
function Words({ text, limit, lines, more = 'more', lead }) {
  const [open, setOpen] = useState(false)
  if (!text && !lead) return null
  const rows = text.split('\n')
  let short = rows.slice(0, lines).join('\n')
  if (short.length > limit) short = short.slice(0, limit).replace(/\s+\S*$/, '')
  const folded = !open && short.length < text.trimEnd().length
  return <p className="pv-words">{lead && <strong>{lead} </strong>}{(folded ? short : text).split(/(https?:\/\/\S+|[#@][\p{L}\p{N}_.]+)/gu).map((part, index) => index % 2 ? <span className="pv-tag" key={index}>{part}</span> : part)}
    {folded && <>… <button type="button" onClick={() => setOpen(true)}>{more}</button></>}</p>
}
function Collage({ item, files, most }) {
  const shown = files.slice(0, most), extra = files.length - shown.length
  return <div className={'pv-collage pv-collage-' + shown.length}>{shown.map((file, index) => <span key={file.index}><Shot item={item.id} index={file.index} name={file.name} />{extra > 0 && index === shown.length - 1 && <em>+{extra}</em>}</span>)}</div>
}

function InstagramPost({ item, post, files, client, handle, text, story }) {
  const [slide, setSlide] = useState(0)
  const [shape, setShape] = useState(0)
  const file = files[Math.min(slide, files.length - 1)], single = files.length === 1, video = isVideo(file)
  const behind = !story && single && post.video
  if (story || (single && video) || behind) return <div className="pv-tall">{behind ? <Shot key={behind.fileId} item={behind.item} index={behind.index} name={behind.name} poster={fileUrl(item.id, file.index) + '/view'} fit="contain" blur playable />
    : <Shot key={file.index} item={item.id} index={file.index} name={file.name} cover={story ? '' : post.thumbnail} fit="contain" playable />}
    {story ? <div className="pv-story-head"><i /><span><Avatar client={client} platform="Instagram" name={handle} /><strong>{handle}</strong></span></div>
      : <><div className="pv-reel-side" aria-hidden="true"><Heart /><MessageCircle /><Send /><MoreHorizontal /></div><div className="pv-reel-foot"><span><Avatar client={client} platform="Instagram" name={handle} /><strong>{handle}</strong></span><Words text={text} limit={45} lines={1} /></div></>}</div>
  return <div className="pv-card pv-instagram"><div className="pv-head"><Avatar client={client} platform="Instagram" name={handle} /><strong>{handle}</strong><MoreHorizontal size={18} aria-hidden="true" /></div>
    <div className="pv-frame" style={{ aspectRatio: feedShape(shape) }}><Shot key={file.index} item={item.id} index={file.index} name={file.name} fit={video ? 'cover' : 'contain'} blur={!video} playable measured={({ ratio }) => { if (slide === 0) setShape(ratio) }} />
      {!single && <><span className="pv-count">{slide + 1}/{files.length}</span>
        {slide > 0 && <button type="button" className="pv-turn pv-back" aria-label="Previous slide" onClick={() => setSlide(slide - 1)}><ChevronLeft size={17} /></button>}
        {slide < files.length - 1 && <button type="button" className="pv-turn pv-next" aria-label="Next slide" onClick={() => setSlide(slide + 1)}><ChevronRight size={17} /></button>}</>}</div>
    {!single && <div className="pv-dots" aria-hidden="true">{files.map((entry, index) => <i key={entry.index} className={index === slide ? 'on' : ''} />)}</div>}
    <div className="pv-icons" aria-hidden="true"><Heart size={22} /><MessageCircle size={22} /><Repeat2 size={22} /><Send size={21} /><Bookmark size={22} /></div>
    <div className="pv-body"><Words lead={handle} text={text} limit={110} lines={2} /></div></div>
}
function FacebookPost({ item, post, files, client, name, text, at }) {
  const [shape, setShape] = useState(0)
  return <div className="pv-card"><div className="pv-head"><Avatar client={client} platform="Facebook" name={name} /><span><strong>{name}</strong><small>{dayOf(at)} at {clockOf(at)} · <Globe size={11} aria-label="Public" /></small></span><MoreHorizontal size={18} aria-hidden="true" /></div>
    <div className="pv-body"><Words text={text} limit={480} lines={5} more="See more" /></div>
    {files.length === 1 ? <div className="pv-frame" style={{ aspectRatio: Math.max(0.8, shape || 1) }}><Shot item={item.id} index={files[0].index} name={files[0].name} cover={post.thumbnail} fit={isVideo(files[0]) ? 'contain' : 'cover'} playable measured={({ ratio }) => setShape(ratio)} /></div> : <Collage item={item} files={files} most={5} />}
    <div className="pv-row" aria-hidden="true"><span><ThumbsUp size={17} />Like</span><span><MessageCircle size={17} />Comment</span><span><Share2 size={17} />Share</span></div></div>
}
function YouTubePost({ item, post, files, client, name, text, at, privacy }) {
  const [video, setVideo] = useState({})
  // YouTube turns square and vertical videos of up to three minutes into Shorts by itself.
  const short = video.ratio <= 1.01 && video.seconds <= 180
  const shot = <Shot item={item.id} index={files[0].index} name={files[0].name} cover={post.thumbnail} fit="contain" playable measured={setVideo} />
  return <><div className={short ? 'pv-tall' : 'pv-card'}>{short ? shot : <div className="pv-frame pv-dark" style={{ aspectRatio: 16 / 9 }}>{shot}</div>}
    {short ? <div className="pv-reel-foot"><span><Avatar client={client} platform="YouTube" name={name} /><strong>{name}</strong></span><p className="pv-words">{post.title}</p></div>
      : <div className="pv-body"><p className="pv-title">{post.title || 'Add a title'}</p><div className="pv-channel"><Avatar client={client} platform="YouTube" name={name} /><strong>{name}</strong><b aria-hidden="true">Subscribe</b></div>
        <div className="pv-about"><strong>{dayOf(at)}</strong><Words text={text} limit={150} lines={3} more="...more" /></div></div>}</div>
    <p className="pv-note">{short ? 'YouTube shows this as a Short, because it is not wide and is under 3 minutes.' : 'Shown as a normal video.'}{privacy !== 'public' && ' It will be ' + privacy + '.'}</p></>
}
function LinkedInPost({ item, post, files, client, name, text }) {
  const [shape, setShape] = useState(0)
  return <div className="pv-card"><div className="pv-head"><Avatar client={client} platform="LinkedIn" name={name} /><span><strong>{name}</strong><small>Now · <Globe size={11} aria-label="Public" /></small></span><MoreHorizontal size={18} aria-hidden="true" /></div>
    <div className="pv-body"><Words text={text} limit={210} lines={3} more="more" /></div>
    {files.length === 1 ? <div className="pv-frame" style={{ aspectRatio: Math.max(0.8, shape || 1) }}><Shot item={item.id} index={files[0].index} name={files[0].name} cover={post.thumbnail} fit={isVideo(files[0]) ? 'contain' : 'cover'} playable measured={({ ratio }) => setShape(ratio)} /></div> : <Collage item={item} files={files} most={5} />}
    {isVideo(files[0]) && post.title && <p className="pv-media-title">{post.title}</p>}
    <div className="pv-row" aria-hidden="true"><span><ThumbsUp size={16} />Like</span><span><MessageCircle size={16} />Comment</span><span><Repeat2 size={16} />Repost</span><span><Send size={16} />Send</span></div></div>
}
function XPost({ item, files, client, name, handle, text, at }) {
  const [shape, setShape] = useState(0)
  return <div className="pv-card pv-x"><Avatar client={client} platform="X" name={name} /><div><p className="pv-x-name"><strong>{name}</strong> <small>{handle && '@' + handle + ' · '}{dayOf(at)}</small></p><Words text={text} limit={280} lines={40} />
    <div className="pv-x-media">{files.length === 1 ? <div className="pv-frame" style={{ aspectRatio: Math.min(2, Math.max(0.75, shape || 1)) }}><Shot item={item.id} index={files[0].index} name={files[0].name} fit={isVideo(files[0]) ? 'contain' : 'cover'} playable measured={({ ratio }) => setShape(ratio)} /></div> : <Collage item={item} files={files} most={4} />}</div>
    <div className="pv-icons" aria-hidden="true"><MessageCircle size={17} /><Repeat2 size={17} /><Heart size={17} /><Bookmark size={17} /></div></div></div>
}

// The profile grid cuts every post to 3:4 from the middle. Feed pictures already have the border the CRM adds.
function Tile({ item, index, name, cover, several, video }) {
  const [shape, setShape] = useState(0)
  const reel = isVideo({ name }) && !several
  return <><span className="pv-tile-shot" style={reel ? undefined : { aspectRatio: feedShape(shape), width: 'auto' }}><Shot item={item} index={index} name={name} cover={cover} fit={reel || isVideo({ name }) ? 'cover' : 'contain'} blur={!isVideo({ name })} measured={({ ratio }) => setShape(ratio)} /></span>
    {(several || reel || video) && <span className="pv-kind" aria-hidden="true">{several ? <Copy size={13} /> : <Clapperboard size={13} />}</span>}</>
}
function LiveTile({ client, entry }) {
  const [failed, setFailed] = useState(false)
  return <>{failed ? <span className="pv-missing">Video</span> : <img src={'/api/social/grid/' + client + '/' + entry.id} alt="" onError={() => setFailed(true)} />}
    {entry.type !== 'IMAGE' && <span className="pv-kind" aria-hidden="true">{entry.type === 'CAROUSEL_ALBUM' ? <Copy size={13} /> : <Clapperboard size={13} />}</span>}</>
}
function InstagramGrid({ item, posts, client, handle, day, look, selected, select, swap }) {
  // The first to go out ends up behind the ones that follow it, so the newest is always at the top left.
  const order = posts.map((post, index) => ({ post, index, at: postTime(day, post.time) })).filter(entry => !Number.isNaN(entry.at.getTime())).sort((a, b) => a.at - b.at || a.index - b.index)
  const same = order.some((entry, index) => index && Number(entry.at) === Number(order[index - 1].at))
  const planned = (look?.planned || []).filter(entry => entry.item !== item.id)
  const all = [...order.map((entry, position) => ({ ...entry, own: position + 1 })), ...planned.map(entry => ({ entry, at: new Date(entry.at) })), ...(look?.media || []).map(entry => ({ live: entry, at: new Date(entry.at) }))]
    .sort((a, b) => b.at - a.at || (b.own || 0) - (a.own || 0))
  // Always shows every new post, with a row of what is below them.
  const tiles = all.slice(0, Math.max(12, Math.ceil((all.findLastIndex(tile => tile.own) + 1) / 3) * 3 + 3))
  return <><div className="pv-card pv-profile"><div className="pv-profile-head"><Avatar client={client} platform="Instagram" name={handle} /><div><strong>{look?.profile?.handle || handle}</strong><ul><li><b>{count(look?.profile?.posts)}</b> posts</li><li><b>{count(look?.profile?.followers)}</b> followers</li><li><b>{count(look?.profile?.following)}</b> following</li></ul></div></div>
    <div className="pv-grid-tab" aria-hidden="true"><Grid3x3 size={18} /></div>
    <div className="pv-grid">{tiles.map(tile => tile.own ? <button type="button" key={'own' + tile.index} className={'pv-tile pv-own' + (tile.index === selected ? ' on' : '')} aria-label={'Post number ' + tile.own + ' to go out, ' + clockOf(tile.at)} onClick={() => select(tile.index)}>
      <Tile item={item.id} index={tile.post.files[0]} name={item.attachments[tile.post.files[0]].name} cover={tile.post.thumbnail} several={tile.post.files.length > 1} video={Boolean(tile.post.video)} /><b>{tile.own}</b></button>
      : <span key={(tile.live || tile.entry).id} className="pv-tile">{tile.live ? <LiveTile client={client} entry={tile.live} /> : <><Tile item={tile.entry.item} index={tile.entry.index} name={tile.entry.name} cover={tile.entry.thumbnail} several={tile.entry.several} video={tile.entry.reel} /><i title={tile.entry.title}><Clock3 size={11} aria-hidden="true" />{tile.at.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}</i></>}</span>)}</div></div>
    <p className="pv-note">{!look ? 'Loading the posts that are already on Instagram…' : look.problem || (look.connected ? 'The newest post is at the top left. Pinned posts are not shown in their pinned place.' : 'Connect this client’s Instagram to see the posts that are already there.')}{planned.length > 0 && ' A clock marks posts that are already scheduled.'}</p>
    <h4>Posting order</h4><ol className="pv-order">{order.map((entry, position) => <li key={entry.index}><b>{position + 1}</b><span className="pv-order-shot"><Shot item={item.id} index={entry.post.files[0]} name={item.attachments[entry.post.files[0]].name} cover={entry.post.thumbnail} /></span>
      <span><strong>{entry.post.title || 'Post ' + (entry.index + 1)}</strong><small>{dayOf(entry.at)}, {clockOf(entry.at)}</small></span>
      {order.length > 1 && <span className="pv-move"><button type="button" className="icon-button" disabled={!position} aria-label={'Post ' + (entry.post.title || position + 1) + ' earlier'} onClick={() => swap(entry.index, order[position - 1].index)}><ArrowUp size={16} /></button>
        <button type="button" className="icon-button" disabled={position === order.length - 1} aria-label={'Post ' + (entry.post.title || position + 1) + ' later'} onClick={() => swap(entry.index, order[position + 1].index)}><ArrowDown size={16} /></button></span>}</li>)}</ol>
    {same && <p className="pv-note pv-warn">Some posts have the same time, so their order is not certain. Give each one its own time.</p>}</>
}

const titleNotes = { Instagram: 'Instagram has no title. Only the description is shown.', Facebook: '', LinkedIn: '', X: 'X has no title. Only the description is shown.' }
export function PostPreview({ item, client, clientName, connections, platforms, posts, day, story, privacy, swap }) {
  const shown = autoPlatforms.filter(platform => platforms.includes(platform))
  const [tab, setTab] = useState('')
  const [chosen, setChosen] = useState(0)
  const [look, setLook] = useState(null)
  const instagram = shown.includes('Instagram')
  useEffect(() => {
    if (!instagram) return
    let current = true
    api('/social/grid/' + client).then(result => current && setLook(result), problem => current && setLook({ connected: false, planned: [], media: [], problem: problem.message }))
    return () => { current = false }
  }, [client, instagram])
  if (!shown.length) return <aside className="pv" aria-label="Preview"><h3>Preview</h3><p className="pv-empty">Choose Instagram, Facebook, YouTube, LinkedIn or X to see how the post will look.</p></aside>
  const tabs = shown.flatMap(platform => platform === 'Instagram' && !story ? ['Instagram', 'Instagram grid'] : [platform])
  const active = tabs.includes(tab) ? tab : tabs[0], platform = active.replace(' grid', '')
  const selected = Math.min(chosen, posts.length - 1), post = posts[selected], files = post.files.map(index => ({ ...item.attachments[index], index }))
  const profile = connections[platform], name = profile?.name || clientName, handle = profile?.handle || (platform === 'Instagram' ? clientName.toLowerCase().replace(/[^a-z0-9]+/g, '.') : '')
  const typed = postTime(day, post.time), at = Number.isNaN(typed.getTime()) ? new Date() : typed
  const props = { item, post, files, client, name, handle, at, story, privacy, text: post.texts[platform] ?? post.text }
  const View = { Instagram: InstagramPost, Facebook: FacebookPost, YouTube: YouTubePost, LinkedIn: LinkedInPost, X: XPost }[platform]
  return <aside className="pv" aria-label="Preview"><h3>Preview</h3>
    <div className="pv-tabs" role="tablist" aria-label="Platform">{tabs.map(value => <button type="button" role="tab" key={value} aria-selected={value === active} onClick={() => setTab(value)}>{value}</button>)}</div>
    {active === 'Instagram grid' ? <InstagramGrid item={item} posts={posts} client={client} handle={handle} day={day} look={look} selected={selected} select={index => { setChosen(index); setTab('Instagram') }} swap={swap} /> : <>
      {posts.length > 1 && <div className="pv-pick"><button type="button" className="icon-button" aria-label="Previous post" disabled={!selected} onClick={() => setChosen(selected - 1)}><ChevronLeft size={18} /></button><span>Post {selected + 1} of {posts.length}</span><button type="button" className="icon-button" aria-label="Next post" disabled={selected === posts.length - 1} onClick={() => setChosen(selected + 1)}><ChevronRight size={18} /></button></div>}
      {files.some(file => file.link) ? <p className="pv-empty">This file is a Drive link, so it has no preview.</p>
        : !fitsPlatform(platform, files) ? <p className="pv-empty">YouTube takes only videos, so this picture is not posted there.</p> : <View key={platform + post.files.join()} {...props} />}
      {platform === 'Instagram' && post.video && <p className="pv-note">The creative is the cover. Press play to see the video people watch.</p>}
      {story && platform === 'Instagram' ? <p className="pv-note">Stories show only the picture or video. The title and description are not posted.</p> : titleNotes[platform] && <p className="pv-note">{titleNotes[platform]}</p>}</>}
  </aside>
}
