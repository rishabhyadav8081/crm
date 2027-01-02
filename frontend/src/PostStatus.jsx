import React from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { autoPlatforms, postStates } from '../../shared/social.js'
import { Badge, formatDate } from './ui.jsx'
import './social.css'

const clock = value => new Date(value).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })
// What happened to each automatic post, and what to do when one did not go out.
export function PostStatus({ posts, attachments, canAct, busy, act }) {
  if (!posts?.length) return null
  const several = new Set(posts.map(post => post.files.join())).size > 1
  return <section><h3>Automatic posting</h3><ul className="sp-status">{[...posts].sort((a, b) => new Date(a.at) - new Date(b.at) || autoPlatforms.indexOf(a.platform) - autoPlatforms.indexOf(b.platform)).map(post => <li key={post.id}>
    <div><strong>{post.platform}{several && ' · Post ' + (Math.min(...post.files) + 1)}</strong><small>{post.title && post.title + ' · '}{formatDate(post.at)}, {clock(post.at)}</small></div>
    <Badge status={postStates[post.state]} />
    {post.url && post.state === 'published' && <a className="text-button" href={post.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />View post</a>}
    {post.error && post.state !== 'published' && <p className="sp-error">{post.error}{post.state === 'scheduled' || post.state === 'working' ? ' Trying again soon.' : ''}</p>}
    {post.video && <p>Plays the video “{post.video.title || post.video.name}”. This creative is the cover.</p>}
    {post.note && <p>{post.note}</p>}
    {canAct && ['failed', 'check'].includes(post.state) && <div className="sp-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => act(post.id, 'retry')}><RefreshCw size={15} />{post.state === 'check' ? 'It is not there, post again' : 'Post now'}</button>
      <button type="button" className="text-button" disabled={busy} onClick={() => act(post.id, 'posted')}>{post.state === 'check' ? 'It is there' : 'I posted it by hand'}</button></div>}
  </li>)}</ul></section>
}
