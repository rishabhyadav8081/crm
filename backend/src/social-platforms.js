import { createHash, createHmac } from 'node:crypto'
import { isVideo } from '../../shared/social.js'
import { fileSize, jpeg, publicFile, publicThumbnail, publicVideo, readFile, videoType } from './social-files.js'

const graphVersion = process.env.META_API_VERSION || 'v25.0'
const graph = 'https://graph.facebook.com/' + graphVersion + '/'
const linkedinVersion = process.env.LINKEDIN_API_VERSION || '202611'

// `again`: safe to try later. `reconnect`: the sign-in no longer works. `unknown`: no clear answer came back.
export class SocialError extends Error {
  constructor(message, flags = {}) { super(message); Object.assign(this, flags) }
}
async function request(url, options = {}) {
  let response
  try { response = await fetch(url, { signal: AbortSignal.timeout(120_000), redirect: 'error', ...options }) }
  catch { throw new SocialError('The platform did not answer.', { again: true, unknown: true }) }
  const text = await response.text().catch(() => '')
  let data = {}
  try { data = text ? JSON.parse(text) : {} } catch { data = {} }
  if (response.ok) return { data, headers: response.headers, status: response.status }
  const detail = data.error?.error_user_msg || data.error?.message || data.error_description || data.message || data.detail || data.errors?.[0]?.message || data.title || (typeof data.error === 'string' ? data.error : '')
  const message = String(detail || 'The platform answered with error ' + response.status + '.').slice(0, 400)
  const code = data.error?.code
  throw new SocialError(message, {
    status: response.status, reconnect: response.status === 401 || code === 190,
    again: response.status >= 500 || response.status === 429 || data.error?.is_transient === true || [1, 2, 4, 17, 32, 341, 613].includes(code),
    unknown: response.status >= 500
  })
}
const form = values => ({ method: 'POST', body: new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => [key, String(value)])) })
const json = (values, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(values) })
const bearer = token => ({ Authorization: 'Bearer ' + token })

