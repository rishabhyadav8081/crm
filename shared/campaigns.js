export const campaignCategories = [
  'Crew', 'Models & talent', 'Equipment', 'Location & permits', 'Travel & transport',
  'Accommodation', 'Meals & catering', 'Wardrobe & makeup', 'Props & set',
  'Post-production', 'Contingency', 'Miscellaneous'
]

export const shootChecklist = [
  ['Camera operator', 'Crew'], ['Model fees', 'Models & talent'], ['Camera, lighting & sound rental', 'Equipment'],
  ['Location hire & permits', 'Location & permits'], ['Local transport', 'Travel & transport'],
  ['Accommodation', 'Accommodation'], ['Meals & water', 'Meals & catering'],
  ['Wardrobe & makeup', 'Wardrobe & makeup'], ['Props & set supplies', 'Props & set'],
  ['Editing & colour grading', 'Post-production'], ['Contingency', 'Contingency'], ['Miscellaneous', 'Miscellaneous']
]

const categoryRules = [
  ['Contingency', /\b(contingency|buffer|reserve)\b/],
  ['Accommodation', /\b(accom?modation|accomodation|hotel|lodging|guesthouse|resort|homestay|room stay)\b/],
  ['Meals & catering', /\b(food|meal[s]?|catering|breakfast|lunch|dinner|snacks?|water|refreshments?)\b/],
  ['Travel & transport', /\b(travel|transport|cab|taxi|fuel|flight|train|parking|tolls?|driver|vehicle)\b/],
  ['Location & permits', /\b(location|permits?|venue|studio hire|studio rental)\b/],
  ['Wardrobe & makeup', /\b(wardrobe|make[ -]?up|costumes?|stylist|hair)\b/],
  ['Props & set', /\b(props?|set design|set supplies|decor|backdrop)\b/],
  ['Post-production', /\b(edit\w*|post[ -]production|retouch\w*|colou?r grading|vfx|sound mix\w*)\b/],
  ['Crew', /\b(camera[ -]?(?:man|men|person|operator)|cinematographer|photographer|videographer|crew|director|production assistant|lighting technician|sound recordist)\b/],
  ['Equipment', /\b(cameras?|drones?|lighting|tripods?|lenses?|equipment|microphones?|gimbals?|sound rental)\b/],
  ['Models & talent', /\b(models?|actors?|actresses|actress|talent|performers?|hosts?|voice[ -]?over)\b/]
]

export function campaignCategoryFor(resource) {
  const name = resource.trim().toLowerCase().replace(/\s+/g, ' ')
  return shootChecklist.find(([label]) => label.toLowerCase() === name)?.[1]
    ?? categoryRules.find(([, pattern]) => pattern.test(name))?.[0] ?? 'Miscellaneous'
}

export function campaignEstimate(lines) {
  return lines.reduce((total, line) => total + line.quantity * line.rate, 0)
}

export const campaignResourceId = (line, index) => line.resourceId || 'legacy-' + index

export function resourceAllocations(entry) {
  if (entry.campaignAllocations?.length) return entry.campaignAllocations
  return entry.campaignResourceId ? [{ resourceId: entry.campaignResourceId, resource: entry.campaignResource,
    quantity: entry.campaignQuantity, amount: entry.amount }] : []
}

export function campaignUsage(plan, expenses, bills) {
  const usage = new Map(plan.lines.map((line, index) => [campaignResourceId(line, index),
    { ...line, id: campaignResourceId(line, index), used: 0, cost: 0 }]))
  for (const entry of [...expenses, ...bills]) {
    if (entry.campaignId !== plan._id) continue
    for (const allocation of resourceAllocations(entry)) {
      const { resourceId, resource, quantity, amount } = allocation
      if (!usage.has(resourceId)) {
        usage.set(resourceId, { id: resourceId, resource, quantity: 0, rate: 0, used: 0, cost: 0, removed: true })
      }
      const line = usage.get(resourceId)
      line.used += quantity
      line.cost += amount
    }
  }
  return [...usage.values()]
}

// Keep historical line totals exact when their implied unit cost rounds to a paise.
export function allocationLineAmount(quantity, unitCost, saved) {
  if (saved && quantity === saved.quantity && unitCost === Math.round(saved.amount / saved.quantity)) {
    return saved.amount
  }
  return quantity * unitCost
}
