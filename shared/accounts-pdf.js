const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' })
const rupees = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const number = value => rupees.format(value / 100)
export const currency = value => 'Rs. ' + number(value)
export const date = value => value ? day.format(new Date(value.length === 10 ? value + 'T00:00:00+05:30' : value)) : '-'
export const margin = 20
export const width = 555
export const headerEnd = 143
const bottom = 802
const rule = '#a4a4a4'

export function accountsPdfOptions(title, heading) {
  return {
    size: 'A4', margins: { top: margin + 5, right: margin + 5, bottom: 56, left: margin + 5 }, bufferPages: true,
    info: { Title: title, Author: 'Brands in House', Subject: heading }
  }
}

export function brandAccountsPdf(doc, heading, logo) {
  function frame() {
    doc.save().rect(0, 0, doc.page.width, doc.page.height).fill('#ffffff')
      .rect(margin, 17, width, bottom - 17).lineWidth(.65).strokeColor(rule).stroke().restore()
  }
  frame()
  doc.on('pageAdded', frame)
  doc.image(logo, 31, 35, { fit: [155, 56] })
  doc.fillColor('#161616').font('Helvetica-Bold').fontSize(13).text('Brands in House', 199, 35)
  doc.font('Helvetica').fontSize(8.5).text([
    'R-68 Nehru Enclave, Unnamed Road, Temple, Gomti Nagar',
    'Lucknow, Uttar Pradesh 226010, India',
    'GSTIN 09ABFFB4779F1Z6',
    'brandsinhouse3@gmail.com',
    'www.brandsinhouse.com'
  ].join('\n'), 199, 53, { width: 310, lineGap: 1 })
  doc.font('Helvetica').fontSize(22).text(heading, margin + 6, 113, { width: width - 12, align: 'right' })
  return doc
}

// Each column width is expressed in PDF points and all columns fill the page frame.
export function pdfRow(doc, y, columns, { header = false, bold = false } = {}) {
  doc.fillColor('#161616').font(header || bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
  const height = Math.max(19, ...columns.map(([text, size]) =>
    doc.heightOfString(String(text), { width: size - 10 }) + 10))
  if (header) doc.rect(margin, y, width, height).fill('#f0f0f1')
  let x = margin
  for (const [text, size, align = 'left'] of columns) {
    doc.rect(x, y, size, height).lineWidth(.55).strokeColor(rule).stroke()
    doc.fillColor('#161616').text(String(text), x + 5, y + 5, { width: size - 10, align })
    x += size
  }
  return y + height
}

export function closeAccountsPdf(doc, recordId, now) {
  const pages = doc.bufferedPageRange()
  for (let index = pages.start; index < pages.start + pages.count; index++) {
    doc.switchToPage(index)
    doc.fillColor('#646464').font('Helvetica').fontSize(8)
      .text('Brands in House CRM  |  ' + date(now.toISOString()) + '  |  Record ' + recordId, margin, 811, { lineBreak: false })
    doc.text(String(index + 1) + ' / ' + pages.count, 550, 811, { lineBreak: false })
  }
  doc.end()
}
