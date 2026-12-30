import PDFDocument from 'pdfkit'
import { fileURLToPath } from 'node:url'
import { date, number } from '../../shared/accounts-pdf.js'
import { amountInWords, daysBetween, gstStates, invoiceTotals, termsLabel } from '../../shared/client-billing.js'
import { billBalance, billPaid } from '../../shared/workspace.js'

const file = name => fileURLToPath(new URL(name, import.meta.url))
const left = 40, right = 566, top = 51, bottom = 790
const middle = 303, totalsLeft = 336
const line = '#9e9e9e', ink = '#000000', soft = '#333333', shade = '#f2f3f4'
const money = value => 'Rs.' + number(value)

export function streamClientInvoice(response, invoice, client, defaults) {
  render(response, invoice, client, invoice.seller?.name ? invoice.seller : defaults, false)
}
export const streamQuotation = (response, quotation) => render(response, quotation, null, quotation.seller, true)

function render(response, invoice, client, seller, quotation) {
  const billTo = invoice.billTo?.name ? invoice.billTo : { name: client?.title || 'Client', address: '', gstin: '' }
  const totals = invoiceTotals(invoice, seller.gstin)
  const heading = quotation ? 'QUOTATION' : totals.rate ? 'TAX INVOICE' : 'INVOICE'
  const doc = new PDFDocument({ size: 'A4', margins: { top: 0, right: 0, bottom: 0, left: 0 }, bufferPages: true,
    info: { Title: invoice.number, Author: seller.name, Subject: heading } })
  response.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="' + invoice.number.replace(/[^\w.-]+/g, '-') + '.pdf"', 'Cache-Control': 'private, no-store' })
  doc.pipe(response)
  doc.registerFont('body', file('./fonts/ubuntu-latin-400-normal.ttf')).registerFont('bold', file('./fonts/ubuntu-latin-700-normal.ttf')).registerFont('strong', file('./fonts/ubuntu-latin-700-italic.ttf'))

  const text = (value, x, y, width, { font = 'body', size = 8, align = 'left', color = ink, gap = 0 } = {}) => {
    doc.font(font).fontSize(size).fillColor(color).text(String(value), x, y, { width, align, lineGap: gap })
    return doc.y
  }
  const heightOf = (value, width, { font = 'body', size = 8, gap = 0 } = {}) => doc.font(font).fontSize(size).heightOfString(String(value), { width, lineGap: gap })
  const stroke = (x1, y1, x2, y2) => doc.moveTo(x1, y1).lineTo(x2, y2).lineWidth(.7).strokeColor(line).stroke()
  const fill = (x, y, width, height) => doc.rect(x + .5, y, width - 1, height).fill(shade)
  const frame = () => doc.rect(left, top, right - left, bottom - top).lineWidth(.7).strokeColor(line).stroke()
  const newPage = () => { doc.addPage(); frame(); return top }

  frame()
  doc.image(file('./invoice-mark.png'), 61, 68, { width: 86 })
  text(seller.name, 175, 69, 250, { font: 'bold', size: 11.5 })
  const sellerEnd = text([seller.address, seller.gstin && 'GSTIN ' + seller.gstin, seller.email, seller.website].filter(Boolean).join('\n'), 175, 86, 215, { gap: .1 })
  text(heading, 390, 140, 172, { size: 20.5, align: 'right' })
  let y = Math.max(170, sellerEnd + 8)

  stroke(left, y, right, y)
  const facts = quotation ? [['Quotation No.', invoice.number], ['Quotation Date', date(invoice.date)], ['Valid Until', date(invoice.validUntil)]] : [['Invoice No.', invoice.number], ['Invoice Date', date(invoice.invoiceDate)], ['Terms', termsLabel(daysBetween(invoice.invoiceDate, invoice.date))], ['Due Date', date(invoice.date)],
    ...(invoice.poNumber ? [['P.O.#', invoice.poNumber]] : [])]
  facts.forEach(([label, value], index) => {
    text(label, left + 4, y + 2.5 + index * 11, 120, { color: soft })
    text(': ' + value, 171, y + 2.5 + index * 11, 128, { font: 'bold' })
  })
  if (invoice.placeOfSupply) {
    text('Place Of Supply', middle + 4, y + 2.5, 115, { color: soft })
    text(': ' + gstStates[invoice.placeOfSupply] + ' (' + invoice.placeOfSupply + ')', 434, y + 2.5, 128, { font: 'bold' })
  }
  const factsEnd = y + Math.max(52, facts.length * 11 + 8)
  stroke(middle, y, middle, factsEnd)
  y = factsEnd

  fill(left, y, right - left, 12)
  stroke(left, y, right, y); stroke(left, y + 12, right, y + 12)
  text(quotation ? 'Quotation For' : 'Bill To', left + 4, y + 1.5, 200, { font: 'bold' })
  if (invoice.shipTo) text('Ship To', middle + 4, y + 1.5, 200, { font: 'bold' })
  const address = [billTo.address, billTo.gstin && 'GSTIN ' + billTo.gstin].filter(Boolean).join('\n')
  const half = invoice.shipTo ? middle - left - 10 : right - left - 10
  let addressEnd = text(billTo.name, left + 4, y + 16, half, { font: 'bold', size: 8.8 })
  if (address) addressEnd = text(address, left + 4, addressEnd + 1.5, half, { gap: 2 })
  if (invoice.shipTo && address) addressEnd = Math.max(addressEnd, text(address, middle + 4, y + 17, right - middle - 10, { gap: 2 }))
  addressEnd += 8
  if (invoice.shipTo) stroke(middle, y, middle, addressEnd)
  y = addressEnd
  stroke(left, y, right, y)

  if (invoice.subject) {
    text('Subject :', left + 8, y + 8, 300, { color: soft })
    y = text(invoice.subject, left + 8, y + 23, right - left - 16) + 10
    stroke(left, y, right, y)
  }

  // Column edges change with the kind of GST on the invoice.
  const taxes = !totals.rate ? [] : totals.interstate ? [['IGST', 'igst', totals.rate]] : [['CGST', 'cgst', totals.rate / 2], ['SGST', 'sgst', totals.rate / 2]]
  const taxStart = 510 - taxes.length * 95
  const edges = { item: 62, hsn: taxStart - 138, quantity: taxStart - 95, rate: taxStart - 48 }
  const verticals = [edges.item, edges.hsn, edges.quantity, edges.rate, taxStart, ...taxes.flatMap((_, index) => [taxStart + index * 95 + 47, taxStart + (index + 1) * 95])]
  function tableHead(start) {
    fill(left, start, right - left, 27)
    stroke(left, start, right, start); stroke(left, start + 27, right, start + 27)
    const low = start + 16
    text('#', left, low, 22, { font: 'bold', align: 'center' })
    text('Item & Description', edges.item + 5, low, edges.hsn - edges.item - 8, { font: 'bold' })
    text('HSN\n/SAC', edges.hsn + 4, start + 6, 38, { font: 'bold' })
    text('Qty', edges.quantity, low, edges.rate - edges.quantity - 4, { font: 'bold', align: 'right' })
    text('Rate', edges.rate, low, taxStart - edges.rate - 4, { font: 'bold', align: 'right' })
    taxes.forEach(([label], index) => {
      const x = taxStart + index * 95
      text(label, x, start + 3.5, 95, { font: 'bold', align: 'center' })
      stroke(x, start + 14, x + 95, start + 14)
      text('%', x, low, 43, { font: 'bold', align: 'right' })
      text('Amt', x + 47, low, 44, { font: 'bold', align: 'right' })
      stroke(x + 47, start + 14, x + 47, start + 27)
    })
    text('Amount', 510, low, 52, { font: 'bold', align: 'right' })
    for (const x of verticals) if (!taxes.some((_, index) => x === taxStart + index * 95 + 47)) stroke(x, start, x, start + 27)
    return start + 27
  }
  y = tableHead(y)
  totals.lines.forEach((item, index) => {
    const width = edges.hsn - edges.item - 5
    const height = Math.max(30, heightOf(item.description, width, { gap: .5 }) + 12)
    if (y + height > bottom - 6) y = tableHead(newPage())
    const cell = y + 3
    text(index + 1, left, cell, 22, { align: 'center' })
    text(item.description, edges.item + 4, cell, width, { gap: .5 })
    text(item.hsn || '', edges.hsn + 4, cell, 38)
    text(item.quantity.toFixed(2), edges.quantity, cell, edges.rate - edges.quantity - 4, { align: 'right' })
    text(number(item.rate), edges.rate - 6, cell, taxStart - edges.rate + 2, { align: 'right' })
    taxes.forEach(([, key, rate], position) => {
      const x = taxStart + position * 95
      text(rate + '%', x, cell, 43, { align: 'right' })
      text(number(item[key]), x + 45, cell, 46, { align: 'right' })
    })
    text(number(item.amount), 505, cell, 57, { align: 'right' })
    for (const x of verticals) stroke(x, y, x, y + height)
    y += height
    stroke(left, y, right, y)
  })

  const paid = quotation ? 0 : billPaid(invoice)
  const rows = [['Sub Total', number(totals.subTotal)], ...(totals.discount ? [['Discount', '(-) ' + number(totals.discount)]] : []),
    ...taxes.map(([label, key, rate]) => [label + rate + ' (' + rate + '%)', number(totals[key])]), ['Total', money(invoice.amount), 'bold', quotation ? 9 : 8],
    ...(paid ? [['Payment Made', '(-) ' + number(paid)]] : []), ...(quotation ? [] : [['Balance Due', money(billBalance(invoice)), 'bold', 9]])]
  const notes = invoice.notes || ''
  const words = amountInWords(invoice.amount)
  const leftHeight = 28 + heightOf(words, 285, { font: 'strong' }) + (notes ? heightOf(notes, 285, { gap: .3 }) + 24 : 0)
  const rightHeight = rows.length * 12.4 + 80
  if (y + Math.max(leftHeight, rightHeight) > bottom) y = newPage()
  let leftEnd = text('Total In Words', left + 6, y + 12, 285, { color: soft })
  leftEnd = text(words, left + 6, leftEnd, 285, { font: 'strong' })
  if (notes) { leftEnd = text(quotation ? 'Terms and Notes' : 'Notes', left + 6, leftEnd + 11, 285, { color: soft }); text(notes, left + 6, leftEnd, 285, { gap: .3 }) }
  let row = y + 3.5
  for (const [label, value, font = 'body', size = 8] of rows) {
    text(label, totalsLeft, row, 131, { font, size, align: 'right' })
    text(value, 470, row, 90, { font, size, align: 'right' })
    row += 12.4
  }
  const box = row + 3
  stroke(totalsLeft, y, totalsLeft, box + 73)
  stroke(totalsLeft, box, right, box); stroke(totalsLeft, box + 73, right, box + 73)
  text('Authorized Signature', totalsLeft, box + 63, right - totalsLeft, { align: 'center' })

  const pages = doc.bufferedPageRange()
  for (let page = 0; page < pages.count; page++) {
    doc.switchToPage(page)
    text(pages.count > 1 ? page + 1 + ' / ' + pages.count : '1', right - 50, 806, 46, { align: 'right', color: '#777777' })
  }
  doc.end()
}
