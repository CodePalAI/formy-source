// Build-time check, run by docker/Dockerfile.api right after `npm ci`. The image
// build fails unless puppeteer resolves the way the PDF runner
// (api/resources/pdf/isolated-browser.cjs) resolves it, through NODE_PATH set to
// FORMY_PDF_NODE_MODULE_PATH, at exactly the version package.json pins, and
// unless the install is root-owned with nothing group- or world-writable.
'use strict'

const fs = require('node:fs')
const path = require('node:path')

const root = '/opt/formy-pdf'
const modules = path.join(root, 'node_modules')

function fail(message) {
  console.error(`formy-pdf check: ${message}`)
  process.exit(1)
}

const want = require(path.join(root, 'package.json')).dependencies.puppeteer
if (!/^\d+\.\d+\.\d+$/.test(want)) fail(`package.json must pin an exact puppeteer version, not "${want}".`)

if (process.env.FORMY_PDF_NODE_MODULE_PATH !== modules) {
  fail(`FORMY_PDF_NODE_MODULE_PATH is "${process.env.FORMY_PDF_NODE_MODULE_PATH}", not ${modules}.`)
}
if (process.env.NODE_PATH !== modules) fail(`run with NODE_PATH=${modules}, as the runner is.`)

// From "/", only NODE_PATH (and Node's global folders) can supply puppeteer,
// as for the runner, which has no node_modules above it.
const entry = require.resolve('puppeteer', { paths: ['/'] })
if (!entry.startsWith(`${modules}/puppeteer/`)) fail(`puppeteer resolves to ${entry}, outside ${modules}.`)

for (const name of ['puppeteer', 'puppeteer-core']) {
  const { version } = require(path.join(modules, name, 'package.json'))
  if (version !== want) fail(`${name} is ${version}, but package.json pins ${want}.`)
}

const puppeteer = require(entry)
if (typeof puppeteer.launch !== 'function' || typeof puppeteer.connect !== 'function') {
  fail('puppeteer loaded without launch() and connect().')
}

const loose = []
const walk = (file) => {
  const stat = fs.lstatSync(file)
  // A symlink's own mode is always 0777 and never consulted; its target is walked on its own.
  const writable = !stat.isSymbolicLink() && (stat.mode & 0o022) !== 0
  if (stat.uid !== 0 || stat.gid !== 0 || writable) loose.push(file)
  if (stat.isDirectory()) for (const child of fs.readdirSync(file)) walk(path.join(file, child))
}
walk(root)
if (loose.length > 0) fail(`not root-owned, or group/world-writable: ${loose.slice(0, 5).join(', ')}`)

console.log(`formy-pdf check: puppeteer ${want} from ${modules}, root-owned.`)