// ---- Signing in. Each provider returns the accounts that can be posted to.
const metaProof = (token, secret) => createHmac('sha256', secret).update(token).digest('hex')
const metaScopes = 'instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement,pages_manage_posts,business_management'
export const signIns = {
  meta: {
    address: ({ app, redirect, state }) => 'https://www.facebook.com/' + graphVersion + '/dialog/oauth?' + new URLSearchParams({ client_id: app.clientId, redirect_uri: redirect, state, response_type: 'code',
      ...(app.configId ? { config_id: app.configId } : { scope: metaScopes }) }),
    async accounts({ app, redirect, code }) {
      const first = await request(graph + 'oauth/access_token?' + new URLSearchParams({ client_id: app.clientId, client_secret: app.secret, redirect_uri: redirect, code }))
      const long = await request(graph + 'oauth/access_token?' + new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: app.clientId, client_secret: app.secret, fb_exchange_token: first.data.access_token }))
      const token = long.data.access_token || first.data.access_token
      const proof = metaProof(token, app.secret)
      const accounts = []
      let after
      for (let page = 0; page < 20; page++) {
        const { data } = await request(graph + 'me/accounts?' + new URLSearchParams({ access_token: token, appsecret_proof: proof, limit: '50', ...(after ? { after } : {}),
          fields: 'id,name,link,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}' }))
        for (const entry of data.data || []) {
          if (!entry.access_token) continue
          accounts.push({ platform: 'Facebook', externalId: entry.id, name: entry.name, handle: '', url: entry.link || 'https://www.facebook.com/' + entry.id, picture: entry.picture?.data?.url, page: entry.id, secret: { token: entry.access_token } })
          const instagram = entry.instagram_business_account
          if (instagram) accounts.push({ platform: 'Instagram', externalId: instagram.id, name: instagram.name || instagram.username, handle: instagram.username, url: 'https://www.instagram.com/' + instagram.username, picture: instagram.profile_picture_url, page: entry.id, secret: { token: entry.access_token } })
        }
        after = data.paging?.next && data.paging.cursors?.after
        if (!after) break
      }
      return accounts
    }
  },
  google: {
    address: ({ app, redirect, state }) => 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: app.clientId, redirect_uri: redirect, state, response_type: 'code', access_type: 'offline', prompt: 'consent select_account',
      scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly' }),
    async accounts({ app, redirect, code }) {
      const { data: token } = await request('https://oauth2.googleapis.com/token', form({ client_id: app.clientId, client_secret: app.secret, redirect_uri: redirect, code, grant_type: 'authorization_code' }))
      if (!token.refresh_token) throw new SocialError('Google did not give lasting access. Connect again and allow every permission.')
      const { data } = await request('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: bearer(token.access_token) })
      return (data.items || []).map(channel => ({ platform: 'YouTube', externalId: channel.id, name: channel.snippet.title, handle: (channel.snippet.customUrl || '').replace(/^@/, ''), url: 'https://www.youtube.com/channel/' + channel.id,
        picture: channel.snippet.thumbnails?.default?.url, secret: { refresh: token.refresh_token } }))
    }
  },
  linkedin: {
    address: ({ app, redirect, state }) => 'https://www.linkedin.com/oauth/v2/authorization?' + new URLSearchParams({ client_id: app.clientId, redirect_uri: redirect, state, response_type: 'code', scope: 'w_organization_social r_organization_social rw_organization_admin' }),
    async accounts({ app, redirect, code }) {
      const { data: token } = await request('https://www.linkedin.com/oauth/v2/accessToken', form({ client_id: app.clientId, client_secret: app.secret, redirect_uri: redirect, code, grant_type: 'authorization_code' }))
      const headers = linkedinHeaders(token.access_token)
      const { data } = await request('https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=100', { headers })
      const accounts = []
      for (const entry of data.elements || []) {
        const urn = entry.organization || entry.organizationTarget || ''
        const externalId = urn.split(':').pop()
        if (!/^\d+$/.test(externalId)) continue
        const { data: page } = await request('https://api.linkedin.com/rest/organizations/' + externalId, { headers })
        accounts.push({ platform: 'LinkedIn', externalId, name: page.localizedName || 'LinkedIn Page', handle: page.vanityName || '', url: 'https://www.linkedin.com/company/' + (page.vanityName || externalId),
          expiresAt: new Date(Date.now() + token.expires_in * 1000), secret: { token: token.access_token, refresh: token.refresh_token } })
      }
      return accounts
    }
  },
  x: {
    address: ({ app, redirect, state, verifier }) => 'https://x.com/i/oauth2/authorize?' + new URLSearchParams({ client_id: app.clientId, redirect_uri: redirect, state, response_type: 'code', scope: 'tweet.read tweet.write users.read media.write offline.access',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }),
    async accounts({ app, redirect, code, verifier }) {
      const { data: token } = await request('https://api.x.com/2/oauth2/token', { ...form({ client_id: app.clientId, redirect_uri: redirect, code, grant_type: 'authorization_code', code_verifier: verifier }), headers: basic(app) })
      const { data } = await request('https://api.x.com/2/users/me?user.fields=profile_image_url', { headers: bearer(token.access_token) })
      return [{ platform: 'X', externalId: data.data.id, name: data.data.name, handle: data.data.username, url: 'https://x.com/' + data.data.username, picture: data.data.profile_image_url,
        expiresAt: new Date(Date.now() + token.expires_in * 1000), secret: { token: token.access_token, refresh: token.refresh_token } }]
    }
  }
}
const basic = app => ({ Authorization: 'Basic ' + Buffer.from(app.clientId + ':' + app.secret).toString('base64') })
const linkedinHeaders = token => ({ ...bearer(token), 'LinkedIn-Version': linkedinVersion, 'X-Restli-Protocol-Version': '2.0.0' })

// Returns a working token. When the platform replaces the saved sign-in, `save` stores the new one before it is used.
export async function freshToken({ platform, account, secret, app, save }) {
  if (platform === 'Instagram' || platform === 'Facebook') return secret.token
  if (platform === 'YouTube') {
    const { data } = await request('https://oauth2.googleapis.com/token', form({ client_id: app.clientId, client_secret: app.secret, refresh_token: secret.refresh, grant_type: 'refresh_token' }))
      .catch(error => { throw error.status === 400 ? new SocialError('Google access has ended.', { reconnect: true }) : error })
    return data.access_token
  }
  if (account.expiresAt > new Date(Date.now() + 10 * 60_000)) return secret.token
  if (!secret.refresh) throw new SocialError(platform + ' access has ended.', { reconnect: true })
  const { data } = await request(platform === 'X' ? 'https://api.x.com/2/oauth2/token' : 'https://www.linkedin.com/oauth/v2/accessToken',
    { ...form({ client_id: app.clientId, ...(platform === 'LinkedIn' ? { client_secret: app.secret } : {}), refresh_token: secret.refresh, grant_type: 'refresh_token' }), ...(platform === 'X' ? { headers: basic(app) } : {}) })
    .catch(error => { throw [400, 401].includes(error.status) ? new SocialError(platform + ' access has ended.', { reconnect: true }) : error })
  await save({ token: data.access_token, refresh: data.refresh_token || secret.refresh }, new Date(Date.now() + data.expires_in * 1000))
  return data.access_token
}

