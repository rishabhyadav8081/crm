import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { accountsAccess, administrator, must } from './access.js'
import { CampaignPlan, records } from './db.js'
import { readSettings } from './billing-settings.js'
import { streamCampaignPdf } from './campaign-pdf.js'
import { campaignPdfFilename } from '../../shared/campaign-pdf.js'
import { campaignCategories } from '../../shared/campaigns.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const shortText = z.string().trim().max(160)
const money = z.number().int().min(0).max(100_000_000_000)
const planDetails = z.object({
  title: shortText.min(1),
  project: shortText,
  date: z.iso.date().or(z.literal('')),
  notes: z.string().trim().max(2000),
  lines: z.array(z.object({
    resourceId: z.string().regex(/^(?:legacy-\d{1,2}|[a-f\d-]{36})$/).optional(),
    resource: shortText.min(1),
    category: z.enum(campaignCategories),
    quantity: z.number().int().min(1).max(999),
    rate: money,
    actual: money.nullable().optional()
  })).min(1).max(40)
})
const version = z.iso.datetime()
function withResourceIds(details) {
  const lines = details.lines.map(line => ({ ...line, resourceId: line.resourceId || randomUUID() }))
  must(new Set(lines.map(line => line.resourceId)).size === lines.length, 422, 'Campaign resource IDs must be unique.')
  return { ...details, lines }
}

export function mountCampaigns(app) {
  const path = '/api/campaign-plans'
  function requireAccountsAccess(req, _res, next) {
    must(accountsAccess(req.user), 403, 'Accounts access is required.')
    next()
  }
  app.use(path, requireAccountsAccess)
  app.get(path, async (_req, res) => {
    res.json(await CampaignPlan.find().sort({ updatedAt: -1, _id: -1 }).lean())
  })
  app.get(path + '/:id/pdf', async (req, res) => {
    const plan = await CampaignPlan.findById(id.parse(req.params.id)).lean()
    must(plan, 404, 'Campaign plan not found.')
    const { company } = await readSettings()
    res.attachment(campaignPdfFilename(plan))
    streamCampaignPdf(res, plan, company)
  })
  app.post(path, async (req, res) => {
    res.status(201).json(await CampaignPlan.create(withResourceIds(planDetails.parse(req.body))))
  })
  app.patch(path + '/:id', async (req, res) => {
    const { version: updatedAt, ...details } = planDetails.extend({ version }).parse(req.body)
    const saved = await CampaignPlan.findOneAndUpdate(
      { _id: id.parse(req.params.id), updatedAt }, { $set: withResourceIds(details) }, { new: true, runValidators: true }
    )
    must(saved, 409, 'This plan changed. Refresh the list and reopen it.')
    res.json(saved)
  })
  app.delete(path + '/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Only an administrator can delete campaign plans.')
    const { version: updatedAt } = z.object({ version }).parse(req.body)
    const campaignId = id.parse(req.params.id)
    const [expense, bill] = await Promise.all([records.expenses.exists({ campaignId }), records.bills.exists({ campaignId })])
    must(!expense && !bill, 409, 'Remove or reassign this campaign’s linked expenses and bills first.')
    const result = await CampaignPlan.deleteOne({ _id: campaignId, updatedAt })
    must(result.deletedCount, 409, 'This plan changed or was already deleted. Refresh and try again.')
    res.json({ deleted: true })
  })
}
