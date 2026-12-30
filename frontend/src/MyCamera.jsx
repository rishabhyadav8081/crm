import React, { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Clock3, FileText, MapPin, Wallet } from 'lucide-react'
import { CameraFiles } from './CameraFiles.jsx'
import { hours, ShootMonth, shiftMonth } from './Shoots.jsx'
import { amount, api, Badge, Dialog, Empty, formatDate, MoneyInput, MonthPicker, paise, today } from './ui.jsx'
import './work.css'

function Withdraw({ available, close, saved }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const value = paise(new FormData(event.currentTarget).get('amount'))
    setWorking(true); setError('')
    try { await saved(await api('/camera/payouts', 'POST', { amount: value })) } catch (problem) { setError(problem.message); setWorking(false) }
  }
  return <Dialog title="Withdraw" close={close} busy={working}><form className="form-grid" onSubmit={submit}>
    <p className="wide">You can withdraw up to <strong>{amount(available)}</strong>.</p>
    <label className="wide">Amount (₹)<MoneyInput name="amount" value={available} max={available} /></label>
    <p className="wide wb-note">A purchase order is made for you. After approval, the accounts team pays it.</p>
    {error && <p className="error wide" role="alert">{error}</p>}
    <div className="dialog-actions wide"><button type="button" className="button secondary" disabled={working} onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Sending…' : 'Request payment'}</button></div></form></Dialog>
}

// Everything a camera person sees: when and where to shoot, their files, and their money.
export function MyCamera({ user, view }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [selected, setSelected] = useState(null)
  const [withdrawing, setWithdrawing] = useState(false)
  const load = useCallback(() => api('/camera/me').then(value => { setData(value); setError('') }).catch(problem => setError(problem.message)), [])
  useEffect(() => { void load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load) }, [load])
  if (!data) return error ? <p className="error" role="alert">{error} <button type="button" className="text-button" onClick={load}>Retry</button></p> : <p role="status">Loading…</p>
  if (view === 'camera-files') return <><div className="page-head"><div><h1>Drop box</h1><p>Make a folder for each part of a shoot, name it, and drop the files in.</p></div></div><CameraFiles user={user} shoots={[...data.shoots].reverse().slice(0, 60)} /></>
  if (view === 'camera-money') {
    const { money } = data
    return <><div className="page-head"><div><h1>My payments</h1><p>What you earned, what you received and what is still to come.</p></div>
      {money && <button type="button" className="button primary" disabled={money.available <= 0} onClick={() => { setNotice(''); setWithdrawing(true) }}><Wallet size={17} />Withdraw</button>}</div>
      {error && <p className="error" role="alert">{error}</p>}{notice && <p className="team-notice" role="status">{notice}</p>}
      {!money ? <section className="panel"><Empty title="Payments are not set up for you" text="If you are paid per shoot, ask your manager to turn it on." /></section> : <>
        <dl className="wb-numbers"><div><dt>Received this month</dt><dd>{amount(money.receivedThisMonth)}</dd></div><div><dt>Balance to receive</dt><dd>{amount(money.balance)}</dd></div><div><dt>Free to withdraw</dt><dd>{amount(money.available)}</dd></div></dl>
        <section className="panel"><div className="panel-head"><h2>Purchase orders</h2></div>{data.payouts.length ? <ul className="po-list">{data.payouts.map(payout => <li key={payout._id}><div><strong>{formatDate(payout.date)}</strong>{payout.comment && <span>{payout.comment}</span>}</div><strong className="po-amount">{amount(payout.amount)}</strong><a className="text-button" href={'/api/camera/payouts/' + payout._id + '/po.pdf'}><FileText size={15} />{payout.number}</a><Badge status={payout.status} /></li>)}</ul> : <Empty title="No withdrawals yet" />}</section>
        <section className="panel"><div className="panel-head"><h2>Earned from shoots</h2></div>{data.shoots.some(shoot => shoot.amount !== undefined) ? <ul className="po-list">{data.shoots.filter(shoot => shoot.amount !== undefined).reverse().map(shoot => <li key={shoot._id}><div><strong>{shoot.title}</strong><span>{formatDate(shoot.date)}</span></div><strong className="po-amount">{amount(shoot.amount)}</strong></li>)}</ul> : <Empty title="No paid shoots yet" />}</section></>}
      {withdrawing && <Withdraw available={money.available} close={() => setWithdrawing(false)} saved={async ({ number }) => { setWithdrawing(false); setNotice('Purchase order ' + number + ' was sent for approval.'); await load() }} />}</>
  }
  const next = data.shoots.filter(shoot => shoot.status === 'Planned' && shoot.date >= data.today)
  return <><div className="page-head"><div><h1>My shoots</h1><p>Your dates, times and locations.</p></div></div>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="panel"><div className="panel-head"><h2>Next shoots</h2></div>{next.length ? <ul className="sh-next">{next.slice(0, 8).map(shoot => <li key={shoot._id}><span className="sh-date"><b>{Number(shoot.date.slice(-2))}</b>{new Date(shoot.date + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}</span>
      <div><strong>{shoot.title}{shoot.date === data.today && <i className="wb-tag wb-tag-important">Today</i>}</strong><span><Clock3 size={14} aria-hidden="true" />{hours(shoot)}</span>{shoot.location && <span><MapPin size={14} aria-hidden="true" />{shoot.location}</span>}</div></li>)}</ul> : <Empty title="No shoots planned" />}</section>
    <section className="panel cc-panel"><div className="toolbar cc-toolbar"><div className="cc-month"><button type="button" className="icon-button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={19} /></button><MonthPicker label="Shoot month" value={month} onChange={setMonth} /><button type="button" className="icon-button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={19} /></button></div></div>
      <ShootMonth month={month} shoots={data.shoots} day={data.today} open={setSelected} detail={shoot => shoot.location} /></section>
    {selected && <Dialog title={selected.title} status={selected.status} close={() => setSelected(null)}><div className="detail-body"><dl className="sh-facts"><div><dt>When</dt><dd>{formatDate(selected.date)}, {hours(selected)}</dd></div><div><dt>Where</dt><dd>{selected.location || 'Not set'}</dd></div></dl></div></Dialog>}</>
}