// The profile and newest posts, for the grid preview. Videos are shown by their cover.
export async function instagramLook({ account, token, app }) {
  const read = (path, values) => request(graph + path + '?' + new URLSearchParams({ ...values, access_token: token, appsecret_proof: metaProof(token, app.secret) }))
  const [{ data: profile }, { data: posts }] = await Promise.all([
    read(account.externalId, { fields: 'username,name,profile_picture_url,media_count,followers_count,follows_count' }),
    read(account.externalId + '/media', { fields: 'id,media_type,media_url,thumbnail_url,timestamp,is_shared_to_feed', limit: '18' })])
  return { handle: profile.username || account.handle, name: profile.name || account.name, picture: profile.profile_picture_url, posts: profile.media_count, followers: profile.followers_count, following: profile.follows_count,
    media: (posts.data || []).filter(entry => entry.is_shared_to_feed !== false).map(entry => ({ id: entry.id, type: entry.media_type, at: entry.timestamp, image: entry.thumbnail_url || entry.media_url })) }
}

// ---- Posting. Each function can stop and continue: `progress` keeps finished steps, `wait` asks to be called again,
// and `send` marks the one step that makes the post public, so it is never repeated without a person checking.
const wait = seconds => ({ wait: seconds })
async function instagram({ post, files, account, token, app, progress, save, send, thumbnail }) {
  const proof = metaProof(token, app.secret)
  const call = (path, values) => request(graph + path, form({ ...values, access_token: token, appsecret_proof: proof }))
  const read = (path, fields) => request(graph + path + '?' + new URLSearchParams({ fields, access_token: token, appsecret_proof: proof }))
  const story = post.type === 'story'
  const source = (file, position) => post.video ? { video_url: publicVideo(post) } : isVideo(file) ? { video_url: publicFile(post, post.files[position], { video: true }) } : { image_url: publicFile(post, post.files[position], { feed: !story }) }
  // Finished containers can be published. One that is still processing is checked again shortly.
  const ready = async id => {
    const { data } = await read(id, 'status_code,status')
    if (['ERROR', 'EXPIRED'].includes(data.status_code)) { await save({ children: undefined, container: undefined }); throw new SocialError('Instagram could not use this file. ' + (data.status || '')) }
    return data.status_code === 'FINISHED'
  }
  if (!progress.container) {
    if (files.length === 1) {
      const video = isVideo(files[0])
      const { data } = await call(account.externalId + '/media', { ...source(files[0], 0), ...(story ? { media_type: 'STORIES' } : { caption: post.text, ...(video ? { media_type: 'REELS', share_to_feed: true, ...(thumbnail || post.video ? { cover_url: publicThumbnail(post) } : {}) } : {}) }) })
      await save({ container: data.id })
    } else {
      const children = progress.children || []
      for (let position = children.length; position < files.length; position++) {
        const { data } = await call(account.externalId + '/media', { ...source(files[position], position), is_carousel_item: true, ...(isVideo(files[position]) ? { media_type: 'VIDEO' } : {}) })
        children.push(data.id)
        await save({ children })
      }
      for (const id of children) if (!await ready(id)) return wait(20)
      const { data } = await call(account.externalId + '/media', { media_type: 'CAROUSEL', children: children.join(','), caption: post.text })
      await save({ container: data.id })
    }
  }
  if (!await ready(progress.container)) return wait(20)
  const { data } = await send(() => call(account.externalId + '/media_publish', { creation_id: progress.container }))
  const link = await read(data.id, 'permalink').then(result => result.data.permalink, () => account.url)
  return { id: data.id, url: link }
}
async function facebook({ post, files, account, token, app, progress, save, send, thumbnail }) {
  const keys = { access_token: token, appsecret_proof: metaProof(token, app.secret) }
  const call = (path, values) => request(graph + path, form({ ...values, ...keys }))
  if (isVideo(files[0])) {
    const body = new FormData()
    for (const [key, value] of Object.entries({ ...keys, file_url: publicFile(post, post.files[0], { video: true }), description: post.text, title: post.title })) if (value) body.set(key, value)
    if (thumbnail) body.set('thumb', new Blob([thumbnail], { type: 'image/jpeg' }), 'cover.jpg')
    const { data } = await send(() => request(graph + account.externalId + '/videos', { method: 'POST', body, signal: AbortSignal.timeout(300_000) }))
    return { id: data.id, url: 'https://www.facebook.com/' + account.externalId + '/videos/' + data.id }
  }
  if (files.length === 1) {
    const { data } = await send(() => call(account.externalId + '/photos', { url: publicFile(post, post.files[0]), message: post.text }))
    return { id: data.post_id || data.id, url: 'https://www.facebook.com/' + (data.post_id || data.id) }
  }
  const media = progress.media || []
  for (let position = media.length; position < files.length; position++) {
    const { data } = await call(account.externalId + '/photos', { url: publicFile(post, post.files[position]), published: false })
    media.push(data.id)
    await save({ media })
  }
  const attached = Object.fromEntries(media.map((id, index) => ['attached_media[' + index + ']', JSON.stringify({ media_fbid: id })]))
  const { data } = await send(() => call(account.externalId + '/feed', { message: post.text, ...attached }))
  return { id: data.id, url: 'https://www.facebook.com/' + data.id }
}
const chunk = 8 * 1024 * 1024
async function youtube({ post, files, token, progress, save, send, thumbnail, note }) {
  if (!progress.video) {
    const size = progress.size || await fileSize(files[0])
    if (!progress.upload) {
      const { headers } = await request('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', json({ snippet: { title: post.title, description: post.text, categoryId: '22' },
        status: { privacyStatus: post.privacy || 'public', selfDeclaredMadeForKids: Boolean(post.madeForKids) } }, { ...bearer(token), 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': videoType(files[0]) }))
      const upload = headers.get('location') || ''
      if (!upload.startsWith('https://www.googleapis.com/upload/youtube/')) throw new SocialError('YouTube could not start the upload.', { again: true })
      await save({ upload, size, offset: 0 })
    }
    while (!progress.video) {
      const start = progress.offset, end = Math.min(start + chunk, size) - 1, last = end === size - 1
      const bytes = await readFile(files[0], 'bytes=' + start + '-' + end)
      const put = async () => {
        let response
        try { response = await fetch(progress.upload, { method: 'PUT', redirect: 'manual', signal: AbortSignal.timeout(300_000), body: bytes, headers: { ...bearer(token), 'Content-Type': videoType(files[0]), 'Content-Range': 'bytes ' + start + '-' + end + '/' + size } }) }
        catch { throw new SocialError('YouTube did not answer.', { again: true, unknown: true }) }
        if (response.status === 308) return { offset: Number(response.headers.get('range')?.split('-')[1] ?? -1) + 1 }
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          if (response.status === 404) await save({ upload: undefined, offset: 0 })
          throw new SocialError(data.error?.message || 'YouTube did not accept the video.', { status: response.status, again: response.status >= 500 || response.status === 404, unknown: response.status >= 500, reconnect: response.status === 401 })
        }
        return { video: data.id }
      }
      await save(last ? await send(put) : await put())
    }
  }
  if (thumbnail && !progress.cover) {
    try { await request('https://www.googleapis.com/upload/youtube/v3/thumbnails/set?uploadType=media&videoId=' + progress.video, { method: 'POST', headers: { ...bearer(token), 'Content-Type': 'image/jpeg' }, body: thumbnail }) }
    catch (error) { await note('The video is on YouTube, but its cover was not accepted: ' + error.message) }
  }
  return { id: progress.video, url: 'https://www.youtube.com/watch?v=' + progress.video }
}
// LinkedIn reads these characters as formatting unless they are escaped. Hashtags keep working.
const linkedinText = text => text.replace(/[\\|{}@[\]()<>*_~]/g, '\\$&')
async function linkedin({ post, files, account, token, progress, save, send, thumbnail }) {
  const headers = linkedinHeaders(token), owner = 'urn:li:organization:' + account.externalId
  const upload = async (url, body, type) => {
    if (new URL(url).protocol !== 'https:' || !/(^|\.)linkedin\.com$/.test(new URL(url).hostname)) throw new SocialError('LinkedIn sent an unexpected upload address.')
    return request(url, { method: 'PUT', headers: { ...bearer(token), 'Content-Type': type }, body, signal: AbortSignal.timeout(300_000) })
  }
  let content
  if (isVideo(files[0])) {
    if (!progress.video) {
      const size = await fileSize(files[0])
      const { data: { value } } = await request('https://api.linkedin.com/rest/videos?action=initializeUpload', json({ initializeUploadRequest: { owner, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: Boolean(thumbnail) } }, headers))
      const parts = []
      for (const { uploadUrl, firstByte, lastByte } of value.uploadInstructions) {
        const { headers: answer } = await upload(uploadUrl, await readFile(files[0], 'bytes=' + firstByte + '-' + lastByte), 'application/octet-stream')
        parts.push((answer.get('etag') || '').replaceAll('"', ''))
      }
      if (thumbnail && value.thumbnailUploadUrl) await request(value.thumbnailUploadUrl, { method: 'PUT', headers: { ...bearer(token), 'Content-Type': 'application/octet-stream', 'media-type-family': 'STILLIMAGE' }, body: thumbnail })
      await request('https://api.linkedin.com/rest/videos?action=finalizeUpload', json({ finalizeUploadRequest: { video: value.video, uploadToken: value.uploadToken || '', uploadedPartIds: parts } }, headers))
      await save({ video: value.video })
    }
    const { data } = await request('https://api.linkedin.com/rest/videos/' + encodeURIComponent(progress.video), { headers })
    if (data.status === 'PROCESSING_FAILED') { await save({ video: undefined }); throw new SocialError('LinkedIn could not process this video.') }
    if (data.status !== 'AVAILABLE') return wait(20)
    content = { media: { id: progress.video, ...(post.title ? { title: post.title } : {}) } }
  } else {
    const images = progress.images || []
    for (let position = images.length; position < files.length; position++) {
      const { data: { value } } = await request('https://api.linkedin.com/rest/images?action=initializeUpload', json({ initializeUploadRequest: { owner } }, headers))
      await upload(value.uploadUrl, await jpeg(await readFile(files[position])), 'image/jpeg')
      images.push(value.image)
      await save({ images })
    }
    content = images.length > 1 ? { multiImage: { images: images.map(id => ({ id })) } } : { media: { id: images[0] } }
  }
  const { headers: answer } = await send(() => request('https://api.linkedin.com/rest/posts', json({ author: owner, commentary: linkedinText(post.text), visibility: 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, content, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false }, headers)))
  const id = answer.get('x-restli-id') || ''
  return { id, url: id ? 'https://www.linkedin.com/feed/update/' + id : account.url }
}
async function x({ post, files, account, token, progress, save, send }) {
  const api = 'https://api.x.com/2/'
  const media = progress.media || []
  for (let position = media.length; position < files.length; position++) {
    const file = files[position], video = isVideo(file)
    const picture = video ? null : await jpeg(await readFile(file))
    const total = video ? await fileSize(file) : picture.length
    const { data: started } = await request(api + 'media/upload/initialize', json({ media_type: video ? videoType(file) : 'image/jpeg', total_bytes: total, media_category: video ? 'tweet_video' : 'tweet_image' }, bearer(token)))
    const id = started.data.id, size = 4 * 1024 * 1024
    for (let start = 0, part = 0; start < total; start += size, part++) {
      const end = Math.min(start + size, total)
      const body = new FormData()
      body.set('segment_index', String(part))
      body.set('media', new Blob([video ? await readFile(file, 'bytes=' + start + '-' + (end - 1)) : picture.subarray(start, end)]))
      await request(api + 'media/upload/' + id + '/append', { method: 'POST', headers: bearer(token), body })
    }
    await request(api + 'media/upload/' + id + '/finalize', { method: 'POST', headers: bearer(token) })
    media.push(id)
    await save({ media })
  }
  if (isVideo(files[0])) {
    const { data } = await request(api + 'media/upload?command=STATUS&media_id=' + media[0], { headers: bearer(token) })
    const state = data.data?.processing_info?.state
    if (state === 'failed') { await save({ media: undefined }); throw new SocialError('X could not process this video.') }
    if (state && state !== 'succeeded') return wait(data.data.processing_info.check_after_secs || 15)
  }
  const { data } = await send(() => request(api + 'tweets', json({ text: post.text, media: { media_ids: media } }, bearer(token))))
  return { id: data.data.id, url: 'https://x.com/' + account.handle + '/status/' + data.data.id }
}
export const publishers = { Instagram: instagram, Facebook: facebook, YouTube: youtube, LinkedIn: linkedin, X: x }
