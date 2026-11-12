// Demo data for one template showcase capture, on the worker's own local
// stack (README.md, "Template showcase captures"):
//
// 1. prepareDemo: the template row from the public catalog is upserted into
//    the local database, and the demo account and its workspace are made
//    ready (verified email, tours done, owner and workspace names, a plan).
// 2. seedForm: the signed-in demo account copies the template the way a user
//    does (/forms/create?template=), and a few earlier responses with
//    invented Hebrew data are added so the owner's side is not empty.
//
// Only invented people and example.com addresses: never real customer data.
// The PHP half (seed-demo.php) runs through `php artisan tinker` and refuses
// any stack that is not on 127.0.0.1 or localhost.

import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createFromTemplate } from './scenes.mjs'
import { DEFAULT_SUBMISSIONS, LAYOUT_TYPES, answerFor, customiseForm, formSettings, normalizeLabel, normalizeSeed, partyIndex, resolveField, storedValue } from './steps.mjs'

export { DEFAULT_SUBMISSIONS }

const HERE = dirname(fileURLToPath(import.meta.url))
export const TEMPLATE_SOURCE = 'https://formy.co.il/api/templates/'
const CLIENT_DIR = resolve(HERE, '../..')

// How a client keeps its Hebrew template content: each template has its own
// file, data/templates/content/<slug>.json, localized by
// lib/templates/template-localization.js (client/data/templates/README.md, "The
// template content"). 'files' for a client with them, null for a directory
// without (no client, or one from before the content files).
const CONTENT_LOCALIZER = 'lib/templates/template-localization.js'
export function clientContentKind(clientDir) {
  return existsSync(join(clientDir, CONTENT_LOCALIZER)) ? 'files' : null
}

// The client's own template modules, one set per client directory. They import
// only each other, so they load as they are, outside Vite.
const contentModules = new Map()
function contentModulesOf(clientDir) {
  if (!contentModules.has(clientDir)) {
    const load = (file) => (existsSync(join(clientDir, file)) ? import(pathToFileURL(join(clientDir, file)).href) : Promise.resolve(null))
    contentModules.set(clientDir, Promise.all([
      load(CONTENT_LOCALIZER),
      load('lib/templates/formy-owned.js'),
      load('lib/templates/template-content-aliases.js'),
    ]).then(([localization, owned, aliases]) => ({
      localizeTemplate: localization.localizeTemplate,
      // A client from before owned files (formy-owned.js) has none.
      isFormyOwned: owned?.isFormyOwned || (() => false),
      formyOwnedRecord: owned?.formyOwnedRecord,
      aliases: aliases?.TEMPLATE_CONTENT_ALIASES || {},
    })))
  }
  return contentModules.get(clientDir)
}

