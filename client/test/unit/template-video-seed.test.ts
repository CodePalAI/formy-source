// The template a showcase capture seeds (scripts/how-to-videos/seed.mjs), as
// /forms/create?template= builds it from the client's per-template content
// files: a Hebrew overlay on the API's record, a local record the API does not
// know, and an owned file that is the whole template.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localizeTemplate as appLocalize } from '~/lib/templates/template-localization.js'
import { TEMPLATE_CONTENT_ALIASES } from '~/lib/templates/template-content-aliases.js'
import { clientContentKind, loadTemplate, localizeTemplate, templateContent } from '~/scripts/how-to-videos/seed.mjs'
import { legacyExample } from '../support/template-ownership.js'

const clientRoot = fileURLToPath(new URL('../..', import.meta.url))
const contentOf = (slug: string) => JSON.parse(readFileSync(join(clientRoot, 'data/templates/content', `${slug}.json`), 'utf8'))
const names = (template: { structure: { properties: { name?: string }[] } }) => template.structure.properties.map(property => property.name)
const withoutMeta = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([key]) => !key.startsWith('_')))

// The real templates the two legacy kinds are shown on, while any template is
// still of that kind (an owned template is neither). The overlay relabels the
// API's fields and leaves their settings; the local record's fields are typed.
type Property = { id?: string, type?: string, name?: string, required?: boolean }
const OVERLAY = legacyExample('subscription-cancellation-request-form-template', (file) => {
  const properties: Property[] = file.he?.structure?.properties || []
  return !file.fallback && properties.length > 0 && properties[0].required === undefined
    && properties.every(property => typeof property.name === 'string')
})
const LOCAL = legacyExample('form-1346', (file) => {
  const properties: Property[] = file.he?.structure?.properties || file.fallback?.structure?.properties || []
  return typeof file.he?.name === 'string' && file.fallback?.structure?.properties?.length > 0
    && properties.length > 0 && properties.every(property => property.id && typeof property.type === 'string')
})

// A template API on 127.0.0.1 that knows only the rows given to it.
const apiRows = new Map<string, object>()
const requested: string[] = []
const server = createServer((request, response) => {
  const slug = decodeURIComponent(String(request.url).split('/').pop() || '')
  requested.push(slug)
  const row = apiRows.get(slug)
  response.writeHead(row ? 200 : 404, { 'content-type': 'application/json' })
  response.end(JSON.stringify(row || { message: 'Not found' }))
})
let source = ''

const scratch: string[] = []
// A client directory of its own: the real lib/, and these content files.
function clientWith(files: Record<string, object>) {
  const dir = mkdtempSync(join(tmpdir(), 'formy-seed-client-'))
  scratch.push(dir)
  symlinkSync(join(clientRoot, 'lib'), join(dir, 'lib'))
  mkdirSync(join(dir, 'data/templates/content'), { recursive: true })
  for (const [slug, file] of Object.entries(files)) writeFileSync(join(dir, 'data/templates/content', `${slug}.json`), JSON.stringify(file))
  return dir
}

beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  source = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/templates/`
})
afterAll(() => {
  server.close()
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
})

describe('template showcase seeding from content files', () => {
  it('reads the client this branch has', () => {
    expect(clientContentKind(clientRoot)).toBe('files')
  })

  it.runIf(OVERLAY)('localizes an API template with its Hebrew overlay', async () => {
    const slug = OVERLAY
    const file = contentOf(slug)
    expect(file.fallback, 'an overlay-only template').toBeUndefined()
    // The English record the API serves: the same fields, untranslated, with a technical setting.
    const apiRow = {
      slug,
      name: 'Subscription Cancellation Request Form',
      description: '<p>Cancel a subscription.</p>',
      structure: {
        title: 'Subscription Cancellation Request',
        properties: file.he.structure.properties.map((property: { id: string, type: string }, index: number) => ({
          id: property.id,
          type: property.type,
          name: `English field ${index}`,
          required: index === 0,
        })),
      },
    }
    apiRows.set(slug, apiRow)

    const row = await loadTemplate(slug, { source, clientDir: clientRoot })
    expect(row._source).toBe(`${source}${slug}`)
    const template = await localizeTemplate(row, { clientDir: clientRoot })

    expect(template._content).toBe('overlay')
    expect(withoutMeta(template)).toEqual(appLocalize(apiRow, file.he))
    expect(names(template)).toEqual(file.he.structure.properties.map((property: { name: string }) => property.name))
    expect(template.structure.properties[0].required).toBe(true)
  })

  it.runIf(LOCAL)('builds a template the API does not know from its local record', async () => {
    const slug = LOCAL
    const file = contentOf(slug)
    expect(file.fallback?.structure?.properties?.length).toBeGreaterThan(0)
    apiRows.delete(slug)

    const row = await loadTemplate(slug, { source, clientDir: clientRoot })
    expect(row._source).toBe(join(clientRoot, 'data/templates/content', `${slug}.json`))
    const template = await localizeTemplate(row, { clientDir: clientRoot })

    expect(template._content).toBe('local')
    expect(withoutMeta(template)).toEqual(appLocalize(file.fallback, file.he))
    expect(template.name).toBe(file.he.name)
  })

  it.runIf(LOCAL)('lets the API record win over the local record, as the page does', async () => {
    const slug = LOCAL
    const file = contentOf(slug)
    const apiRow = { ...file.fallback, name: 'API name', publicly_listed: true }
    apiRows.set(slug, apiRow)
    try {
      const template = await localizeTemplate(await loadTemplate(slug, { source, clientDir: clientRoot }), { clientDir: clientRoot })
      expect(withoutMeta(template)).toEqual(appLocalize({ ...file.fallback, ...apiRow }, file.he))
    }
    finally {
      apiRows.delete(slug)
    }
  })

  it('takes an owned file as the whole template, without asking the API', async () => {
    const slug = 'formy-owned-seed-fixture'
    const owned = {
      schema: 1,
      origin: 'formy',
      replaced: 'local_only',
      revamped_at: '2026-10-15',
      template: {
        slug,
        name: 'טופס בדיקה של Formy',
        short_description: 'טופס לבדיקת ההזרעה',
        description: '<h2 id="about">על הטופס</h2><p>טופס בדיקה.</p>',
        types: [],
        industries: [],
        related_templates: [],
        questions: [],
        structure: {
          language: 'he',
          layout_rtl: true,
          properties: [
            { id: 'full-name', type: 'text', name: 'שם מלא', required: true },
            { id: 'signature', type: 'signature', name: 'חתימת המצהיר' },
          ],
        },
      },
    }
    const clientDir = clientWith({ [slug]: owned })
    // An older record of the same slug the API still serves: it must not count.
    apiRows.set(slug, { slug, name: 'Old upstream record', structure: { properties: [{ id: 'x', type: 'text', name: 'Old field' }] } })
    requested.length = 0
    try {
      const row = await loadTemplate(slug, { source, clientDir })
      expect(requested).not.toContain(slug)
      expect(row._source).toBe(join(clientDir, 'data/templates/content', `${slug}.json`))
      const template = await localizeTemplate(row, { clientDir })

      expect(template._content).toBe('owned')
      expect(template.name).toBe('טופס בדיקה של Formy')
      expect(names(template)).toEqual(['שם מלא', 'חתימת המצהיר'])
      expect(template.id).toBe(`fallback-${slug}`)
      expect(template.provenance).toEqual({ origin: 'formy', replaced: 'local_only', revamped_at: '2026-10-15' })
      expect(template.image_url).toBe('/img/social-preview.jpg')
      // Even a row from somewhere else gives way to the file.
      const fromElsewhere = await localizeTemplate({ ...apiRows.get(slug), _source: `${source}${slug}` }, { clientDir })
      expect(names(fromElsewhere)).toEqual(['שם מלא', 'חתימת המצהיר'])
    }
    finally {
      apiRows.delete(slug)
    }
  })

  it.runIf(LOCAL)('captures a worker\'s own edit to the content file, past the cached row', async () => {
    const slug = LOCAL
    const file = contentOf(slug)
    const clientDir = clientWith({ [slug]: file })
    const cache = join(clientDir, 'template.json')
    const before = await localizeTemplate(await loadTemplate(slug, { source, clientDir, cache }), { clientDir })
    expect(existsSync(cache)).toBe(true)

    // The label the form shows comes from `he.structure` when the overlay has
    // one, and from the local record's structure otherwise.
    const edited = structuredClone(file)
    const target = edited.he.structure?.properties || edited.fallback.structure.properties
    const index = target.findIndex((property: { type: string }) => !property.type.startsWith('nf-'))
    const label = 'שם הנישום כפי שתוקן בענף'
    expect(names(before)).not.toContain(label)
    target[index].name = label
    writeFileSync(join(clientDir, 'data/templates/content', `${slug}.json`), JSON.stringify(edited))

    const after = await localizeTemplate(await loadTemplate(slug, { source, clientDir, cache }), { clientDir })
    const id = target[index].id
    const byId = (template: { structure: { properties: { id: string, name?: string }[] } }) => Object.fromEntries(template.structure.properties.map(property => [property.id, property.name]))
    expect(byId(after)[id]).toBe(label)
    expect({ ...byId(after), [id]: null }).toEqual({ ...byId(before), [id]: null })
  })

  it('reads an alias\'s Hebrew from its source', async () => {
    for (const [alias, aliasSource] of Object.entries(TEMPLATE_CONTENT_ALIASES)) {
      const own = existsSync(join(clientRoot, 'data/templates/content', `${alias}.json`)) ? contentOf(alias) : null
      if (own?.he) continue
      const content = await templateContent(alias, { clientDir: clientRoot })
      expect(content?.he, alias).toEqual(contentOf(aliasSource).he)
    }
  })

  it('refuses a directory without the content files', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'formy-seed-empty-'))
    scratch.push(empty)
    expect(clientContentKind(clientRoot)).toBe('files')
    expect(clientContentKind(empty)).toBe(null)
    await expect(localizeTemplate({ slug: 'form-1346', structure: { properties: [] } }, { clientDir: empty })).rejects.toThrow(/has no lib\/templates\/template-localization\.js/)
  })
})
