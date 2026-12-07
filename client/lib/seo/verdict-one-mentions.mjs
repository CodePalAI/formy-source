// The site-wide guard for verdict-1 products (lane H, batch H1c; the coordinator's ruling of 18 Nov 2026, 21:08).
//
// A verdict-1 product is one whose terms bar the use itself (docs/competitive/hosts.md): no page states a figure or a
// product fact of it. Its name may still appear nominatively (a platform a Formy integration connects to, Formy's
// own card named after it, a trigger, step or menu a reader clicks, Formy's import from it, a view style) or to say a
// page does not cover it. Every clause of the public content that names one has to be listed, with that reason, in
// client/test/support/verdict-one-mentions.json, so a returning fact fails CI instead of shipping.
//
// Node only (it reads the file system): client/test/unit/verdict-one-mentions.test.ts and
// scripts/check-verdict-one-mentions.mjs (the guardrails step) both run it.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, sep } from 'node:path'

// A Hebrew name may take up to three prefix letters (ב, ה, ו, כ, ל, מ, ש, as in "ובפייסבוק") and a maqaf or hyphen,
// but is not part of a longer word.
const HE = word => new RegExp(`(?<![\\u05D0-\\u05EA])[בהוכלמש]{0,3}[-\\u05BE]?(?:${word})(?![\\u05D0-\\u05EA])`)

// The products the host verdicts put at verdict 1 (docs/competitive/hosts.md). The twelve of 18 Nov 2026: Typeform
// (www.typeform.com, help.typeform.com), Microsoft (its terms of use cover forms.office.com, support.microsoft.com and
// learn.microsoft.com: Forms, 365, OneDrive, SharePoint, Power Automate, Power Apps), SurveyMonkey
// (www.surveymonkey.com, help.surveymonkey.com), Wix (www.wix.com, support.wix.com, provisional), Fillout, DocuSign,
// EasyDo, iForms, iSign, 2SIGN, Zapier and n8n. And those of 20 Nov 2026, provisional ones included
// (docs/competitive/hosts-h1c-2026-11-20.md): Fulcrum, GoCanvas, Formalingo, WPForms, WS Form, Infix, Apryse,
// ClickSend, Apple (its company name, macOS, Safari, iCloud, iOS and iPadOS), OpenAI (its company name; ChatGPT is
// deferred below) and Meta (Meta, Facebook, Instagram; WhatsApp and Messenger are deferred below), as the coordinator
// ruled on 20 Nov 2026 at 08:39. Each matches its Latin name and its Hebrew spellings.
export const VERDICT_ONE_PRODUCTS = Object.freeze([
  ['Typeform', new RegExp(`Typeform|${HE('טייפ ?פורם|טייפפורמס').source}`)],
  ['Microsoft', new RegExp(`Microsoft|OneDrive|SharePoint|Power Automate|Power Apps|${HE('מיי?קרוסופט|וואן ?דרייב|שייר ?פוינט|שרפוינט|פאוור ?אוטומייט|פאוור ?אפס').source}`)],
  ['SurveyMonkey', new RegExp(`SurveyMonkey|${HE('(?:סרוויי|סורווי|סרביי|סורביי) ?מאנקי').source}`)],
  ['Wix', new RegExp(`\\bWix\\b|${HE('וו?יקס').source}`)],
  ['Fillout', new RegExp(`Fillout|${HE('פילאאוט|פיל אאוט|פילאוט').source}`)],
  ['DocuSign', new RegExp(`DocuSign|Docusign|${HE('דוקו ?סיין|דוקיוסיין').source}`)],
  ['EasyDo', new RegExp(`\\bEasyDo\\b|${HE('איזי ?דו').source}`)],
  ['iForms', new RegExp(`\\biForms\\b|${HE('איי[ -]?פורמס').source}`)],
  ['iSign', new RegExp(`\\biSign\\b|${HE('איי[ -]?סיין').source}`)],
  ['2SIGN', new RegExp(`\\b2SIGN\\b|\\b2Sign\\b|${HE('טו[ -]?סיין').source}`)],
  ['Zapier', new RegExp(`Zapier|${HE('זאפייר|זפייר|זאפיר').source}`)],
  ['n8n', new RegExp(`\\bn8n\\b|${HE('אן[ -]?אייט[ -]?אן').source}`)],
  ['Fulcrum', new RegExp(`Fulcrum|${HE('פולקרום').source}`)],
  ['GoCanvas', new RegExp(`GoCanvas|${HE('גו ?קנבס').source}`)],
  ['Formalingo', new RegExp(`Formalingo|DevShift|${HE('פורמלינגו').source}`)],
  ['WPForms', /WPForms|\bWP Forms\b/],
  ['WS Form', /\bWS Form\b/],
  ['Infix', /\bInfix\b|Iceni/],
  ['Apryse', /Apryse|PDFTron/],
  ['ClickSend', new RegExp(`ClickSend|${HE('קליק ?סנד').source}`)],
  ['Apple', new RegExp(`\\bApple\\b|macOS|Safari|iCloud|\\biOS\\b|iPadOS|${HE('אפל|ספארי|אייקלאוד').source}`)],
  ['OpenAI', new RegExp(`OpenAI|${HE('אופן ?איי ?איי').source}`)],
  // "מטא-דאטה", "מטא-נתונים" and "מטא-תג" are the Hebrew prefix meta-, not the company.
  ['Meta', new RegExp(`\\bMeta\\b|Facebook|Instagram|${HE('מטא(?![-\\u05BE][\\u05D0-\\u05EA])|פייסבוק|אינסטגרם').source}`)],
])

