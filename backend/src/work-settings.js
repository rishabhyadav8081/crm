import { WorkSettings } from './work-models.js'

export async function workSettings() {
  const saved = await WorkSettings.findOne({ key: 'work' }).lean()
  return { posts: saved?.posts || 'both', payouts: saved?.payouts || 'both' }
}
export const todayIndia = (value = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(value)
