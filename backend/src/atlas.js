export function atlasUri() {
  const configured = process.env.MONGODB_URI
  const seeds = process.env.ATLAS_SEED_HOSTS
  if (!configured?.startsWith('mongodb+srv://') || !seeds) return configured
  const uri = new URL(configured)
  const hosts = seeds.split(',').map(value => value.trim())
  if (!hosts.every(host => /^[a-z\d-]+(\.[a-z\d-]+)+:27017$/i.test(host))) {
    throw new Error('ATLAS_SEED_HOSTS must list the Atlas node hostnames with their ports.')
  }
  uri.searchParams.set('tls', 'true')
  if (!uri.searchParams.has('authSource')) uri.searchParams.set('authSource', 'admin')
  const credentials = uri.username ? uri.username + ':' + uri.password + '@' : ''
  return 'mongodb://' + credentials + hosts.join(',') + uri.pathname + uri.search
}