const readJsonFile = (file) => {
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file}: ${error.message}`)
  }
}

// One template's content in a client with content files, as the app's registry
// reads it (lib/templates/template-content-registry.js): { kind, he, record, file }.
// - 'owned': the file is the whole template ("origin": "formy"), and `record` the
//   record the app builds from it (formyOwnedRecord, with its cover);
// - 'local': the file has `fallback`, the template's own record, which the page
//   renders when the API does not know the slug;
// - 'overlay': `he` alone, the Hebrew the page merges over the API's record.
// `he` is the slug's own, or that of the slug it is an alias of. Null when the
// client has no content for the slug.
export async function templateContent(slug, { clientDir = CLIENT_DIR } = {}) {
  const lib = await contentModulesOf(clientDir)
  const dir = join(clientDir, 'data/templates')
  const file = join(dir, 'content', `${slug}.json`)
  const own = readJsonFile(file)
  if (lib.isFormyOwned(own)) {
    return { kind: 'owned', he: null, record: lib.formyOwnedRecord(own, readJsonFile(join(dir, 'covers', `${slug}.json`))), file }
  }
  const aliasSource = own?.he ? null : (Object.hasOwn(lib.aliases, slug) ? lib.aliases[slug] : null)
  const aliasFile = aliasSource ? join(dir, 'content', `${aliasSource}.json`) : null
  const he = own?.he || (aliasFile && readJsonFile(aliasFile)?.he) || null
  const record = own?.fallback || null
  if (!he && !record) return null
  return { kind: record ? 'local' : 'overlay', he, record, file: own ? file : aliasFile }
}

// The page's merge (mergeWithFallback, composables/query/useTemplates.js): the
// API's record over the local one, with the local form when the API's has none.
export function mergeWithFallback(template, fallbackTemplate) {
  if (!fallbackTemplate) return template
  if (!template || typeof template !== 'object') return fallbackTemplate
  const merged = { ...fallbackTemplate, ...template }
  const apiStructure = template.structure
  const fallbackStructure = fallbackTemplate.structure
  const apiHasProperties = Array.isArray(apiStructure?.properties) && apiStructure.properties.length > 0
  if (fallbackStructure && (!apiStructure || !apiHasProperties)) {
    merged.structure = {
      ...fallbackStructure,
      ...(apiStructure || {}),
      properties: apiHasProperties ? apiStructure.properties : fallbackStructure.properties,
    }
  }
  return merged
}

const fromNetwork = (row) => /^https?:\/\//.test(row?._source || '')
const withoutMeta = (row) => Object.fromEntries(Object.entries(row).filter(([key]) => !key.startsWith('_')))

// The catalog row of one template: from a URL prefix (`{slug}` is replaced,
// or the slug is appended), a directory of `<slug>.json` files, or one file
// (a row, or a list of rows). The row records where it came from in
// `_source`; this is the row the demo stack's database gets. With
// `clientDir`, a client with content files decides first, as the page does:
// an owned template is its file (the API is not asked), and a template the
// URL does not know (404) is the file's local record. A template with
// neither is an error. Only a row from the network is cached: the files are
// read on every run, so a worker's own fix to them is what gets captured.
export async function loadTemplate(slug, { source = TEMPLATE_SOURCE, cache = null, refresh = false, clientDir = null } = {}) {
  const content = clientDir && clientContentKind(clientDir) === 'files' ? await templateContent(slug, { clientDir }) : null
  const keep = (row) => {
    if (cache) writeFileSync(cache, `${JSON.stringify(row, null, 2)}\n`)
    return row
  }
  if (content?.kind === 'owned') return keep({ ...content.record, _source: content.file })
  if (cache && !refresh && existsSync(cache)) {
    const cached = JSON.parse(readFileSync(cache, 'utf8'))
    if (cached.slug === slug && (!content || fromNetwork(cached))) return cached
  }
  const fromFile = (file) => {
    let data = JSON.parse(readFileSync(file, 'utf8'))
    if (Array.isArray(data)) data = data.find((row) => row?.slug === slug) || null
    return data
  }
  let row
  if (/^https?:\/\//.test(source)) {
    const url = source.includes('{slug}') ? source.replace('{slug}', slug) : `${source.replace(/\/?$/, '/')}${slug}`
    const response = await fetch(url, { headers: { accept: 'application/json' } })
    if (response.ok) {
      row = await response.json()
      if (row?.data?.slug) row = row.data
      if (row) row._source = url
    } else if (response.status === 404 && content?.record) {
      row = { ...content.record, _source: content.file }
    } else {
      throw new Error(`template ${slug}: ${url} answered ${response.status}${response.status === 404 && content ? ` and ${content.file} has no local record ("fallback")` : ''}`)
    }
  } else {
    const file = existsSync(join(source, `${slug}.json`)) ? join(source, `${slug}.json`) : source
    row = fromFile(file)
    if (row) row._source = file
  }
  if (row?.data?.slug) row = { ...row.data, _source: row._source }
  // An API record without fields takes the local record's, as the page does.
  const formOf = (r) => (content?.record && fromNetwork(r) ? mergeWithFallback(r, content.record) : r)
  if (row?.slug !== slug || !formOf(row).structure?.properties?.length) throw new Error(`template ${slug}: the catalog row has no form structure`)
  if (cache) keep(row)
  return formOf(row)
}

// The template as /forms/create?template= copies it into a new form, built by
// the client in `clientDir`, the client/ directory of the checkout whose build
// is captured (the worker's worktree for --check), as useTemplates().detail()
// with `localize` does (fetchTemplateDetail, composables/query/useTemplates.js):
// an owned template is its content file alone, with no API record over it and
// no localization; any other is the API's record over the file's local record
// (or that record alone when the API does not know the slug), localized with
// the template's `he` (lib/templates/template-localization.js). The page's
// field fallbacks are left out: they set catalog metadata and images, never
// the form. `_content` names what it was built from.
export async function localizeTemplate(row, { clientDir = CLIENT_DIR } = {}) {
  if (clientContentKind(clientDir) !== 'files') throw new Error(`localizeTemplate: ${clientDir} has no ${CONTENT_LOCALIZER}: capture from a checkout with the template content files`)
  const lib = await contentModulesOf(clientDir)
  const content = await templateContent(row.slug, { clientDir })
  const meta = { _source: row._source, _localized: clientDir, _content: content?.kind || null }
  if (content?.kind === 'owned') return { ...content.record, ...meta, _source: content.file }
  const resolved = fromNetwork(row) ? mergeWithFallback(withoutMeta(row), content?.record) : (content?.record || withoutMeta(row))
  const localized = lib.localizeTemplate(resolved, content?.he)
  return localized ? { ...localized, ...meta } : { ...resolved, ...meta, _localized: null }
}

// One line on what a localized template was built from, for --check.
export function templateProvenance(template) {
  const from = template._source || '?'
  switch (template._content) {
    case 'owned': return `the owned content file ${from}`
    case 'local': return fromNetwork(template) ? `the API record ${from} over its local record, with its Hebrew content` : `its local record ${from} (the API does not list it), with its Hebrew content`
    case 'overlay': return `the API record ${from} with its Hebrew content`
    default: return template._localized === null ? `${from}, NOT localized: the client has no Hebrew content for it` : from
  }
}

// What a seeded form depends on: a scenes file whose seed changed needs a new
// one, and so does another plan or response count (`extra`).
export function seedKey(def, extra = {}) {
  const seed = def.seed || {}
  return createHash('sha1').update(JSON.stringify({ template: def.template, seed, settings: formSettings(def), ...extra })).digest('hex').slice(0, 12)
}

// Runs seed-demo.php in the stack's API directory and returns its SEED_JSON.
export function runSeedPhp(mode, env, { apiDir, php = process.env.HOW_TO_PHP || 'php' }) {
  const script = join(HERE, 'seed-demo.php')
  const result = spawnSync(php, ['artisan', 'tinker', '--env=codex', `--execute=require '${script.replace(/'/g, "\\'")}';`], {
    cwd: apiDir,
    encoding: 'utf8',
    env: { ...process.env, APP_ENV: 'codex', SEED_MODE: mode, ...env },
    timeout: 240000,
    maxBuffer: 64 * 1024 * 1024,
  })
  const line = String(result.stdout || '').split('\n').find((text) => text.startsWith('SEED_JSON '))
  if (!line) {
    const detail = `${result.stderr || ''}\n${result.stdout || ''}\n${result.error?.message || ''}`.trim()
    throw new Error(`seed-demo.php (${mode}) failed in ${apiDir}:\n${detail.slice(-2000)}`)
  }
  return JSON.parse(line.slice('SEED_JSON '.length))
}

