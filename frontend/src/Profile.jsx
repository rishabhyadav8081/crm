import React, { useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Eye, EyeOff, ImagePlus, LockKeyhole, LogOut } from 'lucide-react'
import { roleLabel, specialties } from '../../shared/workspace.js'
import { api, Avatar, Dialog } from './ui.jsx'

async function preparePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP photo up to 10 MB.')
  }
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    const context = canvas.getContext('2d')
    const size = Math.min(bitmap.width, bitmap.height)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 192, 192)
    context.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 192, 192)
    return canvas.toDataURL('image/jpeg', 0.86)
  } finally { bitmap.close() }
}

export function Profile({ user, close, saved, onLogout }) {
  const [view, setView] = useState('details')
  const [showPasswords, setShowPasswords] = useState(false)
  const [success, setSuccess] = useState('')
  const [photo, setPhoto] = useState(undefined)
  const [loading, setLoading] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const fileInput = useRef(null)
  const busy = working || loading
  const hasPhoto = photo === undefined ? Boolean(user.avatarVersion) : Boolean(photo)
  async function choose(event) {
    const file = event.target.files[0]
    if (!file) return
    setLoading(true)
    setError('')
    try { setPhoto(await preparePhoto(file)) }
    catch (problem) {
      setError(problem.message || 'Could not read that photo.')
    } finally {
      event.target.value = ''
      setLoading(false)
    }
  }
  async function submit(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setWorking(true)
    setError('')
    try {
      saved(await api('/me', 'PATCH', { ...values, avatar: photo?.split(',')[1] ?? photo }))
    } catch (problem) { setError(problem.message) }
    finally { setWorking(false) }
  }
  function switchView(next) {
    setError('')
    setSuccess('')
    setShowPasswords(false)
    setView(next)
  }
  async function changePassword(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setSuccess('')
    if (values.newPassword !== values.confirmPassword) {
      setError('New passwords do not match.')
      return
    }
    setWorking(true)
    try {
      await api('/me/password', 'PATCH', values)
      switchView('details')
      setSuccess('Password updated. You have been signed out of other sessions.')
    } catch (problem) {
      if (problem.status === 401) onLogout()
      else setError(problem.message)
    } finally { setWorking(false) }
  }
  async function signOut() {
    setWorking(true)
    setError('')
    try {
      await api('/logout', 'POST')
      onLogout()
    } catch (problem) {
      if (problem.status === 401) onLogout()
      else setError(problem.message)
    } finally { setWorking(false) }
  }
  if (view === 'password') return <Dialog title="Change password" className="profile-dialog" close={() => switchView('details')} busy={busy}>
    <form className="profile-form" onSubmit={changePassword}>
      <div className="profile-content profile-security">
        <p>Use at least 8 characters. Your other sessions will be signed out after the update.</p>
        <div className="profile-password-fields form-grid">
          <label className="wide">Current password<input name="currentPassword" type={showPasswords ? 'text' : 'password'} autoComplete="current-password" required disabled={busy} /></label>
          <label className="wide">New password<input name="newPassword" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" minLength={8} required disabled={busy} /></label>
          <label className="wide">Confirm new password<input name="confirmPassword" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" minLength={8} required disabled={busy} /></label>
        </div>
        <button type="button" className="text-button" onClick={() => setShowPasswords(value => !value)} disabled={busy} aria-pressed={showPasswords}>
          {showPasswords ? <EyeOff size={16} /> : <Eye size={16} />} {showPasswords ? 'Hide passwords' : 'Show passwords'}
        </button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="dialog-actions profile-footer">
        <button type="button" className="button secondary" disabled={busy} onClick={() => switchView('details')}>Back</button>
        <button className="button primary" disabled={busy}>{working ? 'Updating…' : 'Update password'}</button>
      </div>
    </form>
  </Dialog>
  if (view === 'logout') return <Dialog title="Log out?" className="profile-dialog" close={() => switchView('details')} busy={busy}>
    <div className="profile-content profile-security">
      <section className="profile-photo"><Avatar person={user} /><div className="profile-photo-details"><h3>{user.name}</h3><p>{user.email}</p></div></section>
      <p>Are you sure you want to log out of this device?</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <div className="dialog-actions profile-footer">
      <button type="button" className="button secondary" disabled={busy} onClick={() => switchView('details')}>Cancel</button>
      <button type="button" className="button account-danger" disabled={busy} onClick={signOut}>{working ? 'Logging out…' : 'Confirm logout'}</button>
    </div>
  </Dialog>
  return <Dialog title="My profile" className="profile-dialog" close={close} busy={busy}>
    <form className="profile-form" onSubmit={submit}>
      <div className="profile-content">
        <section className="profile-photo" aria-labelledby="profile-photo-title">
          <Avatar person={user} source={photo} />
          <div className="profile-photo-details">
            <h3 id="profile-photo-title">{user.name}</h3>
            <p>{roleLabel(user.role)} · {user.email}</p>
            <p>JPG, PNG or WebP, up to 10 MB.</p>
            <input hidden ref={fileInput} type="file" aria-label="Profile photo" accept="image/jpeg,image/png,image/webp"
              disabled={busy} onChange={choose} />
            <div className="profile-photo-actions">
              <button type="button" className="button secondary" disabled={busy} onClick={() => fileInput.current.click()}>
                <ImagePlus size={15} aria-hidden="true" />
                {loading ? 'Preparing…' : hasPhoto ? 'Change photo' : 'Upload photo'}
              </button>
              {hasPhoto && <button type="button" className="profile-remove" disabled={busy}
                onClick={() => setPhoto('')}>Remove</button>}
            </div>
          </div>
        </section>
        <div className="form-grid profile-fields">
          <label>Full name<input name="name" autoComplete="name" required minLength={2} maxLength={80} defaultValue={user.name} /></label>
          <label>Specialty<span className="profile-input-icon">
            <select name="specialty" defaultValue={specialties.includes(user.specialty) ? user.specialty : 'Other'}>
              {specialties.map(item => <option key={item}>{item}</option>)}
            </select><ChevronDown size={16} aria-hidden="true" />
          </span></label>
          <label>Work email<span className="profile-input-icon">
            <input type="email" value={user.email || ''} readOnly /><LockKeyhole size={14} aria-hidden="true" />
          </span></label>
          <label><span>Phone <small>optional</small></span>
            <input name="phone" type="tel" autoComplete="tel" placeholder="Add a phone number" maxLength={30} defaultValue={user.phone} />
          </label>
          <label className="wide"><span>Bio <small>optional</small></span>
            <textarea name="bio" rows={3} maxLength={500} placeholder="Tell your teammates what you do." defaultValue={user.bio} />
          </label>
        </div>
        <section className="profile-account-actions" aria-label="Account settings">
          <button type="button" className="profile-action-row" disabled={busy} onClick={() => switchView('password')}>
            <LockKeyhole size={19} /><span><strong>Change password</strong><small>Update your account password</small></span><ChevronRight size={17} />
          </button>
          <button type="button" className="profile-action-row profile-logout" disabled={busy} onClick={() => switchView('logout')}>
            <LogOut size={19} /><span><strong>Log out</strong><small>Sign out of this device</small></span><ChevronRight size={17} />
          </button>
        </section>
        {success && <p className="profile-success" role="status">{success}</p>}
        {error && <p className="error profile-error" role="alert">{error}</p>}
      </div>
      <div className="dialog-actions profile-footer">
        <button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>{working ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  </Dialog>
}
