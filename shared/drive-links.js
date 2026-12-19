export function isDriveLink(value) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return false
    if (url.hostname === 'drive.google.com') {
      return /^\/(?:drive\/(?:u\/\d+\/)?folders|file\/(?:u\/\d+\/)?d)\/[\w-]+(?:\/|$)/.test(url.pathname)
        || (url.pathname === '/open' && /^[\w-]+$/.test(url.searchParams.get('id') || ''))
    }
    return url.hostname === 'docs.google.com'
      && /^\/(?:document|spreadsheets|presentation|forms|drawings)\/(?:u\/\d+\/)?d\/[\w-]+(?:\/|$)/.test(url.pathname)
  } catch { return false }
}