// Pricing on the codex worktree stack: the API reads api/.env.codex on every
// request and `artisan serve` restarts when the file changes. Returns whether
// the file changed. codex-worktree-up.sh rewrites the file, so this is applied
// again on every capture.
export function setStackEnv(apiDir, key, value) {
  const file = join(apiDir, '.env.codex')
  if (!existsSync(file)) return false
  const text = readFileSync(file, 'utf8')
  const line = `${key}=${value}`
  const pattern = new RegExp(`^${key}=.*$`, 'm')
  const current = text.match(pattern)?.[0]
  if (current === line) return false
  writeFileSync(file, current ? text.replace(pattern, line) : `${text.replace(/\n?$/, '\n')}${line}\n`)
  return true
}

export async function waitForApi(api, { timeoutMs = 60000, after = 1500 } = {}) {
  await new Promise((done) => setTimeout(done, after))
  const until = Date.now() + timeoutMs
  let ok = 0
  while (Date.now() < until) {
    const healthy = await fetch(`${api}/content/feature-flags`).then((r) => r.ok).catch(() => false)
    ok = healthy ? ok + 1 : 0
    if (ok >= 2) return
    await new Promise((done) => setTimeout(done, 700))
  }
  throw new Error(`the API at ${api} did not come back after the environment change`)
}

