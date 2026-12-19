import { once } from 'node:events'
import { createServer } from 'node:net'
import { MongoClient } from 'mongodb'
import { atlasUri } from './atlas.js'
import { copyCrm, verifyCrmCopy } from './copy-crm.js'

const sourceUri = process.env.LOCAL_MONGODB_URI || 'mongodb://127.0.0.1:27017/bih_crm_local'
const requireStopped = process.argv.includes('--require-stopped')
const targetUri = atlasUri()

async function checkCrmStopped() {
  const port = Number(process.env.PORT || 3000)
  const server = createServer()
  server.listen(port, process.env.HOST || '127.0.0.1')
  try {
    await once(server, 'listening')
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  } catch (error) {
    if (error.code === 'EADDRINUSE') throw new Error('Stop the CRM on port ' + port + ' before switching databases.')
    throw error
  }
}

try {
  if (requireStopped) await checkCrmStopped()
  if (!targetUri || targetUri === sourceUri) throw new Error('Configure a separate Atlas destination in backend/.env.')
  const source = new MongoClient(sourceUri, { serverSelectionTimeoutMS: 5000 })
  const target = new MongoClient(targetUri, { serverSelectionTimeoutMS: 8000 })
  try {
    await Promise.all([source.connect(), target.connect()])
    if (target.db().databaseName !== 'bih_crm') throw new Error('Expected the Atlas database bih_crm.')
    await copyCrm(source.db(), target.db())
    await verifyCrmCopy(source.db(), target.db())
    console.log('Atlas migration verified.')
  } finally {
    await Promise.allSettled([source.close(), target.close()])
  }
} catch (error) {
  console.error('Atlas migration blocked:', error.code || error.name, error.message)
  process.exitCode = 1
}