// Names of verdict-1 products the guard does not scan yet, each with its reason and the event that brings it in
// (the coordinator's ruling of 20 Nov 2026, 08:39, item 3). They are named almost only nominatively (a channel a
// reader shares a link on, a device a form opens on, an assistant Formy's connector accepts), and their facts left
// H1c's pages. When the trigger happens, move the entry into VERDICT_ONE_PRODUCTS and list its clauses.
export const DEFERRED_PRODUCTS = Object.freeze([
  { name: 'ChatGPT', of: 'OpenAI', reason: "OpenAI's terms are unread (a bot wall); its plan facts outside H1c's pages stay for now, on the for-later list", trigger: "Tomer's read of OpenAI's terms (the coordinator's item 82)" },
  { name: 'WhatsApp', of: 'Meta', reason: "a channel readers send Formy's links on; Meta's terms are unread", trigger: "Tomer's read of Meta's terms (the coordinator's item 82)" },
  { name: 'Messenger', of: 'Meta', reason: "a channel readers send Formy's links on; Meta's terms are unread", trigger: "Tomer's read of Meta's terms (the coordinator's item 82)" },
  { name: 'iPhone', of: 'Apple', reason: 'a device a Formy form opens on', trigger: 'batch H2' },
  { name: 'iPad', of: 'Apple', reason: 'a device a Formy form opens on', trigger: 'batch H2' },
  { name: 'Mac', of: 'Apple', reason: 'a computer a Formy form opens on', trigger: 'batch H2' },
  // Microsoft's own products, named as the programs a how-to's steps run in, the formats a form is read from, or an
  // editor Formy's assistant connector works in. Their steps and menu names stay by the
  // coordinator's ruling of 18 Nov 2026 (15:48, item 11), and the company name is scanned; whether Microsoft's verdict
  // reaches the products themselves is Tomer's item 68.
  ...['Edge', 'Word', 'Excel', 'PowerPoint', 'Office', 'Outlook', 'Teams', 'Windows', 'Power BI', 'VS Code'].map(name => ({
    name,
    of: 'Microsoft',
    reason: 'a program a reader opens or a format they save to, named in how-to steps that a ruling keeps',
    trigger: "Tomer's answer to the coordinator's item 68",
  })),
  // The coordinator's ruling of 20 Nov 2026, 08:58, item 3: 339 clauses in 38 files, nearly all naming the platform
  // Formy's integration connects to. Whoever ends the deferral lists them; a monday product fact among them (plans,
  // prices, limits, API behaviour) follows verdict 1 unless Formy checked it first-hand.
  { name: 'monday.com', of: 'monday.com', reason: "an integration target: almost every mention names the platform Formy's Make recipe and Webhook connect to; its product facts left H1c's pages", trigger: "Tomer's read of monday.com's terms (§5.4), or batch H2, whichever comes first" },
  // The coordinator's rulings of 20 Nov 2026, 11:42, items 1 and 2: api.slack.com is verdict 1 and slack.com and
  // Notion's hosts provisional 1 (docs/competitive/hosts-h1c-2026-11-20.md, second run). Each would add more than 100
  // clauses (Slack 398 in 76 files, Notion 117 in 16), nearly all naming Formy's own card or the platform its Make
  // recipe and Webhook connect to; their product facts left H1c's pages in the same batch.
  { name: 'Slack', of: 'Slack', reason: "an integration target: nearly every mention names Formy's own Slack card; its product facts left H1c's pages", trigger: "Tomer's read of Slack's acceptable use policy and API terms (his checklist, items 14 and 15), or batch H2, whichever comes first" },
  { name: 'Notion', of: 'Notion', reason: "an integration target: nearly every mention names the workspace Formy's Make recipe and Webhook write to; its product facts left H1c's pages", trigger: "Tomer's read of Notion's terms (his checklist, item 16), or batch H2, whichever comes first" },
])