// Step 1: template, account, workspace and plan. `plan` is a public plan
// (record.mjs derives it: steps.mjs requiredPlan); the workspace must resolve
// to exactly that tier, or this throws. `pricing`:
//   auto (default) turns pricing on when there is a plan, so the account is
//        really on that plan; otherwise leaves the stack as it is
//   on | off forces it; keep never touches the stack's environment.
export async function prepareDemo({ def, api, apiDir, clientDir = null, outDir, email, password, plan, pricing = 'auto', reset = true, templateSource, refreshTemplate = false, php, log = console.log }) {
  const seed = def.seed || {}
  const wantedPlan = plan ?? (seed.plan && seed.plan !== 'auto' ? seed.plan : '')
  const template = await loadTemplate(def.template, { source: templateSource, cache: join(outDir, 'template.json'), refresh: refreshTemplate, clientDir })
  const pricingValue = pricing === 'on' || (pricing === 'auto' && wantedPlan) ? 'true' : pricing === 'off' ? 'false' : null
  if (pricingValue && setStackEnv(apiDir, 'PRICING_ENABLED', pricingValue)) {
    log(`  pricing ${pricingValue === 'true' ? 'on' : 'off'} in api/.env.codex; waiting for the API to restart`)
    await waitForApi(api)
  }
  const templateFile = join(outDir, '.seed-template.json')
  writeFileSync(templateFile, JSON.stringify(template))
  let prepared
  try {
    prepared = {
      template,
      ...runSeedPhp('prepare', {
        SEED_TEMPLATE_JSON: templateFile,
        HOW_TO_EMAIL: email,
        HOW_TO_PASSWORD: password,
        SEED_PLAN: wantedPlan,
        SEED_RESET: reset ? '1' : '0',
        ...(seed.owner?.name ? { SEED_NAME: seed.owner.name } : {}),
        ...(seed.owner?.workspace ? { SEED_WORKSPACE: seed.owner.workspace } : {}),
      }, { apiDir, php }),
    }
  } finally {
    rmSync(templateFile, { force: true })
  }
  if (wantedPlan && prepared.tier !== wantedPlan) {
    throw new Error(`the demo workspace resolves to the ${prepared.tier} tier, not ${wantedPlan}${prepared.tier_note ? ` (${prepared.tier_note})` : ''}`)
  }
  return prepared
}

