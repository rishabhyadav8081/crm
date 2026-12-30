import assert from 'node:assert/strict'
import test from 'node:test'
import { addDays, amountInWords, gstinPattern, invoiceTotals, nextNumber, projectTotals, subjectFor } from './client-billing.js'

const seller = '09AAAAA0000A1Z5'
const item = (rate, quantity = 1) => ({ description: 'Retainer', hsn: '998361', quantity, rate })
test('Discount is taken off before GST', () => {
  const result = invoiceTotals({ items: [item(7_200_000)], discount: 700_000, taxRate: 18, placeOfSupply: '09' }, seller)
  assert.deepEqual([result.cgst, result.sgst, result.igst, result.total], [585_000, 585_000, 0, 7_670_000])
})
test('Another state is charged IGST', () => {
  const result = invoiceTotals({ items: [item(100_000)], taxRate: 18, placeOfSupply: '07' }, seller)
  assert.deepEqual([result.cgst, result.igst, result.total], [0, 18_000, 118_000])
})
test('Shares of a discount add up over several lines', () => {
  const result = invoiceTotals({ items: [item(100, 1), item(100), item(100)], discount: 100, taxRate: 0 }, seller)
  assert.equal(result.total, 200)
})
test('A bill saved without GST details keeps its amount', () => {
  assert.equal(invoiceTotals({ title: 'Old bill', amount: 5000 }, seller).total, 5000)
})
test('Numbers, dates and words follow the invoice format', () => {
  assert.equal(nextNumber(['INV-000027', 'INV-000030', 'OLD-99']), 'INV-000031')
  assert.equal(nextNumber([]), 'INV-000001')
  assert.equal(addDays('2026-12-11', 30), '2027-01-10')
  assert.equal(subjectFor('previous', '2026-12-01'), 'Invoicing for the month of Nov 26')
  assert.equal(subjectFor('previous', '2027-01-31'), 'Invoicing for the month of Dec 26')
  assert.equal(amountInWords(7_670_000), 'Indian Rupee Seventy-Six Thousand Seven Hundred Only')
  assert.equal(amountInWords(1_234_567_850), 'Indian Rupee One Crore Twenty-Three Lakh Forty-Five Thousand Six Hundred Seventy-Eight and Fifty Paise Only')
  assert.ok(gstinPattern.test(seller))
})
test('Project totals add up its own invoices and open quotations', () => {
  const invoice = (project, amount, paid) => ({ project, amount, payments: paid ? [{ amount: paid }] : [] })
  const quotation = (status, amount, more) => ({ project: 'a', status, amount, validUntil: '2027-01-10', ...more })
  const totals = projectTotals({ _id: 'a' }, [invoice('a', 500, 200), invoice('a', 300), invoice('b', 900)],
    [quotation('Sent', 70), quotation('Accepted', 30), quotation('Declined', 5), quotation('Accepted', 7, { invoice: 'x' }), quotation('Sent', 9, { validUntil: '2026-12-01' })], '2027-01-01')
  assert.deepEqual([totals.billed, totals.paid, totals.due, totals.quoted], [800, 200, 600, 100])
})
