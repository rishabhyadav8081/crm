import React, { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AlarmClock, CalendarDays, Camera, FolderOpen, Inbox, ChartNoAxesCombined, Building2, ClipboardList, ChevronRight, ShieldCheck, FolderKanban, LayoutDashboard, Menu, ReceiptText, Settings, Share2, Store, UsersRound, Wallet, X } from 'lucide-react'
import { isScriptWriter } from '../../shared/content-calendar.js'
import { accountsAccess, addsExpenses, management, managesPeople, accessLabel, assignments, sections } from '../../shared/workspace.js'
import { api, Auth, Avatar, Brand, RecordForm } from './ui.jsx'
import { ProjectMonitor } from './ProjectMonitor.jsx'
import { ActiveWork } from './ActiveWork.jsx'
import { Overview } from './Overview.jsx'
import { TransferRequests } from './Transfers.jsx'
import { RecordDetail, RecordsView } from './Records.jsx'
import { Team } from './Team.jsx'
import { MyExpenses } from './MyExpenses.jsx'
import { People } from './People.jsx'
import { Clients } from './ClientPage.jsx'
import { DriveNotice } from './DriveConnection.jsx'
import { SocialAccounts } from './SocialAccounts.jsx'
import { BillingSettings } from './BillingSettings.jsx'
import { ClientInvoices } from './ClientInvoices.jsx'
import { ClientPortal } from './ClientPortal.jsx'
import { Alerts, isUnread, useAlerts } from './Alerts.jsx'
import { PurchaseDetail, Purchases } from './Purchases.jsx'
import { Profile } from './Profile.jsx'
import { ProjectForm } from './Workflow.jsx'
import { Tasks } from './Tasks.jsx'
import { DropPage } from './DropPage.jsx'
import { Shoots } from './Shoots.jsx'
import { MyCamera } from './MyCamera.jsx'
import { assignsWork, onlyCamera } from '../../shared/work.js'
import { Accounts } from './Accounts.jsx'
import { AccountsAnalytics } from './AccountsAnalytics.jsx'
import { Campaigns } from './Campaigns.jsx'
import { ContentCalendar } from './ContentCalendar.jsx'
import { useHandoffNotices } from './useHandoffNotices.js'
import './style.css'

const navigation = [
  ['Workspace', [['active', ClipboardList], ['overview', LayoutDashboard], ['projects', FolderKanban], ['tasks', ClipboardList], ['dropbox', Inbox], ['calendar', CalendarDays], ['shoots', Camera], ['alerts', AlarmClock], ['clients', Building2], ['social', Share2], ['team', UsersRound]]],
  ['Operations', [['purchases', ClipboardList], ['my-expenses', Wallet]]],
  ['Administration', [['people', ShieldCheck]]],
  ['Accounts', [['accounts', LayoutDashboard], ['accounts-analytics', ChartNoAxesCombined], ['campaigns', FolderKanban], ['client-invoices', Wallet], ['vendors', Store], ['bills', ReceiptText], ['expenses', Wallet], ['billing-settings', Settings]]]
]
// Camera people have their own short menu. Projects show only while a step is theirs.
const cameraMenu = [['my-shoots', Camera], ['camera-files', FolderOpen], ['camera-money', Wallet]]
const labels = { dropbox: 'Drop box', shoots: 'Shoots', 'my-shoots': 'My shoots', 'camera-files': 'Drop box', 'camera-money': 'My payments', active: 'Active work', overview: 'Overview', accounts: 'Accounts overview', 'accounts-analytics': 'Accounts analytics', campaigns: 'Campaign planner', team: 'Team', people: 'Users & roles', 'my-expenses': 'My expenses', 'client-invoices': 'Invoices & quotations', 'billing-settings': 'Billing settings', social: 'Social accounts', alerts: 'Red Alerts', tasks: 'Work board', calendar: 'Content calendar' }
const label = (page, user) => page === 'active' && user.role === 'admin' ? 'Project monitor' : page === 'tasks' && !assignsWork(user) ? 'My work' : sections[page]?.label || labels[page]
const currentPage = () => location.hash.slice(1) || 'active'

