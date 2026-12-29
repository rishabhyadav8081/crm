import { billBalance, billPaid, billStatus } from '../../shared/workspace.js'
import { resourceAllocations } from '../../shared/campaigns.js'
import { closeAccountsPdf, currency, date, headerEnd, margin, number, pdfRow, width } from '../../shared/accounts-pdf.js'
import { openAccountsPdf } from './accounts-pdf.js'

const calendarKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })

export function streamInvoice(response, bill, vendor, now = new Date()) {
  const doc = openAccountsPdf(response, 'Vendor bill ' + bill.title, 'VENDOR BILL')
  let y = headerEnd
  y = pdfRow(doc, y, [['Bill reference: ' + bill.title, 278], ['Status: ' + billStatus(bill, calendarKey.format(now)), 277]])
  y = pdfRow(doc, y, [['Invoice date: ' + date(bill.invoiceDate), 278], ['Due date: ' + date(bill.date), 277]])
  y = pdfRow(doc, y, [['Supplier', width]], { header: true })
  y = pdfRow(doc, y, [[
    [vendor?.title || 'Vendor details unavailable', vendor?.address, vendor?.contact, vendor?.email,
      vendor?.phone, vendor?.gstin && 'GSTIN ' + vendor.gstin].filter(Boolean).join('\n'), width
  ]])
  y = pdfRow(doc, y, [['Subject: ' + bill.title, width]])
  const items = resourceAllocations(bill)
  const rows = items.length ? items : [{ resource: bill.title, quantity: 1, amount: bill.amount }]
  const headings = [['#', 25], ['Item & description', 300], ['Qty', 55, 'right'], ['Rate', 80, 'right'], ['Amount', 95, 'right']]
  y = pdfRow(doc, y, headings, { header: true })
  rows.forEach((item, index) => {
    if (y > 700) { doc.addPage(); y = pdfRow(doc, margin + 5, headings, { header: true }) }
    const rate = item.amount / item.quantity
    y = pdfRow(doc, y, [[index + 1, 25], [item.resource, 300], [item.quantity, 55, 'right'],
      [Number.isInteger(rate) ? number(rate) : '-', 80, 'right'], [number(item.amount), 95, 'right']])
  })
  y = invoiceTotals(doc, y, bill)
  closeAccountsPdf(doc, bill._id, now)
}

function invoiceTotals(doc, start, bill) {
  let y = start
  if (y > 662) { doc.addPage(); y = margin + 5 }
  y = pdfRow(doc, y, [['Total', 380, 'right'], [currency(bill.amount), 175, 'right']], { bold: true })
  y = pdfRow(doc, y, [['Payments recorded', 380, 'right'], [currency(billPaid(bill)), 175, 'right']])
  y = pdfRow(doc, y, [['Balance due', 380, 'right'], [currency(billBalance(bill)), 175, 'right']], { bold: true })
  if (bill.notes) {
    doc.fillColor('#161616').font('Helvetica-Bold').fontSize(9).text('Notes', margin + 5, y + 12)
    doc.font('Helvetica').text(bill.notes, margin + 5, doc.y + 3, { width: width - 10 })
  }
  return y
}

// What a client owes Brands in House. Clients download this from their portal.
export function streamClientInvoice(response, invoice, client, now = new Date()) {
  const doc = openAccountsPdf(response, 'Bill ' + invoice.number, 'BILL')
  let y = headerEnd
  y = pdfRow(doc, y, [['Bill number: ' + invoice.number, 278], ['Status: ' + billStatus(invoice, calendarKey.format(now)), 277]])
  y = pdfRow(doc, y, [['Bill date: ' + date(invoice.invoiceDate), 278], ['Due date: ' + date(invoice.date), 277]])
  y = pdfRow(doc, y, [['Bill to', width]], { header: true })
  y = pdfRow(doc, y, [[[client?.title || 'Client', client?.contact, client?.email, client?.phone].filter(Boolean).join('\n'), width]])
  y = pdfRow(doc, y, [['Description', 380], ['Amount', 175, 'right']], { header: true })
  y = pdfRow(doc, y, [[invoice.title, 380], [number(invoice.amount), 175, 'right']])
  invoiceTotals(doc, y, invoice)
  closeAccountsPdf(doc, invoice._id, now)
}