// What renders to readers, people or assistants: page data, pages and their components, the site's own header,
// footer and cookie notice, the home page's sections and FAQ, the pricing and free-tools components, the integration
// directory, llms.txt, the public API reference, the image records and the interface strings of signed-out pages, in
// every locale (a published form switches its interface to the form's own language: pages/forms/[slug]/index.vue).
// The app's own interface (client/components/forms, the other app components and the rest of client/i18n) names
// products only as import sources and integration targets, and is left out.
export const SCAN_ROOTS = Object.freeze([
  'client/data',
  'client/pages',
  'client/components/pages',
  'client/components/global',
  'client/components/landing',
  'client/components/pricing',
  'client/components/tools',
  'client/composables/useLandingContent.js',
  'client/lib/integrations',
  'client/public/llms.txt',
  'client/server/assets/api-reference/openapi.yaml',
  'client/i18n/lang',
])

// The interface strings that render on signed-out pages, by namespace or by dotted key prefix: sign-in and sign-up,
// a published form with its notices and field components (audio upload and playback, and the viewer of a form's
// original document; the editor's strings in those namespaces are read with them), the signing, evidence and verification pages, the pricing page (with its trial, quota and
// discount-request strings), the templates pages, the site's navigation, the employee portal and the offer links
// people open from an e-mail, and the e-mail preference pages. The rest of client/i18n is the app's own interface;
// the strings in it that name a verdict-1 product (an import source, a sign-in or measurement provider, Formy's own
// processors in the back office) are left out.
// Kept by hand: the code can't tell a signed-out page from one of the app's own (page middleware isn't used
// consistently), so a page or component that renders signed out and starts using a key outside this list adds the
// key's namespace or prefix here. Last checked on 20 Nov 2026 against every static t(), $t() and keypath key in the
// .vue files the guard scans (the coordinator's ruling of 20 Nov 2026, 09:48, item 2), and by hand in the published
// form's own components (client/components/open/forms, which also hold the editor's); dynamic keys were not read.
export const PUBLIC_I18N_KEYS = Object.freeze([
  'auth', 'account_verification', 'common', 'errors', 'breadcrumbs', 'accessibility', 'support', 'enterprise', 'app',
  'pricing', 'dashboard.plan_trial', 'plan_limits.quota_label', 'plan_limits.quota_usage', 'plan_limits.public_form_unavailable', 'discount_request',
  'templates_page', 'signing', 'signed_allowance', 'evidence', 'verify', 'document_template', 'audio_input', 'audio_player',
  'employees.portal', 'pro_offer', 'oauth', 'email_unsubscribe', 'email_resubscribe', 'email_preferences_redirect',
  'notification_preferences', 'forms', 'otp_input',
])
// Inside `forms`, what only a form's owner sees: its responses, sharing, statistics, creation and integrations.
export const OWNER_ONLY_I18N_KEYS = Object.freeze([
  'forms.submissions', 'forms.share', 'forms.stats', 'forms.create', 'forms.create_form_free', 'forms.automation',
  'forms.integrations', 'forms.cleanings', 'forms.logic_confirmation', 'forms.wrong_form_structure',
  'forms.cannot_access_here', 'forms.restricted_to_workspace',
])