// A handwritten-looking signature (a looping stroke and an underline), drawn
// on a canvas in the browser; different for every response and party.
async function signatureDataUrl(page, seed) {
  return page.evaluate((seed) => {
    let state = seed * 9301 + 49297
    const random = () => ((state = (state * 9301 + 49297) % 233280) / 233280)
    const canvas = document.createElement('canvas')
    canvas.width = 600
    canvas.height = 200
    const context = canvas.getContext('2d')
    context.strokeStyle = '#1f2a44'
    context.lineWidth = 3
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.beginPath()
    const loops = 4 + Math.floor(random() * 3)
    const width = 380 + random() * 80
    const start = 90 + random() * 30
    for (let i = 0; i <= 220; i++) {
      const t = i / 220
      const angle = t * loops * Math.PI * 2
      const x = start + t * width + Math.cos(angle) * (18 + random() * 3)
      const y = 104 + Math.sin(angle) * (30 - t * 12) - Math.sin(t * Math.PI) * 14
      if (i === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    }
    context.stroke()
    context.beginPath()
    context.moveTo(start + 10, 150 + random() * 8)
    context.quadraticCurveTo(start + width / 2, 136 + random() * 10, start + width + 20, 146 + random() * 8)
    context.stroke()
    return canvas.toDataURL('image/png')
  }, seed)
}

// A one-page placeholder PDF for seeded file answers, when the scenes give no
// fixture files: a plain Hebrew document titled after the file.
async function placeholderPdf(page, title) {
  const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const lines = Array.from({ length: 14 }, (_, i) => `<div class="line" style="width:${70 + ((i * 37) % 28)}%"></div>`).join('')
  await page.setContent(`<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><style>
    body { font-family: Arial, sans-serif; margin: 64px; color: #1f2a44; }
    h1 { font-size: 26px; margin: 0 0 32px; }
    .line { height: 10px; background: #e5e9f2; border-radius: 5px; margin: 0 0 18px; }
    footer { margin-top: 48px; font-size: 12px; color: #8a94a6; }
  </style></head><body><h1>${escape(title)}</h1>${lines}<footer>מסמך לדוגמה</footer></body></html>`)
  return page.pdf({ format: 'A4', printBackground: true })
}

const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.heic': 'image/heic', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }

function fileEntry(path) {
  const mime = MIME[extname(path).toLowerCase()] || 'application/octet-stream'
  return { name: basename(path), data: `data:${mime};base64,${readFileSync(path).toString('base64')}` }
}

// A per-row value: arrays cycle by row, except a flat array for a
// multi-select or a file field, which is the whole answer of every row.
export function pickRow(property, value, row) {
  if (!Array.isArray(value)) return value
  if (['multi_select', 'files'].includes(property.type) && !value.some(Array.isArray)) return value
  return value[row % value.length]
}

// The answers of the seeded responses, in the shape the API stores (signature
// and file answers are added by the caller). Explicit responses (seed.rows, or
// seed.submissions / seed.answers as lists) keep exactly their answers, plus
// demo answers for the fields `autofill` covers; responses past them are all
// demo answers. Signatures are always signed unless a response says null, and
// seed.files attaches to every response. Row keys starting with `_` are not
// fields: `_minutesAgo` or `_at` ('YYYY-MM-DD HH:mm') date the response.
export function seedRows(properties, rawSeed = {}, count) {
  const seed = normalizeSeed(rawSeed)
  count ??= seed.count
  const fields = properties.filter((p) => !LAYOUT_TYPES.has(p.type) && !p.hidden)
  const byId = (map) => Object.fromEntries(Object.entries(map || {}).filter(([ref]) => !ref.startsWith('_')).map(([ref, value]) => [resolveField(properties, ref).id, value]))
  const answers = byId(seed.answers)
  const files = byId(seed.files)
  const explicit = seed.rows.map(byId)
  const generic = new Set()
  const rows = []
  for (let row = 0; row < count; row++) {
    const own = explicit[row]
    const autofill = own ? seed.autofill : 'all'
    const data = {}
    const media = []
    for (const property of fields) {
      const given = own?.[property.id] !== undefined ? own[property.id]
        : answers[property.id] !== undefined ? pickRow(property, answers[property.id], row) : undefined
      const auto = given === 'auto' || (given === undefined && (autofill === 'all' || (autofill === 'required' && property.required)))
      if (property.type === 'files') {
        const list = files[property.id] !== undefined ? pickRow(property, files[property.id], row) : given
        if (list !== undefined && list !== null && list !== false && list !== 'auto') media.push({ property, kind: 'files', files: [list].flat() })
        else if (list === 'auto' || (list === undefined && auto)) media.push({ property, kind: 'files', files: null })
        continue
      }
      if (property.type === 'signature') {
        if (given !== null && given !== false && (given !== undefined || autofill !== 'none')) media.push({ property, kind: 'signature' })
        continue
      }
      if (given !== undefined && given !== 'auto') {
        const value = storedValue(property, given)
        if (value !== null) data[property.id] = value
        continue
      }
      if (!auto) continue
      const answer = answerFor(property, row, partyIndex(properties, property))
      if (answer.generic) generic.add(property.name)
      if (answer.value !== null && answer.value !== undefined) data[property.id] = answer.value
    }
    const meta = seed.rows[row] || {}
    const minutesAgo = Number.isFinite(meta._minutesAgo) ? meta._minutesAgo
      : meta._at ? Math.max(1, Math.round((Date.now() - new Date(String(meta._at).replace(' ', 'T')).getTime()) / 60000))
        : (row + 1) * 173 + row * 37
    rows.push({ data, media, minutesAgo })
  }
  return { rows, generic: [...generic] }
}

// Step 2: a fresh copy of the template in the demo workspace, with responses.
export async function seedForm({ def, browser, storageState, base, api, apiDir, outDir, email, submissions, keyExtra = {}, resolvePath = (p) => p, php, prepared = {}, log = console.log }) {
  const seed = normalizeSeed(def.seed || {})
  const count = submissions ?? seed.count
  const context = await browser.newContext({ storageState, locale: 'he-IL', viewport: { width: 1280, height: 900 } })
  let form
  let payload
  let generic = []
  let ops = []
  try {
    const page = await context.newPage()
    form = await createFromTemplate(page, base, api, def.template)
    if (!form?.id || !form?.properties) throw new Error(`creating a form from ${def.template} returned no form`)
    // The scenes' own edits to the created form (seed.customise), before the
    // responses, which are answers to the customised form.
    const customised = customiseForm(form.properties, seed.customise)
    ops = customised.ops
    form.properties = customised.properties
    const planned = seedRows(form.properties, def.seed || {}, count)
    generic = planned.generic
    const scratch = await context.newPage()
    const submissionsPayload = []
    for (const [row, { data, media, minutesAgo }] of planned.rows.entries()) {
      const signatures = {}
      const files = {}
      for (const item of media) {
        const party = partyIndex(form.properties, item.property)
        if (item.kind === 'signature') {
          signatures[item.property.id] = await signatureDataUrl(scratch, row * 7 + party * 3 + 1)
        } else if (item.files) {
          files[item.property.id] = item.files.map((file) => fileEntry(resolvePath(file)))
        } else {
          const title = normalizeLabel(item.property.name).replace(/^(צירוף|העלאת|העלו|צרפו)\s+/, '') || 'מסמך'
          const pdf = await placeholderPdf(scratch, `${title} — ${row + 1}`)
          files[item.property.id] = [{ name: `${title.replace(/[\\/:*?"<>|]+/g, '').slice(0, 40)}-${row + 1}.pdf`, data: `data:application/pdf;base64,${pdf.toString('base64')}` }]
        }
      }
      submissionsPayload.push({ data, signatures, files, minutes_ago: minutesAgo })
    }
    payload = { form_id: form.id, title: seed.title || null, ops, settings: formSettings(def), submissions: submissionsPayload }
  } finally {
    await context.close()
  }
  const payloadFile = join(outDir, '.seed-payload.json')
  writeFileSync(payloadFile, JSON.stringify(payload))
  let stored
  try {
    stored = runSeedPhp('submissions', { SEED_PAYLOAD: payloadFile, HOW_TO_EMAIL: email }, { apiDir, php })
  } finally {
    rmSync(payloadFile, { force: true })
  }
  if (stored.title) form.title = stored.title
  if (ops.length) log(`  customised the form: ${stored.customised ?? 0} edits`)
  if (stored.settings?.length) log(`  form settings: ${stored.settings.join(', ')}`)
  if (stored.pdf_settings) form.pdf_settings = stored.pdf_settings
  if (generic.length) log(`  ! generic demo answers for: ${generic.join(', ')} (set seed.answers for fields the video shows)`)
  const result = {
    template: def.template,
    key: seedKey(def, keyExtra),
    templateSource: prepared.template?._source || null,
    seededAt: new Date().toISOString(),
    base,
    api,
    email,
    owner: prepared.owner || null,
    workspace: prepared.workspace || null,
    plan: prepared.plan || null,
    tier: prepared.tier || null,
    pricing: prepared.pricing ?? null,
    form,
    url: `${base}/forms/${form.slug}`,
    submissions: stored.submissions || [],
    generic,
  }
  writeFileSync(join(outDir, 'seed.json'), `${JSON.stringify(result, null, 2)}\n`)
  return result
}

// A previous seed for the same stack and the same seed, when its form still exists.
export async function reusableSeed(outDir, { base, api, def, keyExtra = {} }) {
  const file = join(outDir, 'seed.json')
  if (!existsSync(file)) return null
  const seed = JSON.parse(readFileSync(file, 'utf8'))
  if (seed.base !== base || seed.template !== def.template || seed.key !== seedKey(def, keyExtra) || !seed.form?.slug) return null
  const alive = await fetch(`${api}/forms/${seed.form.slug}`, { headers: { accept: 'application/json' } }).then((r) => r.ok).catch(() => false)
  return alive ? seed : null
}
