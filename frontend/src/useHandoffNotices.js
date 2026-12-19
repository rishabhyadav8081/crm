import { useEffect, useState } from 'react'
import { api } from './ui.jsx'

function noticeKey(notice) {
  return notice.projectId + '/' + notice.at
}

export function useHandoffNotices(userId) {
  const storageKey = 'crm-handoff-notices:' + userId
  const [read, setRead] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(storageKey) || '[]')) }
    catch { return new Set() }
  })
  const [notices, setNotices] = useState([])
  useEffect(() => {
    let active = true
    let busy = false
    async function refresh() {
      if (busy || document.visibilityState !== 'visible') return
      busy = true
      try {
        const result = await api('/project-handoffs')
        if (active) setNotices(result)
      } catch {
        // The Active work and project pages remain available during a notification outage.
      } finally { busy = false }
    }
    void refresh()
    const timer = setInterval(refresh, 15_000)
    window.addEventListener('focus', refresh)
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [userId])
  const unread = notices.filter(notice => !read.has(noticeKey(notice)))
  function dismiss(notice) {
    const seen = [...read, noticeKey(notice)].slice(-200)
    setRead(new Set(seen))
    try { localStorage.setItem(storageKey, JSON.stringify(seen)) } catch { /* Storage is optional. */ }
  }
  return { notice: unread[0], dismiss }
}