const unreadAlertsOf = (alerts, user) => alerts.filter(alert => isUnread(alert, user)).length
function Workspace({ user, onLogout, onProfile }) {
  const [page, setPage] = useState(currentPage)
  const [menu, setMenu] = useState(false)
  const [workspace, setWorkspace] = useState(null)
  const [team, setTeam] = useState([])
  const [profile, setProfile] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [alertFocus, setAlertFocus] = useState(null)
  const { alerts, alertNotice, alertsError, refresh: refreshAlerts, dismissAlert } = useAlerts(user, !onlyCamera(user))
  const { notice: handoffNotice, dismiss: dismissHandoff } = useHandoffNotices(user._id)
  // Task requests from clients that still need a manager's decision.
  const [requests, setRequests] = useState([])
  const reviews = management(user)
  const refreshRequests = useCallback(async () => { if (reviews) setRequests(await api('/client-requests?status=Pending')) }, [reviews])
  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') refreshRequests().catch(() => {}) }
    check()
    const timer = setInterval(check, 60_000)
    window.addEventListener('focus', check)
    return () => { clearInterval(timer); window.removeEventListener('focus', check) }
  }, [refreshRequests])
  const camera = onlyCamera(user)
  // Approvals and payment requests that wait for this person.
  const [counts, setCounts] = useState({ approvals: 0, payouts: 0, sentBack: 0 })
  const refreshCounts = useCallback(async () => { if (!onlyCamera(user)) setCounts(await api('/work/counts').catch(() => ({ approvals: 0, payouts: 0, sentBack: 0 }))) }, [user])
  useEffect(() => { void refreshCounts(); const timer = setInterval(() => { if (document.visibilityState === 'visible') void refreshCounts() }, 60_000); return () => clearInterval(timer) }, [refreshCounts])
  const badges = { alerts: unreadAlertsOf(alerts, user), tasks: requests.length + (counts.transfers || 0), dropbox: counts.approvals || counts.sentBack, shoots: counts.payouts }
  const badgeNames = { alerts: 'unacknowledged alerts', tasks: 'requests waiting for approval', dropbox: counts.approvals ? 'posts waiting for your approval' : 'posts sent back to you', shoots: 'payment requests waiting for your approval' }
  const unreadAlerts = unreadAlertsOf(alerts, user)
  const groups = camera ? [['Camera', cameraMenu], ...(workspace?.projects.length ? [['Projects', [['active', ClipboardList], ['projects', FolderKanban]]]] : [])] : navigation.filter(([name]) => name === 'Accounts' ? accountsAccess(user) : name !== 'Administration' || managesPeople(user))
    .map(([name, items]) => [name, items.filter(([value]) => value !== 'my-expenses' || addsExpenses(user))])
    .map(([name, items]) => [name, name === 'Workspace' && !management(user)
      ? items.filter(([value]) => ![...(accountsAccess(user) ? [] : ['clients']), ...(assignsWork(user) ? [] : ['shoots']), ...(['account_manager', 'hr'].includes(user.role) ? ['dropbox'] : []), 'social', 'overview', ...(['account_manager', 'hr'].includes(user.role) || isScriptWriter(user) ? ['calendar'] : [])].includes(value)) : items])
  const [section, routeId, routeMode] = page.split('?')[0].split('/')
  const selected = groups.some(([, items]) => items.some(([value]) => value === section)) ? section : groups[0][1][0][0]
  const project = selected === 'projects' && routeId ? workspace?.projects.find(item => item._id === routeId) : null

  const refresh = useCallback(async () => {
    const [data, people] = await Promise.all([api('/workspace'), api('/team')])
    const projects = data.projects || []
    setWorkspace({
      ...data,
      projects,
      recentProjectIds: data.recentProjectIds ?? projects.slice(0, 5).map(project => project._id),
      assignedProjectIds: data.assignedProjectIds ?? projects.filter(project =>
        project.workflow?.some(stage => stage.assignee === user._id || stage.contributors?.some(person => person.assignee === user._id)) ||
        assignments.some(key => project[key] === user._id)
      ).map(project => project._id)
    })
    setTeam(people)
    setRefreshKey(key => key + 1)
    setError('')
  }, [user._id])
  const load = useCallback(() => {
    return refresh().catch(problem => {
      if (problem.status === 401) onLogout()
      else setError(problem.message)
    })
  }, [refresh, onLogout])

  useEffect(load, [load])
  useEffect(() => { window.scrollTo(0, 0) }, [page])
  useEffect(() => {
    if (selected !== 'active' && (selected !== 'projects' || !routeId || routeId === 'new' || routeMode === 'edit')) return
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load() }, 15_000)
    window.addEventListener('focus', load)
    return () => { clearInterval(timer); window.removeEventListener('focus', load) }
  }, [load, selected, routeId, routeMode])
  useEffect(() => {
    const navigate = () => { setPage(currentPage()); setMenu(false); setNotice('') }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timeout)
  }, [notice])

  function go(value) {
    location.hash = value
    setPage(value)
    setMenu(false)
  }
  const add = (section, defaults) => section === 'projects' ? go('projects/new') : setDialog({ section, mode: 'form', defaults })
  const open = (section, record) => ['projects', 'clients'].includes(section) ? go(section + '/' + record._id) : setDialog({ section, record, mode: 'detail' })
  async function persist(values, advancing = false, context = dialog) {
    const { section, record } = context
    if (values.campaignAllocations?.length) {
      const health = await api('/health')
      if (health.campaignAllocations !== true) {
        throw new Error('The running CRM backend cannot save campaign resource links. Restart the backend, then retry this expense or bill.')
      }
    }
    const saved = await api('/records/' + section + (record ? '/' + record._id : ''), record ? 'PATCH' : 'POST', values)
    const list = section === 'expenses' && addsExpenses(user) ? 'myExpenses' : section
    setWorkspace(previous => ({
      ...previous, ...(section === 'projects' && !record ? {
        recentProjectIds: [saved._id, ...previous.recentProjectIds].slice(0, 5)
      } : {}),
      [list]: record
        ? previous[list].map(item => item._id === saved._id ? saved : item)
        : [saved, ...previous[list]]
    }))
    if (section === 'projects') {
      if (!advancing) go('projects/' + saved._id)
    } else {
      setDialog(advancing && section !== 'purchases' ? { ...dialog, record: saved } : null)
    }
    if (section === 'expenses') setNotice(list === 'myExpenses' ? 'Expense added.' : '')
    else setNotice(values.startWork ? 'Work started.' : advancing ? 'Status updated.' : 'Saved successfully.')
  }

  return <div className="shell">
    {menu && <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setMenu(false)} />}
    <aside className={'sidebar ' + (menu ? 'visible' : '')}>
      <div className="side-brand"><Brand /><button className="icon-button mobile-only" aria-label="Close navigation" onClick={() => setMenu(false)}><X size={20} /></button></div>
      <nav aria-label="Main navigation">{groups.map(([name, items]) => <div className="nav-group" key={name}><p>{name}</p>
        {items.map(([value, Icon]) => <a key={value} href={'#' + value} aria-current={selected === value ? 'page' : undefined}
          className={selected === value ? 'active' : ''} onClick={() => { setMenu(false); if (value === 'alerts') setAlertFocus(null) }}><Icon size={19} />{label(value, user)}
          {badges[value] > 0 && <span className="alert-nav-count" aria-label={badges[value] + ' ' + badgeNames[value]}>{badges[value]}</span>}</a>)}
      </div>)}</nav>
      <div className="side-account"><button className="account-profile" onClick={() => { setMenu(false); setProfile(true) }} aria-label="Open profile and account settings"><Avatar person={user} /><span><strong>{user.name}</strong><small>{accessLabel(user)}</small></span><ChevronRight className="account-chevron" size={17} aria-hidden="true" /></button></div>
    </aside>
    <div className="main-area">
      <header className="topbar"><button className="icon-button mobile-only" aria-label="Open navigation" aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={22} /></button>
        <span>Brands in House <span className="breadcrumb-divider">/</span> <strong>{label(selected, user)}</strong></span>
        <button className="top-account account-profile" onClick={() => { setMenu(false); setProfile(true) }} aria-label="Open profile and account settings"><Avatar person={user} /><span>{user.name}</span></button></header>
      <main className="content">
        {error && <div className="error flex items-center justify-between gap-4" role="alert">{error}<button className="button secondary" onClick={load}>Retry</button></div>}
        {user.role === 'admin' && selected !== 'social' && <DriveNotice />}
        <ErrorBoundary key={selected} onRetry={load}>
        {workspace ? selected === 'active'
          ? user.role === 'admin'
            ? <ProjectMonitor projects={workspace.projects} clients={workspace.clients} team={team} go={go} reload={load} />
            : <ActiveWork projects={workspace.projects} user={user} go={go} reload={load} />
          : cameraMenu.some(([value]) => value === selected) ? <MyCamera key={selected} user={user} view={selected} />
          : selected === 'dropbox' ? <DropPage key={routeId === 'camera' ? 'camera' : 'work'} user={user} team={team} route={routeId} go={go} refreshCounts={refreshCounts} />
          : selected === 'shoots' ? <Shoots user={user} tab={routeId} go={go} refreshCounts={refreshCounts} payouts={counts.payouts} />
          : selected === 'overview'
          ? <Overview data={workspace} team={team} user={user} go={go} open={open} add={add} unreadAlerts={unreadAlerts} />
          : selected === 'calendar' ? <ContentCalendar user={user} team={team} data={workspace} />
          : selected === 'tasks' ? <Tasks refreshCounts={refreshCounts} requests={requests} refreshRequests={refreshRequests} user={user} team={team} taskId={routeId} go={go} />
          : selected === 'projects' && routeId ? (() => {
            const back = () => go(project ? 'projects/' + project._id : 'projects')
            if (management(user) && (routeId === 'new' || (project && routeMode === 'edit'))) {
              const props = { record: project, team, user, data: workspace, close: back,
                save: values => persist(values, false, { section: 'projects', record: project }) }
              return project && !project.workflow?.length ? <RecordForm section="projects" inline {...props} /> : <ProjectForm {...props} />
            }
            return project ? <RecordDetail key={project._id} section="projects" record={project} data={workspace} team={team}
              user={user} reload={load} close={() => go('projects')} edit={() => go('projects/' + project._id + '/edit')}
              change={values => persist(values, true, { section: 'projects', record: project })} />
              : <p role="status">Project unavailable. <button className="text-button" onClick={() => go('projects')}>Back to projects</button></p>
          })()
          : selected === 'purchases' ? <Purchases items={workspace.purchases} team={team} user={user}
            add={() => add('purchases')} open={record => open('purchases', record)} reload={load} />
          : selected === 'campaigns' ? <Campaigns open={open} entries={workspace} user={user} planId={routeId} returnMonth={routeMode} go={go} />
          : selected === 'accounts-analytics' ? <AccountsAnalytics data={workspace} routeMonth={routeId} go={go} open={open} refreshKey={refreshKey} />
          : selected === 'accounts' ? <Accounts data={workspace} add={add} open={open} go={go} />
          : selected === 'clients' ? <Clients user={user} team={team} id={routeId} tab={routeMode} go={go} reload={load} />
          : selected === 'social' ? <SocialAccounts user={user} />
          : selected === 'client-invoices' ? <ClientInvoices user={user} />
          : selected === 'billing-settings' ? <BillingSettings />
          : selected === 'my-expenses' ? <MyExpenses items={workspace.myExpenses || []} add={() => add('expenses')} />
          : selected === 'team' ? <Team team={team} user={user} go={go} />
          : selected === 'people' ? <People user={user} tab={routeId} go={go} refreshTeam={refresh} />
            : selected === 'alerts' ? <Alerts alerts={alerts} alertsError={alertsError} user={user} team={team} refresh={refreshAlerts} focus={alertFocus} />
            : <>{selected === 'projects' && management(user) && <TransferRequests type="project" go={go} changed={async () => { await Promise.all([load(), refreshCounts()]) }} />}<RecordsView key={page} section={selected} vendorId={selected === 'bills' ? routeId : undefined} expenseMonth={selected === 'expenses' ? routeId : undefined} setExpenseMonth={month => go('expenses/' + month)} data={workspace} team={team} user={user} add={add} open={open} refreshKey={refreshKey} reload={load} /></>
          : !error && <p role="status">Loading workspace…</p>}
        </ErrorBoundary>
      </main>
    </div>
    {notice && <div className="toast" role="status">{notice}</div>}
    {/* The boards already show new files, so the notice would only cover them. */}
    {!alertNotice && handoffNotice && !['calendar', 'tasks', 'dropbox', 'shoots'].includes(selected) && <div className="toast alert-toast">
      <p role="status"><strong>Files ready for {handoffNotice.stage}</strong><span>{handoffNotice.title} · {handoffNotice.count} {handoffNotice.count === 1 ? 'attachment' : 'attachments'}</span></p>
      <button className="button secondary" onClick={() => { dismissHandoff(handoffNotice); go('projects/' + handoffNotice.projectId); void load() }}>Open project</button>
      <button className="icon-button" aria-label="Dismiss handoff notification" onClick={() => dismissHandoff(handoffNotice)}><X size={17} /></button>
    </div>}
    {alertNotice && <div className="toast alert-toast">
      <p role="status"><strong>Red Alert assigned to you</strong><span>{alertNotice.title}</span></p>
      <button className="button secondary" onClick={() => { setAlertFocus({ id: alertNotice._id }); go('alerts'); dismissAlert() }}>View alert</button>
      <button className="icon-button" aria-label="Dismiss notification" onClick={dismissAlert}><X size={17} /></button>
    </div>}
    {profile && <Profile user={user} onLogout={onLogout} close={() => setProfile(false)} saved={saved => {
      onProfile(saved)
      setTeam(people => people.map(person => person._id === saved._id ? { ...person, ...saved } : person))
      setProfile(false)
      setNotice('Profile updated.')
    }} />}
    {dialog?.mode === 'form' && <RecordForm {...dialog} data={workspace} team={team} close={() => setDialog(null)} save={persist} />}
    {dialog?.mode === 'detail' && React.createElement(dialog.section === 'purchases' ? PurchaseDetail : RecordDetail, {
      ...dialog, data: workspace, team, user,
      viewBills: id => { setDialog(null); go('bills/' + id) },
      addBill: vendor => add('bills', { vendor }),
      close: () => setDialog(null),
      edit: () => setDialog({ ...dialog, mode: 'form' }),
      change: status => persist(typeof status === 'string' ? { status } : status, true)
    })}
  </div>
}
function App() {
  const [user, setUser] = useState(undefined)
  const [error, setError] = useState('')
  const resetUser = useCallback(() => { location.hash = ''; setUser(null) }, [])
  const check = useCallback(() => {
    setError('')
    api('/me').then(setUser).catch(problem => {
      if (problem.status === 401) setUser(null)
      else setError('Could not connect to the workspace. Check that the API is running and retry.')
    })
  }, [])
  useEffect(check, [check])
  if (error) return <main className="standalone"><p role="alert">{error}</p><button className="button primary" onClick={check}>Retry</button></main>
  if (user === undefined) return <main className="standalone" role="status">Loading workspace…</main>
  if (user?.role === 'client') return <ClientPortal user={user} onLogout={resetUser} onProfile={setUser} />
  return user ? <Workspace user={user} onLogout={resetUser} onProfile={setUser} /> : <Auth onLogin={setUser} />
}
class ErrorBoundary extends React.Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      const retry = this.props.onRetry
      if (retry) {
        return <div className="error" role="alert">
          This tab could not be displayed. <button className="button secondary" onClick={() => {
            retry()
            this.setState({ failed: false })
          }}>Retry tab</button>
        </div>
      }
      return <main className="standalone"><p role="alert">The CRM could not display this page.</p>
        <button className="button primary" onClick={() => location.reload()}>Reload</button></main>
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>)
