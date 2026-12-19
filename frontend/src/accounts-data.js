import { campaignEstimate } from '../../shared/campaigns.js'
import { dateKey } from './ui.jsx'

export function calendarDate(value) {
  if (!value) return ''
  return value.length === 10 ? value : dateKey(new Date(value))
}

export function vendorPayments(bills) {
  return bills.flatMap(bill => {
    if (bill.payments?.length) return bill.payments.map(payment => ({ ...payment, bill }))
    const date = calendarDate(bill.paidOn)
    return bill.status === 'Paid' && date
      ? [{ _id: bill._id, date, amount: bill.amount, bill }] : []
  })
}

export function shiftMonth(month, offset) {
  const [year, part] = month.split('-').map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, part - 1 + offset, 1)
  return date.toISOString().slice(0, 7)
}

export const accountTypes = {
  expenses: 'Direct expense', payments: 'Vendor payment', bills: 'Vendor bill',
  campaigns: 'Campaign estimate', vendors: 'New vendor'
}

export function accountEntries(data, campaigns) {
  const vendors = new Map(data.vendors.map(vendor => [vendor._id, vendor.title]))
  return [
    ...data.expenses.map(record => ({
      type: 'expenses', record, title: record.title, date: record.date, amount: record.amount,
      detail: [record.category, record.campaign].filter(Boolean).join(' · '), category: record.category || 'Uncategorised'
    })),
    ...vendorPayments(data.bills).map(payment => ({
      type: 'payments', record: payment.bill, id: payment._id, title: payment.bill.title, date: payment.date,
      detail: [vendors.get(payment.bill.vendor), payment.method].filter(Boolean).join(' · '), amount: payment.amount
    })),
    ...data.bills.map(record => ({
      type: 'bills', record, title: record.title, date: record.invoiceDate || calendarDate(record.createdAt),
      detail: vendors.get(record.vendor), amount: record.amount
    })),
    ...campaigns.map(record => ({
      type: 'campaigns', record, title: record.title, date: record.date || calendarDate(record.createdAt),
      detail: record.project, amount: campaignEstimate(record.lines)
    })),
    ...data.vendors.map(record => ({
      type: 'vendors', record, title: record.title, date: calendarDate(record.createdAt), detail: record.category
    }))
  ]
}
