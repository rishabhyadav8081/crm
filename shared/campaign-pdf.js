import { campaignEstimate } from './campaigns.js'
import { accent, border, closeAccountsPdf, currency, date, ink, margin, muted, width } from './accounts-pdf.js'

const columns = [
  ['Resource', 163, 'left'], ['Category', 105, 'left'], ['Qty', 36, 'right'],
  ['Rate (INR)', 95, 'right'], ['Estimate (INR)', 100, 'right']
]
const money = value => currency(value).slice(4)

export const campaignPdfHeading = 'CAMPAIGN PLAN'
export const campaignPdfTitle = plan => 'Campaign plan - ' + plan.title
export function campaignPdfFilename(plan) {
  const name = plan.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 70).replace(/^-|-$/g, '')
  return 'campaign-plan-' + (name || plan._id) + '.pdf'
}

export function renderCampaignPdf(doc, plan, now = new Date()) {

  doc.fillColor(accent).font('Helvetica-Bold').fontSize(9).text('CAMPAIGN COST ESTIMATE', margin, 140)
  doc.fillColor(ink).fontSize(23).text(plan.title, margin, 156, { width })
  doc.moveDown(0.4).fillColor(muted).font('Helvetica').fontSize(11)
  if (plan.project) doc.text('Project / client: ' + plan.project, { width })
  doc.text('Campaign date: ' + (plan.date ? date(plan.date) : 'To be scheduled'), { width })
  doc.text('Resources: ' + plan.lines.length, { width })
  let y = doc.y + 19

  function tableHeader() {
    doc.rect(margin, y, width, 26).fill(accent)
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9)
    let x = margin
    for (const [label, size, align] of columns) {
      doc.text(label, x + 8, y + 8, { width: size - 16, align })
      x += size
    }
    y += 26
  }

  tableHeader()
  for (const [index, line] of plan.lines.entries()) {
    const cells = [line.resource, line.category, String(line.quantity), money(line.rate), money(line.quantity * line.rate)]
    doc.font('Helvetica').fontSize(10)
    const height = Math.max(28, ...cells.map((cell, cellIndex) =>
      doc.heightOfString(cell, { width: columns[cellIndex][1] - 16 }) + 16))
    if (y + height > doc.page.maxY()) {
      doc.addPage()
      y = margin
      tableHeader()
    }
    doc.rect(margin, y, width, height).fill(index % 2 ? '#ffffff' : '#faf6f3')
    doc.fillColor(ink).font('Helvetica').fontSize(10)
    let x = margin
    for (const [cellIndex, cell] of cells.entries()) {
      const [, size, align] = columns[cellIndex]
      doc.text(cell, x + 8, y + 8, { width: size - 16, align })
      x += size
    }
    y += height
    doc.moveTo(margin, y).lineTo(margin + width, y).strokeColor(border).stroke()
  }

  if (y + 40 > doc.page.maxY()) {
    doc.addPage()
    y = margin
  }
  doc.rect(margin, y, width, 36).fill('#f8eee9')
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(12)
    .text('Estimated total', margin + 8, y + 11, { width: 240 })
    .text(currency(campaignEstimate(plan.lines)), 305, y + 11, { width: 234, align: 'right' })

  if (plan.notes) {
    y += 54
    if (y + 32 > doc.page.maxY()) {
      doc.addPage()
      y = margin
    }
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(9).text('CAMPAIGN NOTES', margin, y)
    doc.fillColor(ink).font('Helvetica').fontSize(11).text(plan.notes, margin, y + 16, { width })
  }
  closeAccountsPdf(doc, plan._id, now)
}