const underKey = (key, prefix) => key === prefix || key.startsWith(`${prefix}.`)
// Whether an interface string renders on a signed-out page, by its dotted key.
export const isPublicI18nKey = key =>
  PUBLIC_I18N_KEYS.some(prefix => underKey(key, prefix)) && !OWNER_ONLY_I18N_KEYS.some(prefix => underKey(key, prefix))

// Generated maps repeat words that their sources already carry (an image record's text is read from the record
// itself, below); the facts drawn on a card repeat its alt text; keyword lists are queries, not statements; the review
// and lastmod records are bookkeeping; a README documents code and never renders; the app's own screens (the form
// builder, settings, admin, trash) are product interface, not public content. The reports pages are public, so they
// are read.
export const SCAN_EXCLUDES = Object.freeze([
  /^client\/components\/pages\/(?:forms|settings|admin|trash)\//,
  /^client\/data\/seo\/page-image-facts\//,
  /\.generated\.(?:js|json)$/,
  /\/README\.md$/,
  /^client\/data\/seo\/lastmod-neutral-manifests\//,
  /^client\/data\/seo\/keyword-map\.json$/,
  /^client\/data\/editorial\//,
])

const EXTENSIONS = new Set(['.js', '.mjs', '.ts', '.json', '.vue', '.txt', '.yaml', '.yml', '.md'])

export const MENTION_KINDS = Object.freeze({
  nominative: 'the name refers to the product without stating a fact about it: the platform a Formy integration connects to, Formy\'s own card or connection, a trigger, step, node or menu a reader clicks, an import source, a view style, a switching page\'s subject, or a person\'s employer',
  'not-covered': 'named only to say the page does not cover it',
  ruling: 'a fact the coordinator kept by a dated ruling while Tomer checks it; the entry names the ruling, what is checked and by whom, and a review-by date, and the clause leaves if the check does not confirm it',
})

// A "ruling" entry carries { ruling: { by, at, cites: ['file:line', ...] }, check, reviewBy: 'YYYY-MM-DD' }. A missing
// field fails the check; a review-by date that has passed does not (the coordinator's ruling of 20 Nov 2026, 08:39,
// item 4), so the date is a reminder, never a failing build.
export function rulingFieldsMissing(entry) {
  if (entry.kind !== 'ruling') return []
  const missing = []
  if (!String(entry.ruling?.by ?? '').trim()) missing.push('ruling.by')
  if (!String(entry.ruling?.at ?? '').trim()) missing.push('ruling.at')
  if (!Array.isArray(entry.ruling?.cites) || entry.ruling.cites.length === 0 || entry.ruling.cites.some(cite => !/^\S+:\d+$/.test(cite))) missing.push('ruling.cites')
  if (!String(entry.check ?? '').trim()) missing.push('check')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entry.reviewBy ?? ''))) missing.push('reviewBy')
  return missing
}

