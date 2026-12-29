import React, { useState } from 'react'

export default function PreviewComposer({ onAdd }) {
    const [error, setError] = useState('')
    function submit(event) {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        const clients = data.getAll('client')
        const platforms = data.getAll('platform')
        const project = data.get('project') === 'new' ? String(data.get('newProject')).trim() : data.get('project')
        const title = String(data.get('title')).trim()
        if (!title || !project || !clients.length || !platforms.length) { setError('Enter a title and project, and select at least one client and platform.'); return }
        const fileName = data.get('file')?.name || ''
        const destinations = clients.flatMap(clientId => platforms.map(platform => ({ clientId, platform, status: 'pending' })))
        onAdd({ id: `preview-${Date.now()}-${Math.random()}`, title, date: data.get('date'), kind: data.get('kind'), project, fileName, ready: Boolean(fileName), destinations })
        form.reset()
        setError('')
    }
    return <details className="composer"><summary>Add sample content</summary><p>Preview only: project and file name stay in this page. Nothing is uploaded or saved; refresh resets everything.</p><form onSubmit={submit}><label>Title <input name="title" required /></label><label>Date <input name="date" type="date" required /></label><label>Type <select name="kind"><option value="video">Video</option><option value="graphic">Graphic</option><option value="shoot">Shoot</option></select></label><label>Project <select name="project"><option value="Sample project">Sample project</option><option value="new">New project (name below)</option></select></label><label>New project name <input name="newProject" /></label><fieldset><legend>Clients</legend><label><input type="checkbox" name="client" value="c1" /> Client A</label><label><input type="checkbox" name="client" value="c2" /> Client B</label></fieldset><fieldset><legend>Platforms for each selected client</legend><label><input type="checkbox" name="platform" value="Instagram" /> Instagram</label><label><input type="checkbox" name="platform" value="Facebook" /> Facebook</label><label><input type="checkbox" name="platform" value="YouTube" /> YouTube</label></fieldset><label>Demo file (name only; not uploaded) <input name="file" type="file" /></label>{error && <p role="alert">{error}</p>}<button type="submit">Add to preview</button></form></details>
}