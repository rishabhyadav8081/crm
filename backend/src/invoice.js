import { billBalance, billPaid, billStatus } from '../../shared/workspace.js'
import { accent, border, closeAccountsPdf, currency, date, ink, margin, width } from '../../shared/accounts-pdf.js'
import { openAccountsPdf } from './accounts-pdf.js'

const calendarKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })

export function streamInvoice(response, bill, vendor, now = new Date()) {
  const doc = openAccountsPdf(response, 'Vendor invoice ' + bill.title, 'VENDOR INVOICE')

  function caption(label, x, y) {
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(9).text(label, x, y)
  }
  function value(text, x, y, lineWidth) {
    doc.fillColor(ink).font('Helvetica').fontSize(11).text(text, x, y, { width: lineWidth })
    return doc.y
  }
  caption('VENDOR', margin, 140)
  caption('INVOICE DETAILS', 320, 140)
  const supplier = [vendor?.title || 'Vendor details unavailable', vendor?.contact, vendor?.email, vendor?.phone,
    vendor?.gstin && 'GSTIN ' + vendor.gstin, vendor?.address].filter(Boolean).join('\n')
  const rightEnd = value([
    'Reference: ' + bill.title, 'Invoice date: ' + date(bill.invoiceDate), 'Due date: ' + date(bill.date),
    'Status: ' + billStatus(bill, calendarKey.format(now))
  ].join('\n'), 320, 158, 227)

  const leftEnd = value(supplier, margin, 158, 242)
  let y = Math.max(leftEnd, rightEnd) + 26
  if (y + 112 > doc.page.maxY()) {
    doc.addPage()
    y = margin
  }
  doc.rect(margin, y, width, 28).fill(accent)
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10)
    .text('AMOUNTS', margin + 12, y + 9, { lineBreak: false })
  for (const [label, total] of [
    ['Invoice total', bill.amount], ['Payments recorded', billPaid(bill)], ['Outstanding balance', billBalance(bill)]
  ]) {
    y += 28
    doc.rect(margin, y, width, 28).fill(label === 'Outstanding balance' ? '#f8eee9' : '#fcfaf9')
    doc.fillColor(ink).font('Helvetica-Bold').fontSize(11).text(label, margin + 12, y + 8, { width: 270 })
    doc.text(currency(total), 331, y + 8, { width: 204, align: 'right' })
  }
  y += 52
  if (bill.paidOn) y = value('Paid date: ' + date(bill.paidOn), margin, y, width) + 18
  if (bill.notes) {
    caption('INVOICE NOTES', margin, y)
    value(bill.notes, margin, y + 16, width)
  }

  closeAccountsPdf(doc, bill._id, now)
}
