import { BSON } from 'mongodb'
import { sections } from '../../shared/workspace.js'

const collections = ['users', 'budgets', 'alerts', 'tasks', 'workflowtemplates', 'campaignplans', ...Object.keys(sections)]
const uniqueKeys = { users: 'email', budgets: 'month' }
const sortDocument = document => Object.fromEntries(Object.entries(document).sort(([a], [b]) => a.localeCompare(b)))
const sameDocument = (a, b) => BSON.EJSON.stringify(sortDocument(a), { relaxed: false }) === BSON.EJSON.stringify(sortDocument(b), { relaxed: false })

export async function copyCrm(source, target) {
  const plans = []
  // Check every collection before writing. Existing records with different data are conflicts.
  for (const name of collections) {
    const pending = []
    const destination = target.collection(name)
    for await (const record of source.collection(name).find()) {
      const existing = await destination.findOne({ _id: record._id })
      if (existing) {
        if (!sameDocument(existing, record)) throw new Error('Different record with the same ID in Atlas ' + name + '.')
        continue
      }
      const key = uniqueKeys[name]
      if (key && await destination.findOne({ [key]: record[key] }, { projection: { _id: 1 } })) {
        throw new Error('Duplicate ' + key + ' in Atlas ' + name + '.')
      }
      pending.push(record)
    }
    plans.push({ name, pending })
  }

  for (const { name, pending } of plans) {
    if (pending.length) await target.collection(name).insertMany(pending)
    console.log(name + ': ' + pending.length + ' copied')
  }
}


export async function verifyCrmCopy(source, target) {
  for (const name of collections) {
    let verified = 0
    for await (const record of source.collection(name).find()) {
      const copy = await target.collection(name).findOne({ _id: record._id })
      if (!copy || !sameDocument(record, copy)) throw new Error('Could not verify the Atlas copy of ' + name + '.')
      verified++
    }
    console.log(name + ': ' + verified + ' local records verified in Atlas')
  }
}
