import PDFDocument from 'pdfkit/js/pdfkit.standalone.js'
import { accountsPdfOptions, brandAccountsPdf } from '../../shared/accounts-pdf.js'
import { campaignPdfFilename, campaignPdfHeading, campaignPdfTitle, renderCampaignPdf } from '../../shared/campaign-pdf.js'
import { api } from './ui.jsx'
import logo from '../../backend/src/invoice-logo.png?inline'

export async function downloadCampaignPdf(plan) {
  const { company } = await api('/client-billing/settings')
  const doc = new PDFDocument(accountsPdfOptions(campaignPdfTitle(plan), campaignPdfHeading))
  const chunks = []
  const blob = await new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk))
    doc.on('error', reject)
    doc.on('end', () => resolve(new Blob(chunks, { type: 'application/pdf' })))
    brandAccountsPdf(doc, campaignPdfHeading, logo, company)
    renderCampaignPdf(doc, plan)
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = campaignPdfFilename(plan)
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
