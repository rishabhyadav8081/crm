import PDFDocument from 'pdfkit'
import { fileURLToPath } from 'node:url'
import { accountsPdfOptions, brandAccountsPdf } from '../../shared/accounts-pdf.js'

const logo = fileURLToPath(new URL('./invoice-logo.png', import.meta.url))

export function openAccountsPdf(response, title, heading, company) {
  const doc = new PDFDocument(accountsPdfOptions(title, heading))
  doc.pipe(response)
  return brandAccountsPdf(doc, heading, logo, company)
}
