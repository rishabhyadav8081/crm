import { accountsAccess, management } from './workspace.js'

// Everyone who works on a client's page. Billing and the contract are only for admins and Accounts.
export const seesClients = user => management(user) || accountsAccess(user)

const shift = (month, by) => { const date = new Date(month + '-01T00:00:00Z'); date.setUTCMonth(date.getUTCMonth() + by); return date.toISOString().slice(0, 7) }
// Day 31 means the last day, so short months still get a bill.
export function billDate(month, day) {
  const [year, number] = month.split('-').map(Number)
  return month + '-' + String(Math.min(day, new Date(Date.UTC(year, number, 0)).getUTCDate())).padStart(2, '0')
}
// Bills that should exist by now. Last month is included in case the server was off on that day.
export function dueBills({ auto, monthly, billDay, autoFrom, lastAuto }, today) {
  if (!auto || !monthly || !billDay || !autoFrom) return []
  const month = today.slice(0, 7)
  return [shift(month, -1), month].map(value => ({ month: value, date: billDate(value, billDay) }))
    .filter(bill => bill.date <= today && bill.date >= autoFrom && !(lastAuto >= bill.month))
}
export function nextBill(profile, today) {
  if (!profile?.auto || !profile.monthly || !profile.billDay) return ''
  for (let month = today.slice(0, 7), count = 0; count < 3; count++, month = shift(month, 1)) {
    const date = billDate(month, profile.billDay)
    if (date >= today && date >= (profile.autoFrom || '') && !(profile.lastAuto >= month)) return date
  }
  return ''
}
export const dayLabel = day => day === 31 ? 'Last day of the month' : day + ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] && ![11, 12, 13].includes(day) ? { 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] : 'th')

// A short username from the company name that nobody else has.
export function usernameFor(title, taken) {
  const words = title.normalize('NFKD').toLowerCase().replace(/[^a-z\d\s]/g, '').split(/\s+/).filter(Boolean)
  const base = (words.join('.').slice(0, 24).replace(/\.+$/, '') || 'client').padEnd(3, '0')
  for (let number = 1; ; number++) { const value = number === 1 ? base : base + number; if (!taken.has(value)) return value }
}
