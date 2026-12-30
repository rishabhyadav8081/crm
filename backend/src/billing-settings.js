import { BillingSettings } from './db.js'

// Used until someone saves Billing settings. Bank details are never kept in the code because it is public.
const defaults = {
  company: { name: 'Brands in House', address: 'R-68 Nehru Enclave, Unnamed Road, Temple,\nGomti Nagar\nLucknow Uttar Pradesh 226010\nIndia',
    gstin: '09ABFFB4779F1Z6', email: 'hello@brandsinhouse.com', website: 'https://www.brandsinhouse.com/' }, notes: ''
}
export const readSettings = async () => await BillingSettings.findOne({ key: 'main' }).lean() || defaults
export const saveSettings = (data, session) => BillingSettings.findOneAndUpdate({ key: 'main' }, { $set: data }, { new: true, upsert: true, session })
const quotationNotes = 'This quotation is valid until the date shown above.'
export const publicSettings = settings => ({ company: settings.company, notes: settings.notes, quotationNotes: settings.quotationNotes ?? quotationNotes })
