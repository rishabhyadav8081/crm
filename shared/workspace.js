// Access levels decide what someone can open. Job roles, such as Video Editor, are created in Users & roles and use one of these.
export const roles = ['admin', 'manager', 'staff', 'account_manager', 'hr', 'client']
export const roleLabel = role => ({ admin: 'Admin', manager: 'Manager', staff: 'Staff', account_manager: 'Accounts', hr: 'HR', client: 'Client' })[role]
export const accessDetails = {
  staff: 'Works on assigned projects and tasks.',
  manager: 'Manages all projects, tasks, clients and content. Can add expenses, but cannot see totals or the Accounts section.',
  hr: 'Adds users and roles. Has no access to accounts or client content.',
  account_manager: 'Opens the whole Accounts section, including totals, budgets, bills and vendors.',
  client: 'Sees only their own content, bills and task requests. Cannot open anything else.'
}
export const duties = {
  content: ['Editing or design', 'Finished files go to the content box.'],
  social: ['Social media', 'Schedules content and marks it as posted.'],
  camera: ['Camera', 'Sees only their own shoots, media drop box and payments.'],
  shoot: ['Shoot', 'Direction and production work.'],
  script: ['Script writing', 'Does not use the content calendar.'],
  general: ['Other team work', 'Marketing, development and everything else.']
}
// Someone can have several roles, such as Manager and Accounts. `access` lists all of them.
// `role` is the first match in this order, so checks for managers and staff keep working.
const accessOrder = ['admin', 'manager', 'staff', 'hr', 'account_manager', 'client']
export const sortAccess = list => accessOrder.filter(access => list.includes(access))
export const accessOf = user => user.access?.length ? user.access : [user.role]
export const accessLabel = user => accessOf(user).map(roleLabel).filter(Boolean).join(' + ')
export const managesPeople = user => user.role === 'admin' || accessOf(user).includes('hr')
// HR cannot hand out access that is equal to or beyond its own responsibility.
export const grantableAccess = user => user.role === 'admin' ? ['staff', 'manager', 'hr', 'account_manager', 'client']
  : accessOf(user).includes('hr') ? ['staff', 'manager', 'client'] : []
export const management = user => user.role === 'admin' || user.role === 'manager'
export const accountsAccess = user => user.role === 'admin' || accessOf(user).includes('account_manager')
// Managers without Accounts can record an expense, but never see totals or other people's entries.
export const addsExpenses = user => management(user) && !accountsAccess(user)
export const adminDecidesSpecialty = 'Let admin decide'
export const specialties = ['Camera', 'Editor', 'Designer', 'Developer', 'Social Media Manager', adminDecidesSpecialty]
export const specialtyLabel = value => !value || value === 'Other' ? adminDecidesSpecialty : value
export const stages = ['Production', 'Editing', 'Manager review', 'Complete']
export const assignments = ['producer', 'editor', 'reviewer']
export const sections = {
  projects: { label: 'Projects', singular: 'project', description: 'Assignments, deadlines and production handoffs.', fields: [
    ['title', 'Project name'], ['client', 'Client', 'client'], ['deadline', 'Deadline', 'date'],
    ['producer', 'Production owner', 'person'], ['editor', 'Editing owner', 'person', true],
    ['reviewer', 'Review manager', 'manager'], ['notes', 'Brief / deliverables', 'textarea', true]
  ] },
  clients: { label: 'Clients', singular: 'client', description: 'Keep client contacts and project relationships in one place.', fields: [
    ['title', 'Company name'], ['contact', 'Contact person'], ['email', 'Email', 'email', true],
    ['phone', 'Phone', 'tel', true], ['notes', 'Notes', 'textarea', true]
  ] },
  purchases: { label: 'Purchase requests', singular: 'purchase request', description: 'Raise requirements and track approvals.', fields: [
    ['title', 'Requirement'], ['amount', 'Estimated cost (₹)', 'money'], ['date', 'Needed by', 'date'],
    ['notes', 'Reason / specification', 'textarea']
  ] },
  vendors: { label: 'Vendors', singular: 'vendor', description: 'Manage vendor contacts for purchases and billing.', fields: [
    ['title', 'Vendor name'], ['contact', 'Contact person', 'text', true], ['email', 'Email', 'email', true],
    ['phone', 'Phone', 'tel', true], ['category', 'Service or category', 'text', true],
    ['gstin', 'GSTIN', 'text', true], ['address', 'Billing address', 'textarea', true], ['notes', 'Notes', 'textarea', true]
  ] },
  bills: { label: 'Vendor bills', singular: 'bill', description: 'Track vendor invoices, due dates and payments.', fields: [
    ['title', 'Invoice reference'], ['vendor', 'Vendor', 'vendor'], ['amount', 'Invoice total (₹)', 'money'],
    ['invoiceDate', 'Invoice date', 'date', true], ['date', 'Due date', 'date'], ['notes', 'Notes', 'textarea', true]
  ] },
  expenses: { label: 'Expenses', singular: 'expense', description: 'Track direct expenses and vendor payments against your monthly budget.', fields: [
    ['title', 'Expense description'], ['campaign', 'Campaign', 'text', true], ['amount', 'Amount (₹)', 'money'],
    ['date', 'Expense date', 'date'], ['category', 'Category', 'text', true],
    ['reference', 'Receipt or payment reference', 'text', true], ['notes', 'Notes', 'textarea', true]
  ] }
}
export const initialStatus = { projects: stages[0], purchases: 'Pending', bills: 'Unpaid' }

export const paymentMethods = ['Bank transfer', 'UPI', 'Cash', 'Card', 'Cheque', 'Other']
export const billPaid = bill => bill.status === 'Paid' ? bill.amount
  : (bill.payments || []).reduce((total, payment) => total + payment.amount, 0)
export const billBalance = bill => bill.amount - billPaid(bill)
export function billStatus(bill, today) {
  if (bill.status === 'Paid' || billBalance(bill) <= 0) return 'Paid'
  if (bill.date && bill.date < today) return 'Overdue'
  return billPaid(bill) ? 'Partially paid' : 'Unpaid'
}

export const defaultWorkflow = ['Get description', 'Shoot', 'Edit', 'Creative', 'Post']
export const projectOwner = project => project.workflow?.length
  ? project.workflow[project.step]?.assignee
  : project[assignments[stages.indexOf(project.status)]]


export const projectStepState = project => project.status === 'Complete'
  ? 'Completed' : project.stepStartedAt ? 'In progress' : 'Assigned'

export function currentHandoff(project) {
  const latest = project.history?.findLast(entry => entry.fromStep)
  const owner = projectOwner(project)
  // Someone who took the work over sees the same message and files.
  const moved = latest && project.history.findLast(entry => entry.transferred && entry.recipient === owner && new Date(entry.at) >= new Date(latest.at))
  return (latest?.recipient === owner || moved) && latest?.status === project.status ? latest : undefined
}

export const substageKey = person => person.substageId || person.assignee

export const contributorSubmitted = (project, person, step = project.step) =>
  Boolean(project.history?.some(entry => entry.contributionStep === step && entry.actorId === person.assignee &&
    (entry.contributionId || '') === (person.substageId || '')))

export const stepContributor = (project, userId) =>
  project.workflow?.[project.step]?.contributors?.find(person =>
    person.assignee === userId && !contributorSubmitted(project, person))

export const hasActiveProjectWork = (project, userId) =>
  project.status !== 'Complete' && (projectOwner(project) === userId || Boolean(stepContributor(project, userId)))
