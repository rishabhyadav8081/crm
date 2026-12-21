// Hostinger application entry. Environment variables are supplied by hPanel.
process.env.NODE_ENV = 'production'
process.env.HOST = '0.0.0.0'
process.env.APP_ORIGIN ||= 'https://work.brandsinhouse.com'
process.env.TRUST_PROXY ||= '1'
// LiteSpeed loads the entry using require(); keep top-level await out of this file.
import('./backend/src/index.js').catch(error => {
  console.error('CRM failed to load:', error.message)
  process.exitCode = 1
})
