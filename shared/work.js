import { accessOf, management } from './workspace.js'
import { isSocialManager } from './content-calendar.js'

// ---- Who does what
const cameraTitle = /camera|cinemat|videograph/i
const dutiesIn = person => person?.duties || []
// Roles made before the Camera type of work existed have "shoot" and a title such as Cameraman.
const titles = person => String(person?.specialty || '').split(' + ')
export const isCameraWorker = person => dutiesIn(person).includes('camera') || (dutiesIn(person).includes('shoot') && titles(person).some(title => cameraTitle.test(title)))
// Someone who only does camera work sees their shoots, drop box and payments. Another role, such as Editor or Accounts, opens the normal workspace.
export const onlyCamera = user => user.role === 'staff' && accessOf(user).length === 1 && isCameraWorker(user) &&
  dutiesIn(user).every(duty => duty === 'camera' || duty === 'shoot') && (!dutiesIn(user).includes('shoot') || titles(user).every(title => cameraTitle.test(title)))
// Managers, admins and social media managers hand out work and arrange shoots.
export const assignsWork = user => management(user) || (user.role === 'staff' && isSocialManager(user))

// ---- Tasks
export const taskStatuses = ['Assigned', 'In progress', 'Blocked', 'In review', 'Complete']
export const taskKinds = { graphic: 'Creative', story: 'Story', reel: 'Reel', video: 'Video', other: 'Other work' }
export const fileKinds = ['graphic', 'story', 'reel', 'video']
// Fixed work can be sets, such as 4 carousels of 5 posts each.
export const planLabel = plan => plan.name || (plan.kind === 'graphic' && plan.setOf > 1 ? 'Creative set' : taskKinds[plan.kind])
// This work ends with files that a manager and admin approve.
export const needsFiles = task => Boolean(task.client) && fileKinds.includes(task.kind)
// One task can stand for a whole month of a client's work, such as 12 creatives. Its progress counts the files that were sent.
export const isCombined = task => task.quantity > 1
export const filesNeeded = task => (task.quantity || 1) * (task.setOf || 1)
// Pictures suit creatives and stories, and videos suit reels and videos.
export const suitsTask = (item, task) => item.kind === 'other' || (item.kind === 'video') === ['reel', 'video'].includes(task.kind)
// Posts that go beyond what a task still needs. Each size is the number of files in a post, in order.
export function extraPosts(sizes, needed) {
  let total = 0
  return sizes.map(size => { const extra = total >= needed; if (!extra) total += size; return extra })
}
// Only what was sent counts as done. Work beyond the plan is shown as extra.
export function progressLabel(task) {
  const planned = task.quantity || 1, done = unitsDone(task), extra = Math.max(0, (task.sent || 0) - filesNeeded(task))
  return done + ' of ' + planned + ' done' + (planned > done ? ', ' + (planned - done) + ' left' : '') + (extra ? ', ' + extra + ' extra' : '')
}
export const unitsOf = task => task.quantity > 1 ? task.quantity : 1
export const unitsDone = task => !isOpen(task) ? unitsOf(task) : isCombined(task) ? Math.min(task.quantity, Math.floor((task.sent || 0) / (task.setOf || 1))) : 0
export const planPlural = plan => plan.name || (plan.kind === 'graphic' && plan.setOf > 1 ? 'Creative sets' : { graphic: 'Creatives', story: 'Stories', reel: 'Reels', video: 'Videos', other: 'Other work' }[plan.kind])
// The day a month of work is due. When that day has already passed, it is due at the end of the month.
export function monthDue(month, day, from) {
  const [year, number] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate()
  const date = value => month + '-' + String(value).padStart(2, '0')
  const chosen = date(Math.min(day || last, last))
  return chosen < from ? date(last) : chosen
}
export const dueAt = task => Date.parse(task.deadline + 'T' + (task.time || '23:59') + ':00+05:30')
export const isOpen = task => !['Complete', 'In review'].includes(task.status)
export const isLate = (task, now = Date.now()) => isOpen(task) && dueAt(task) < now
export const rankOf = task => Number.isFinite(task.rank) ? task.rank : dueAt(task)
// Important work first, then the nearest deadline. Dragging a task in a line-up gives it its own place.
export const inOrder = (a, b) => Number(Boolean(b.priority)) - Number(Boolean(a.priority)) || rankOf(a) - rankOf(b) || String(a._id).localeCompare(String(b._id))
// The place between two neighbours in a line-up.
export function rankBetween(before, after) {
  if (before && after) return (rankOf(before) + rankOf(after)) / 2
  if (before) return rankOf(before) + 60_000
  return after ? rankOf(after) - 60_000 : null
}
// A timer that was left running counts as one long working day at most.
const longestRun = 10 * 3600_000
export const runningTime = (timer, now = Date.now()) => timer.startedAt ? Math.min(Math.max(0, now - new Date(timer.startedAt)), longestRun) : 0
export const timeSpent = (task, user, now) => (task.timers || []).filter(timer => !user || timer.user === user).reduce((total, timer) => total + (timer.ms || 0) + runningTime(timer, now), 0)
export const isRunning = (task, user) => (task.timers || []).some(timer => timer.startedAt && (!user || timer.user === user))
export function duration(ms) {
  const minutes = Math.round(ms / 60_000)
  return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '')
}
// Tasks finished before this was recorded still have the change in their activity.
const finishedAt = task => task.submittedAt || (task.status === 'Complete' ? task.completedAt || task.activity?.findLast?.(entry => entry.kind === 'Status' && entry.text === 'Complete')?.at : undefined)
// One person's month: the work due in it, how much is done and whether it was on time.
export function personReport(tasks, user, month, now = Date.now()) {
  const own = tasks.filter(task => task.assignees.includes(user) && task.deadline?.startsWith(month + '-'))
  const done = own.filter(task => !isOpen(task))
  const timed = done.filter(finishedAt)
  // A combined task counts as the number of creatives in it, so combining work never changes anyone's numbers.
  const count = (tasks, of = unitsOf) => tasks.reduce((total, task) => total + of(task), 0)
  const given = count(own), finished = count(own, unitsDone)
  return { given, done: finished, approved: count(done.filter(task => task.status === 'Complete')), open: given - finished,
    late: count(own.filter(task => isLate(task, now)), task => unitsOf(task) - unitsDone(task)), onTime: count(timed.filter(task => new Date(finishedAt(task)) <= dueAt(task))), timed: count(timed), sentBack: own.reduce((total, task) => total + (task.sentBack || 0), 0),
    ms: own.reduce((total, task) => total + timeSpent(task, user, now), 0),
    kinds: Object.fromEntries(Object.keys(taskKinds).map(kind => [kind, count(own.filter(task => (task.kind || 'other') === kind), unitsDone)])) }
}