// JavaScript without its comments: // and /* */ outside strings and template literals (with their ${} parts).
function stripScriptComments(source) {
  let out = ''
  let index = 0
  const stack = [] // 'code' frames inside template literals count their braces
  let mode = 'code'
  let quote = ''
  let depth = 0
  while (index < source.length) {
    const char = source[index]
    const next = source[index + 1]
    if (mode === 'code') {
      if (char === '/' && next === '/') {
        while (index < source.length && source[index] !== '\n') index++
        continue
      }
      if (char === '/' && next === '*') {
        const end = source.indexOf('*/', index + 2)
        index = end === -1 ? source.length : end + 2
        out += ' '
        continue
      }
      if (char === '"' || char === "'") { mode = 'string'; quote = char }
      else if (char === '`') mode = 'template'
      else if (char === '{') depth++
      else if (char === '}') {
        if (depth === 0 && stack.length) { depth = stack.pop(); mode = 'template'; out += char; index++; continue }
        depth--
      }
      out += char
      index++
      continue
    }
    if (mode === 'string') {
      if (char === '\\') { out += char + (next ?? ''); index += 2; continue }
      if (char === quote || char === '\n') mode = 'code'
      out += char
      index++
      continue
    }
    // template literal
    if (char === '\\') { out += char + (next ?? ''); index += 2; continue }
    if (char === '`') { mode = 'code'; out += char; index++; continue }
    if (char === '$' && next === '{') { stack.push(depth); depth = 0; mode = 'code'; out += '${'; index += 2; continue }
    out += char
    index++
  }
  return out
}

// Code comments never render, so they are left out: in JavaScript, and in a .vue file's <script>, // and /* */
// outside strings; in markup, <!-- -->; a .vue file's <style> block whole; in YAML, whole-line # comments.
export function withoutComments(text, extension) {
  const source = String(text)
  if (extension === '.yaml' || extension === '.yml') return source.replace(/^\s*#.*$/gm, '')
  if (extension === '.js' || extension === '.mjs' || extension === '.ts') return stripScriptComments(source)
  if (extension === '.vue') {
    return source
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g, (_, open, body, close) => open + stripScriptComments(body) + close)
  }
  if (extension === '.md' || extension === '.txt') return source.replace(/<!--[\s\S]*?-->/g, ' ')
  return source
}

