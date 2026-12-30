import { campaignPdfHeading, campaignPdfTitle, renderCampaignPdf } from '../../shared/campaign-pdf.js'
import { openAccountsPdf } from './accounts-pdf.js'

export function streamCampaignPdf(response, plan, company, now = new Date()) {
  renderCampaignPdf(openAccountsPdf(response, campaignPdfTitle(plan), campaignPdfHeading, company), plan, now)
}
