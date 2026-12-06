import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Formy is a fork of OpnForm. Since 2026-10-14 nothing a visitor, customer or
// respondent sees may name OpnForm, or NotionForms, its former name. This scans
// what reaches them: site and app source, emails and PDFs, translations,
// public files, the API's messages and config defaults, and production infra.
//
// Code identifiers are not content, so they stay: config keys, the
// opnform.config.js module, icon names, cookie names, the SDK's alias file
// names and window.opnform, the `opnform:` message prefix and the legacy
// /opnform-vs-* redirects. Comments in code are not shipped, except in public/,
// whose files are served as they are.
//
// The licence files at the repository root (LICENSE, README.opnform.md,
// UPSTREAM.md, PATCHES.md, TRADEMARKS.md) are outside the scan on purpose: the
// AGPL requires their notices. The one notice users see is the copyright line
// on /open-source, allowed below.

const REPO = resolve(__dirname, '../../..')

const UPSTREAM_NAME = /opn[\s_-]?form|notionforms/i

const ROOTS = [
  'client/api',
  'client/components',
  'client/composables',
  'client/css',
  'client/data',
  'client/i18n',
  'client/layouts',
  'client/lib',
  'client/middleware',
  'client/mixins',
  'client/pages',
  'client/plugins',
  'client/public',
  'client/server',
  'client/stores',
  'client/app.config.ts',
  'client/app.vue',
  'client/error.vue',
  'client/nuxt.config.ts',
  'client/opnform.config.js',
  'client/runtimeConfig.js',
  'client/sitemap.js',
  'api/app',
  'api/config',
  'api/resources',
  'api/routes',
  'infra/terraform',
]

// Read as text. Anything else is scanned as bytes.
const TEXT_EXTENSIONS = new Set([
  '.cjs', '.css', '.csv', '.html', '.js', '.json', '.md', '.mjs', '.php', '.svg', '.tf',
  '.ts', '.txt', '.vtt', '.vue', '.webmanifest', '.xml', '.yaml', '.yml',
])

