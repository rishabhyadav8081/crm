import { campaignEstimate } from './campaigns.js'
import { closeAccountsPdf, currency, date, headerEnd, margin, number, pdfRow, width } from './accounts-pdf.js'

export const campaignPdfHeading = 'CAMPAIGN PLAN'
export const campaignPdfTitle = plan => 'Campaign plan - ' + plan.title
export function campaignPdfFilename(plan) {
  const name = plan.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 70).replace(/^-|-$/g, '')
  return 'campaign-plan-' + (name || plan._id) + '.pdf'
}

export function renderCampaignPdf(doc, plan, now = new Date()) {
  let y = headerEnd
  y = pdfRow(doc, y, [['Campaign: ' + plan.title, 345], ['Date: ' + date(plan.date), 210]])
  if (plan.project) y = pdfRow(doc, y, [['Project / client: ' + plan.project, width]])
  const headings = [['#', 25], ['Resource', 180], ['Category', 120], ['Qty', 45, 'right'], ['Rate', 85, 'right'], ['Estimate', 100, 'right']]
  y = pdfRow(doc, y, headings, { header: true })
  plan.lines.forEach((line, index) => {
    if (y > 715) { doc.addPage(); y = pdfRow(doc, margin + 5, headings, { header: true }) }
    y = pdfRow(doc, y, [[index + 1, 25], [line.resource, 180], [line.category, 120], [line.quantity, 45, 'right'],
      [number(line.rate), 85, 'right'], [number(line.quantity * line.rate), 100, 'right']])
  })
  if (y > 748) { doc.addPage(); y = margin + 5 }
  y = pdfRow(doc, y, [['Estimated total', 370, 'right'], [currency(campaignEstimate(plan.lines)), 185, 'right']], { bold: true })
  if (plan.notes) {
    doc.fillColor('#161616').font('Helvetica-Bold').fontSize(9).text('Notes', margin + 5, y + 12)
    doc.font('Helvetica').text(plan.notes, margin + 5, doc.y + 3, { width: width - 10 })
  }
  closeAccountsPdf(doc, plan._id, now)
}
