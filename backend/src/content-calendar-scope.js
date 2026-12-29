import { assignments } from '../../shared/workspace.js'
import { must } from './access.js'
import { projectMember } from './content-calendar-policy.js'

const active = user => must(user?.id && user.active && !user.deletedAt, 401, 'Sign in with an active account to continue.')
const projectFields = `client workflow ${assignments.join(' ')}`

// Project membership is verified again after the database query; specialty alone is not a grant.
export async function calendarMemberProjects(user, Project) { active(user); if (user.role !== 'staff') return []; const query = { $or: [...assignments.map(key => ({ [key]: user.id })), { 'workflow.assignee': user.id }, { 'workflow.contributors.assignee': user.id }] }; const projects = await Project.find(query).select(projectFields).lean(); return projects.filter(project => projectMember(user, project)) }

// Staff choose the client when they add content, so management and staff can use any client.
export async function calendarClientScope(user, { Client }) {
    active(user)
    if (user.role === 'client') return new Set(user.client ? [user.client] : [])
    if (!['admin', 'manager', 'staff'].includes(user.role)) return new Set()
    const clients = await Client.find({}).select('_id').lean()
    return new Set(clients.map(client => String(client._id)))
}