// Case-sensitive, so a visible "OpnForm" never passes for an identifier.
const IDENTIFIERS = [
  /\bopnform\.config\b(?:\.js)?/g,
  /\bopnformConfig\b/g,
  /\bopnform\.(?!com\b|io\b)[a-z_]+\b/g,
  /config\(\s*['"]opnform\./g,
  /\bi-opnform-[\w-]+/g,
  /\bopnform:[\w:-]*/g,
  /\bopnform_[a-z_]+\b/g,
  /\/opnform-vs-[\w-]+/g,
  /\bopnform-(?:sdk|local)\b(?:\.min)?(?:\.js)?/g,
  /\b(?:window|global|globalThis)\.opnform\b/g,
  /\bOpnFormLocalSDK\b/g,
  /(['"])opnform\1/g,
  /\$notionForms\w*/g,
]

// Each entry is one exact piece of text that may stay in one file.
const ALLOWED = [
  {
    file: 'client/pages/open-source.vue',
    text: `'Copyright (c) 2025 OpnForm',`,
    // The upstream copyright notice the AGPL requires (sections 4, 5 and 13).
  },
  // The template content loader runs at build time and refuses an owned
  // content file that carries an upstream trace. Its checks name upstream to
  // find it; no user sees them.
  {
    file: 'client/lib/templates/template-content-files.mjs',
    text: `const FOREIGN_ID_KEY = /^(?:upstream|opnform|original|source)_(?:template_)?id$/i`,
  },
  {
    file: 'client/lib/templates/template-content-files.mjs',
    text: 'return /opnform/i.test(value) ? `"${path}" mentions OpnForm: an owned file carries no upstream content` : null',
  },
  {
    file: 'client/lib/templates/template-content-files.mjs',
    text: 'if (key !== null && (/opnform/i.test(key) || FOREIGN_ID_KEY.test(key))) {',
  },
  // The API edits the claims out of upstream's English template records before
  // it serves them. One residual pattern finds a record that offers OpnForm's
  // own Zapier integration, in upstream's words. The API never serves the file.
  {
    file: 'api/resources/data/forms/templates/upstream-claim-edits.json',
    text: `|their|OpnForm(?:'|’)s|Formy(?:'|’)s)`,
  },
]

// The template proxy and its import command call upstream's template catalog.
// The template drift work owns both files.
const OWNED_ELSEWHERE = new Set([
  'api/app/Console/Commands/Formy/TranslateProdTemplatesCommand.php',
  'api/app/Http/Controllers/Forms/TemplateController.php',
])

// Upstream's screenshots, mockups and logos that the site used to show, by
// their old public path. Deploys never delete from the assets bucket, so a page
// pointing at one of these paths would still serve upstream's file there.
const UPSTREAM_MEDIA: Record<string, string> = JSON.parse(
  readFileSync(resolve(__dirname, '../fixtures/upstream-media-sha256.json'), 'utf8'),
)

// This path now holds Formy's own editor screenshot.
const REPLACED_MEDIA = new Set(['/img/pages/welcome/product-cover.jpg'])

const MEDIA = /\.(?:avif|gif|ico|jpe?g|mp4|png|svg|webm|webp)$/i

const PUBLIC_ALIASES = new Set([
  'client/public/widgets/opnform-local.js',
  'client/public/widgets/opnform-sdk.js',
  'client/public/widgets/opnform-sdk.min.js',
])

// Gitignored, so nothing in it ships: private Search Console captures, and the
// scratch directories seo-gsc-pull.test.ts creates and deletes while it runs in
// parallel with this file (one holds a symlink back into client/data/seo).
const UNSHIPPED = new Set(['client/data/seo/gsc'])

function walk(path: string): string[] {
  const absolute = join(REPO, path)
  if (!statSync(absolute).isDirectory()) return [path]

  return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const child = join(path, entry.name)
    // No tracked file is a symlink, and following one into its parent never ends.
    if (entry.name === 'node_modules' || entry.name.startsWith('.') || entry.isSymbolicLink() || UNSHIPPED.has(child)) return []
    return walk(child)
  })
}

const FILES = ROOTS.flatMap(walk).filter(file => !OWNED_ELSEWHERE.has(file))
const TEXT_FILES = FILES.filter(file => TEXT_EXTENSIONS.has(extname(file)))
const BINARY_FILES = FILES.filter(file => !TEXT_EXTENSIONS.has(extname(file)))

function isCode(file: string) {
  return !file.startsWith('client/public/') && /\.(?:c?js|mjs|ts|vue|php|css|tf)$/.test(file)
}

function withoutComments(file: string, line: string) {
  if (!isCode(file)) return line
  if (/^\s*(?:\/\/|\/\*|\*|<!--|\{\{--)/.test(line)) return ''
  if (/\.(?:php|tf)$/.test(file) && !file.endsWith('.blade.php') && /^\s*(?:#(?!\[)|\|)/.test(line)) return ''
  return line.replace(/\s\/\/\s.*$|<!--.*?-->|\{\{--.*?--\}\}|\/\*.*?\*\//g, '')
}

function withoutIdentifiers(line: string) {
  return IDENTIFIERS.reduce((text, shape) => text.replace(shape, ''), line)
}

function isAllowed(file: string, line: string) {
  return ALLOWED.some(entry => entry.file === file && line.includes(entry.text))
}

function upstreamMentions(file: string, source: string) {
  if (!UPSTREAM_NAME.test(source)) return []

  return source.split('\n').flatMap((line, index) => {
    if (!UPSTREAM_NAME.test(line) || isAllowed(file, line)) return []
    if (!UPSTREAM_NAME.test(withoutIdentifiers(withoutComments(file, line)))) return []
    return [`${file}:${index + 1}: ${line.trim().slice(0, 160)}`]
  })
}

describe('no upstream brand in what users see', () => {
  it('scans the surfaces it claims to', () => {
    expect(TEXT_FILES).toContain('client/public/llms.txt')
    expect(TEXT_FILES).toContain('client/pages/about.vue')
    expect(TEXT_FILES).toContain('client/data/seo/blog-posts.js')
    expect(TEXT_FILES.some(file => file.startsWith('client/data/templates/content/'))).toBe(true)
    expect(TEXT_FILES.some(file => file.startsWith('api/resources/views/'))).toBe(true)
    expect(TEXT_FILES.some(file => file.startsWith('api/resources/lang/'))).toBe(true)
    expect(TEXT_FILES.some(file => file.startsWith('client/i18n/'))).toBe(true)
    expect(BINARY_FILES.some(file => file.startsWith('client/public/img/'))).toBe(true)
    expect(Object.values(UPSTREAM_MEDIA).every(hash => /^[0-9a-f]{64}$/.test(hash))).toBe(true)
  })

  it('names Formy, not OpnForm or NotionForms', () => {
    const mentions = TEXT_FILES.flatMap(file => upstreamMentions(file, readFileSync(join(REPO, file), 'utf8')))

    expect(mentions).toEqual([])
  })

  it('hotlinks nothing from upstream\'s Notion workspace', () => {
    const hotlinks = TEXT_FILES.filter(file => /notion\.so\/image/.test(readFileSync(join(REPO, file), 'utf8')))

    expect(hotlinks).toEqual([])
  })

  it('ships no public file named after upstream or carrying its name', () => {
    const named = FILES.filter(file => file.startsWith('client/public/') && UPSTREAM_NAME.test(relative('client/public', file)))
    expect(named.filter(file => !PUBLIC_ALIASES.has(file))).toEqual([])

    const marks = ['opnform', 'OpnForm', 'Opnform', 'OPNFORM', 'notionforms', 'NotionForms']
    const carrying = BINARY_FILES.filter((file) => {
      const bytes = readFileSync(join(REPO, file))
      return marks.some(mark => bytes.includes(mark, 0, 'latin1'))
    })
    expect(carrying).toEqual([])
  })

  it('ships none of upstream\'s removed media, under any name', () => {
    const removed = new Set(Object.values(UPSTREAM_MEDIA))
    const shipped = FILES.filter((file) => {
      if (!MEDIA.test(file)) return false
      return removed.has(createHash('sha256').update(readFileSync(join(REPO, file))).digest('hex'))
    })

    expect(shipped).toEqual([])
  })

  it('points at none of upstream\'s removed media', () => {
    const paths = Object.keys(UPSTREAM_MEDIA).filter(path => !REPLACED_MEDIA.has(path))
    const references = TEXT_FILES.flatMap((file) => {
      const source = readFileSync(join(REPO, file), 'utf8')
      return paths.filter(path => source.includes(path)).map(path => `${file}: ${path}`)
    })

    expect(references).toEqual([])
  })

  it.each([
    ['visible text', 'client/pages/about.vue', `<p>Formy נבנה על OpnForm</p>`],
    ['an upstream host', 'api/config/services.php', `'url' => env('X', 'https://api.opnform.com'),`],
    ['a former-name sender', 'api/config/mail.php', `'name' => env('MAIL_FROM_NAME', 'NotionForms'),`],
    ['text after a URL', 'client/pages/x.vue', `<a href="https://example.com">OpnForm</a>`],
    ['a public file comment', 'client/public/widgets/formy-sdk.js', ' * OpnForm JavaScript SDK'],
    ['a translation', 'client/i18n/lang/he.json', `  "title": "ברוכים הבאים ל-OpnForm",`],
    ['an email view', 'api/resources/views/mail/form/notification.blade.php', '<p>Sent with NotionForms</p>'],
    ['an exception message', 'api/app/Http/Controllers/X.php', `abort(403, 'This OpnForm feature is disabled');`],
  ])('catches %s', (_label, file, line) => {
    expect(upstreamMentions(file, line)).toHaveLength(1)
  })

  it.each([
    ['a config key', 'api/app/Models/User.php', `return $this->hasVerifiedStaffEmail('opnform.admin_emails');`],
    ['a config key built at runtime', 'api/app/Service/Revenue/RevenueMetricsReport.php', `foreach ((array) config('opnform.'.$key, []) as $email) {`],
    ['the client config module', 'client/pages/x.vue', `import opnformConfig from '~/opnform.config.js'`],
    ['an icon', 'client/components/x.vue', `icon: 'opnform:tally',`],
    ['a cookie name', 'client/stores/auth.js', `const AUTH_COOKIE_NAME = "opnform_token"`],
    ['the SDK alias global', 'client/public/widgets/formy-sdk.js', '  global.opnform = formy'],
    ['a legacy redirect', 'client/lib/seo/indexability-contract.js', `  '/opnform-vs-tally': '/compare/tally',`],
    ['a code comment', 'client/lib/forms/x.js', ' * OpnForm stores choice options under a type-keyed sub-object'],
    ['a trailing code comment', 'client/lib/forms/x.js', 'const x = 1 // matches OpnForm'],
    ['a PHP config comment', 'api/config/app.php', '    | of OpnForm. Laravel only accepts X-Forwarded-* headers'],
  ])('lets through %s', (_label, file, line) => {
    expect(upstreamMentions(file, line)).toEqual([])
  })
})