// A clause: the text between two sentence marks or quotes, after markup is dropped and every run of white space
// becomes one space, so re-wrapping a line never changes it. A quote mark between two letters or digits is part of a
// word (an apostrophe, or a Hebrew geresh or gershayim as in מע"מ), not a quote, so it does not end a clause; an
// escaped one in a script string (\') counts as the mark itself.
const CLAUSE_BREAK = /[.;!?|]|(?<![\p{L}\p{N}])["'`]|["'`](?![\p{L}\p{N}])/u
// A block element (a paragraph, list item, table cell, heading) ends a clause too, so a table's cells are listed
// one by one; inline markup (a link, bold text) does not.
const BLOCK_TAG = /<\/?(?:p|li|td|th|tr|h[1-6]|div|br|dt|dd|section|article|header|footer|ul|ol|table|thead|tbody|tfoot|figcaption|caption|summary|details|blockquote|option|title|pre)\b[^<>]*>/gi

export function clausesOf(text) {
  const flat = String(text)
    .replace(/\\(["'`])/g, '$1')
    .replace(BLOCK_TAG, ' | ')
    .replace(/<\/?[A-Za-z][^<>]*>/g, ' ')
    .replace(/\s+/g, ' ')
  const clauses = new Set()
  for (const piece of flat.split(CLAUSE_BREAK)) {
    const clause = piece.trim()
    if (clause && VERDICT_ONE_PRODUCTS.some(([, pattern]) => pattern.test(clause))) clauses.add(clause)
  }
  return [...clauses]
}

export function productsIn(clause) {
  return VERDICT_ONE_PRODUCTS.filter(([, pattern]) => pattern.test(clause)).map(([name]) => name)
}

function filesUnder(root, path) {
  const absolute = join(root, path)
  let stats
  try {
    stats = statSync(absolute)
  } catch {
    return []
  }
  if (stats.isFile()) return [path]
  const files = []
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const child = `${path}/${entry.name}`
    if (entry.isDirectory()) files.push(...filesUnder(root, child))
    else if (EXTENSIONS.has(extname(entry.name))) files.push(child)
  }
  return files
}

const IMAGE_RECORD = /^client\/data\/seo\/page-images\/.*record\.json$/
const I18N_FILE = /^client\/i18n\/lang\/[a-z-]+\.json$/

// The text of a file that renders to readers. An image record renders only its alt text, captions and link labels
// (data/seo/page-images.generated.js is built from them); an interface-strings file only the keys PUBLIC_I18N_KEYS
// names. Each value becomes a block of its own, so values never run into each other.
export function publicTextOf(path, text) {
  if (IMAGE_RECORD.test(path)) {
    const record = JSON.parse(text)
    const values = [record.card?.alt]
    for (const figure of record.figures ?? []) values.push(figure.alt, figure.caption, figure.link?.label)
    return values.filter(value => typeof value === 'string').join(' <p> ')
  }
  if (I18N_FILE.test(path)) {
    const values = []
    const walk = (node, key) => {
      if (typeof node === 'string') {
        if (isPublicI18nKey(key)) values.push(node)
      } else if (node && typeof node === 'object') {
        for (const [child, value] of Object.entries(node)) walk(value, key ? `${key}.${child}` : child)
      }
    }
    walk(JSON.parse(text), '')
    return values.join(' <p> ')
  }
  return withoutComments(text, extname(path))
}

// Every clause in scope that names a verdict-1 product, as { file, clause, products }, sorted.
export function scanVerdictOneMentions(repoRoot) {
  const found = []
  for (const scanRoot of SCAN_ROOTS) {
    for (const file of filesUnder(repoRoot, scanRoot)) {
      const path = file.split(sep).join('/')
      if (SCAN_EXCLUDES.some(pattern => pattern.test(path))) continue
      for (const clause of clausesOf(publicTextOf(path, readFileSync(join(repoRoot, path), 'utf8')))) {
        found.push({ file: path, clause, products: productsIn(clause) })
      }
    }
  }
  return found.sort((a, b) => a.file.localeCompare(b.file, 'en') || a.clause.localeCompare(b.clause, 'en'))
}

const keyOf = entry => `${entry.file}\u0000${entry.clause}`

// Compares a scan with the allowlist: clauses not listed, listed clauses no longer found, and entries whose kind or
// reason is missing.
export function compareWithAllowlist(found, allowlist) {
  const listed = new Map(allowlist.mentions.map(entry => [keyOf(entry), entry]))
  const present = new Set(found.map(keyOf))
  return {
    unlisted: found.filter(entry => !listed.has(keyOf(entry))),
    stale: allowlist.mentions.filter(entry => !present.has(keyOf(entry))),
    invalid: allowlist.mentions.filter(entry => !(entry.kind in MENTION_KINDS) || !String(entry.why ?? '').trim() || rulingFieldsMissing(entry).length > 0),
  }
}

// The allowlist rebuilt from a scan: listed clauses keep their kind, reason and any ruling fields, new ones get kind
// "TODO" (which the check rejects until a person writes the reason), and clauses no longer found drop out.
export function rebuildAllowlist(found, allowlist) {
  const listed = new Map(allowlist.mentions.map(entry => [keyOf(entry), entry]))
  return {
    ...allowlist,
    mentions: found.map(({ file, clause, products }) => {
      const previous = listed.get(keyOf({ file, clause }))
      return previous ? { ...previous, file, clause, products } : { file, clause, products, kind: 'TODO', why: '' }
    }),
  }
}
