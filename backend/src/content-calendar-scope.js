import { assignments } from '../../shared/workspace.js'
import { must } from './access.js'
import { projectMember } from './content-calendar-policy.js'

const active = user => must(user?.id && user.active && !user.deletedAt, 401, 'Sign in with an active account to continue.')
const projectFields = `client workflow ${assignments.join(' ')}`

// Project membership is verified again after the database query; specialty alone is not a grant.
export async function calendarMemberProjects(user, Project) { active(user); if (user.role !== 'staff') return []; const query = { $or: [...assignments.map(key => ({ [key]: user.id })), { 'workflow.assignee': user.id }, { 'workflow.contributors.assignee': user.id }] }; const projects = await Project.find(query).select(projectFields).lean(); return projects.filter(project => projectMember(user, project)) }

export async function calendarClientScope(user, { Project, Client }) { active(user); if (['admin', 'manager'].includes(user.role)) { const clients = await Client.find({}).select('_id').lean(); return new Set(clients.map(client => String(client._id))) } const projects = await calendarMemberProjects(user, Project); const ids = [...new Set(projects.map(project => String(project.client || '')).filter(id => /^[a-f\d]{24}$/i.test(id)))]; if (!ids.length) return new Set(); const clients = await Client.find({ _id: { $in: ids } }).select('_id').lean(); return new Set(clients.map(client => String(client._id)).filter(id => ids.includes(id))) }