// ---- Fixed monthly work
// Spreads work over the working days that are left in the month, Monday to Saturday.
export function spreadDates(month, count, from = month + '-01') {
  const [year, number] = month.split('-').map(Number)
  const days = Array.from({ length: new Date(Date.UTC(year, number, 0)).getUTCDate() }, (_, index) => month + '-' + String(index + 1).padStart(2, '0')).filter(day => day >= from)
  const working = days.filter(day => new Date(day + 'T00:00:00Z').getUTCDay() !== 0)
  const usable = working.length ? working : days
  return Array.from({ length: count }, (_, index) => usable[Math.max(0, Math.ceil((index + 1) * usable.length / count) - 1)])
}

// ---- Approval by a manager and an admin
export const approvalModes = { both: 'A manager and an admin', either: 'A manager or an admin' }
export const isApproved = (approvals, mode) => mode === 'either' ? approvals.length > 0 : ['manager', 'admin'].every(role => approvals.some(entry => entry.role === role))
// Content that was ready before approvals existed has no review and keeps working.
export const contentApproved = item => !item.review || item.review.state === 'approved'
export const newReview = () => ({ state: 'waiting', approvals: [], comment: '' })
export const missingApproval = (approvals, mode) => mode === 'either' ? (approvals.length ? [] : ['manager or admin']) : ['manager', 'admin'].filter(role => !approvals.some(entry => entry.role === role))

// ---- Shoots
export const shootStatuses = ['Planned', 'Done', 'Cancelled']
export const cameraMoney = ({ earned, requested, received }) => ({ earned, received, balance: earned - received, available: earned - requested })
