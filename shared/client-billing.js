import { billBalance, billPaid } from './workspace.js'

// GST invoice rules shared by the form, the server and the PDF. Money is in paise.
export const gstStates = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram',
  16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh',
  24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala',
  33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh'
}
export const stateCodes = Object.keys(gstStates).sort()
export const gstinPattern = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/
export const gstRates = [0, 5, 12, 18, 28, 40]
export const paymentTerms = [0, 7, 15, 30, 45, 60]
export const termsLabel = days => days === 0 ? 'Due on Receipt' : 'Net ' + days
export const subjects = { none: 'No subject', previous: 'Invoicing for the previous month', current: 'Invoicing for the same month' }

const utc = value => new Date(value + 'T00:00:00Z')
export function addDays(date, days) {
  const value = utc(date)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86_400_000)
export function subjectFor(kind, invoiceDate) {
  if (!kind || kind === 'none') return ''
  const value = utc(invoiceDate.slice(0, 7) + '-01')
  if (kind === 'previous') value.setUTCMonth(value.getUTCMonth() - 1)
  return 'Invoicing for the month of ' + new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(value) + ' ' + String(value.getUTCFullYear()).slice(2)
}

// Bills saved before GST details existed have only a title and an amount.
export const invoiceItems = invoice => invoice.items?.length ? invoice.items : [{ description: invoice.title, hsn: '', quantity: 1, rate: invoice.amount }]

export function invoiceTotals(invoice, sellerGstin = '') {
  const items = invoiceItems(invoice)
  const amounts = items.map(item => Math.round(item.quantity * item.rate))
  const subTotal = amounts.reduce((total, value) => total + value, 0)
  const discount = invoice.discount || 0
  const rate = invoice.taxRate || 0
  // Sales to another state carry one IGST amount instead of CGST and SGST.
  const interstate = Boolean(invoice.placeOfSupply && sellerGstin && invoice.placeOfSupply !== sellerGstin.slice(0, 2))
  let discounted = 0
  const lines = items.map((item, index) => {
    // The last line takes what is left, so the shares always add up to the discount.
    const share = index === items.length - 1 ? discount - discounted : subTotal ? Math.round(discount * amounts[index] / subTotal) : 0
    discounted += share
    const taxable = amounts[index] - share
    const half = interstate ? 0 : Math.round(taxable * rate / 200)
    return { ...item, amount: amounts[index], cgst: half, sgst: half, igst: interstate ? Math.round(taxable * rate / 100) : 0 }
  })
  const sum = key => lines.reduce((total, line) => total + line[key], 0)
  const cgst = sum('cgst'), sgst = sum('sgst'), igst = sum('igst')
  return { lines, subTotal, discount, rate, interstate, cgst, sgst, igst, total: subTotal - discount + cgst + sgst + igst }
}

// Accepted quotations become invoices. An unanswered one expires after its last valid day.
export const quotationStatuses = ['Draft', 'Sent', 'Accepted', 'Declined']
export const quotationStatus = (quotation, today) => quotation.invoice ? 'Invoiced'
  : ['Draft', 'Sent'].includes(quotation.status) && quotation.validUntil < today ? 'Expired' : quotation.status

export function nextNumber(numbers, prefix = 'INV-') {
  const used = numbers.filter(value => value.startsWith(prefix)).map(value => value.slice(prefix.length)).filter(value => /^\d+$/.test(value)).map(Number)
  return prefix + String(Math.max(0, ...used) + 1).padStart(6, '0')
}

const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const belowHundred = value => value < 20 ? ones[value] : tens[Math.floor(value / 10)] + (value % 10 ? '-' + ones[value % 10] : '')
function words(value) {
  for (const [size, name] of [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']]) {
    if (value >= size) return words(Math.floor(value / size)) + ' ' + name + (value % size ? ' ' + words(value % size) : '')
  }
  return belowHundred(value)
}
export function amountInWords(paise) {
  const rupees = Math.floor(paise / 100), rest = paise % 100
  return 'Indian Rupee ' + (rupees ? words(rupees) : 'Zero') + (rest ? ' and ' + words(rest) + ' Paise' : '') + ' Only'
}

// What a project has cost the client so far. Quoted work counts separately until it is invoiced.
export function projectTotals(project, invoices, quotations = [], today = '') {
  const own = invoices.filter(invoice => invoice.project === project._id)
  const quoted = quotations.filter(quotation => quotation.project === project._id && ['Draft', 'Sent', 'Accepted'].includes(quotationStatus(quotation, today)))
  const sum = (list, value) => list.reduce((total, item) => total + value(item), 0)
  return { invoices: own, billed: sum(own, invoice => invoice.amount), paid: sum(own, billPaid), due: sum(own, billBalance), quoted: sum(quoted, quotation => quotation.amount) }
}
