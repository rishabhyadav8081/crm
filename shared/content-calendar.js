import { stages } from './workspace.js'

// Job titles are set by an administrator and can be free text, such as "Social Media Lead".
// Roles from Users & roles state each kind of work. Older accounts only have a job title, so read it from there.
function dutiesOf(person) {
  if (person?.duties?.length) return person.duties
  const title = (typeof person === 'string' ? person : person?.specialty) || ''
  if (/\bsocial\s*media\b|\bsmm\b/i.test(title)) return ['social']
  if (/\bscript/i.test(title)) return ['script']
  return [/edit|design|graphic|creative|motion|animat/i.test(title) ? 'content' : 'general']
}
export const isSocialManager = person => dutiesOf(person).includes('social')
// Script writers hand over scripts through projects. Someone who also does other work still needs the calendar.
export const isScriptWriter = person => dutiesOf(person).every(duty => duty === 'script')
// Only editors and designers produce content that is ready for social media.
export const isContentMaker = person => dutiesOf(person).includes('content')
// Files from these stages are source material, not finished posts.
export const isShootStage = label => /\b(shoot|shooting|raw|script|description|brief)\b|^production$/i.test(label || '')
export const isReviewStage = label => /\breview|\bapprov/i.test(label || '')
export function stagePlan(project) {
  if (project.workflow?.length) return { labels: project.workflow.map(stage => stage.label), step: project.step }
  return { labels: stages.slice(0, -1), step: stages.indexOf(project.status) }
}
// Finished files wait in the box while a review stage is still to come.
export const awaitsApproval = project => {
  const { labels, step } = stagePlan(project)
  return labels.slice(step + 1).some(isReviewStage)
}
// Drive names include the title and an upload code. People recognise the original filename.
export const displayFileName = name => name.match(/ - [\da-f]{8} - (.+)$/)?.[1] || name
export const cleanFileName = name => displayFileName(name).replace(/\.[a-z\d]{1,12}$/i, '').replace(/[_-]+/g, ' ').trim() || 'Untitled'
// Content waiting in the box has a client but no platforms yet.
export const itemClients = item => item.destinations?.length
  ? [...new Set(item.destinations.map(value => String(value.clientId)))] : item.clientId ? [String(item.clientId)] : []
export const contentKinds = ['video', 'graphic', 'other']
export const contentPlatforms = ['Instagram', 'Facebook', 'YouTube', 'LinkedIn', 'X', 'Threads', 'Pinterest', 'WhatsApp']
export const maxContentFiles = 50
const previewTypes = {
  image: ['jpg', 'jpeg', 'png', 'webp', 'gif'], video: ['mp4', 'm4v', 'mov', 'webm'],
  audio: ['mp3', 'm4a', 'wav', 'ogg'], pdf: ['pdf']
}
// What a browser can be expected to show. Everything else falls back to a Drive thumbnail.
export function previewType(name) {
  const extension = String(name).toLowerCase().match(/\.([a-z\d]{1,12})$/)?.[1]
  return Object.keys(previewTypes).find(type => previewTypes[type].includes(extension)) || 'other'
}

// Shared content calendar state helpers. These do not perform authorization.
export function postingSummary(destinations) {
        if (!Array.isArray(destinations)) throw new TypeError('destinations must be an array')
        const total = destinations.length
        const posted = destinations.filter(destination => destination.status === 'posted').length
        const status = total === 0 ? 'unplanned' : posted === 0 ? 'pending' : posted === total ? 'posted' : 'partial'
        return { total, posted, remaining: total - posted, status }
}

// A destination is a client/platform pair within an item.
export function destinationKey(destination) {
        return `${destination.clientId}:${destination.platform.trim().toLowerCase()}`
}

export function hasDuplicateDestinations(destinations) {
        const keys = destinations.map(destinationKey)
        return new Set(keys).size !== keys.length
}

// Authorization and optimistic concurrency are the caller's responsibility.
export function updatePostingStatus(destinations, target, status, actorId, at, ready) {
        if (!['pending', 'posted'].includes(status)) throw new Error('Invalid posting status')
        if (status === 'posted' && !ready) throw new Error('Content is not ready')
        if (!actorId || !Number.isFinite(Date.parse(at))) throw new Error('Actor and timestamp are required')
        const key = destinationKey(target)
        if (destinations.filter(destination => destinationKey(destination) === key).length !== 1) throw new Error('Destination must be unique')
        const change = { status, actorId, at }
        return destinations.map(destination => destinationKey(destination) !== key || destination.status === status ? destination : Object.assign({}, destination, { status, history: (destination.history || []).concat(change) }))
}
// Count each item once per client, even when it has several platform destinations.
export function monthlyClientProgress(items, clientId, month, targets) { if (!Array.isArray(items) || !clientId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !['video', 'graphic'].every(kind => Number.isInteger(targets?.[kind]) && targets[kind] >= 0)) throw new Error('Invalid monthly progress input'); const result = Object.fromEntries(['video', 'graphic'].map(kind => [kind, { target: targets[kind], scheduled: 0, ready: 0, posted: 0, remainingToTarget: targets[kind] }])); for (const item of items) { const entry = result[item.kind]; if (!entry || !item.date?.startsWith(month + '-')) continue; const destinations = (item.destinations || []).filter(value => value.clientId === clientId); if (!destinations.length) continue; entry.scheduled++; if (item.ready) entry.ready++; if (item.ready && destinations.every(value => value.status === 'posted')) entry.posted++ } for (const entry of Object.values(result)) entry.remainingToTarget = Math.max(0, entry.target - entry.posted); return result }
