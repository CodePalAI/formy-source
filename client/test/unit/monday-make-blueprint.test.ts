import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  MONDAY_BLUEPRINT_FILE_NAME,
  MONDAY_BLUEPRINT_PATH,
  MONDAY_BLUEPRINT_SIZE_LABEL,
  MONDAY_GUIDE_PATH,
  MONDAY_GUIDE_SLUG,
  MONDAY_REFERRAL_DISCLOSURE,
  MONDAY_REFERRAL_REL,
  MONDAY_REFERRAL_URL,
  PDF_LINK_LIFETIME_DAYS,
} from '../../lib/integrations/monday.js'

/**
 * The monday.com guide hands owners a Make blueprint to import. It has to be
 * a file Make accepts, carry nothing from the account it was drafted in, and
 * map only keys Formy really sends; api/tests/Feature/Integrations/
 * MondayMakeBlueprintPayloadTest.php checks the same mappings against the
 * payload the Make card builds.
 *
 * The module keys come from Make's own module catalogue: "Create an Item" in
 * version 2 of the monday.com app is `monday:createItem2V2`. Version 1 lost
 * support on 2026-05-01, so a v1 key here would import a module that no longer
 * runs.
 */

const clientRoot = fileURLToPath(new URL('../../', import.meta.url))
const repoRoot = join(clientRoot, '..')
const blueprintFile = join(clientRoot, 'public', MONDAY_BLUEPRINT_PATH)
const blueprint = JSON.parse(readFileSync(blueprintFile, 'utf8'))

// Every top-level key the Make card can send (AbstractIntegrationHandler::
// formatWebhookData, then ExternalAutomationIntegration::shapeWebhookData).
const MAKE_PAYLOAD_KEYS = new Set([
  'form_id', 'form_title', 'form_slug', 'data', 'submission_id',
  'edit_link', 'attribution', 'pdf_url', 'pdf_base64',
])
// Present on every response, so safe for a required field such as the item name.
const ALWAYS_SENT = new Set(['form_id', 'form_title', 'form_slug', 'data', 'submission_id'])

const mappedKeys = (value: unknown) =>
  [...JSON.stringify(value).matchAll(/\{\{1\.([a-z_]+)/g)].map(([, key]) => key)

describe('the monday.com Make blueprint', () => {
  it('is the committed file the guide links to, small enough for Make', () => {
    expect(MONDAY_BLUEPRINT_PATH).toBe(`/files/${MONDAY_BLUEPRINT_FILE_NAME}`)
    expect(MONDAY_BLUEPRINT_FILE_NAME).toMatch(/\.blueprint\.json$/)
    expect(existsSync(blueprintFile)).toBe(true)
    // Make refuses a blueprint of 2 MB or more.
    expect(statSync(blueprintFile).size).toBeLessThan(2 * 1024 * 1024)
    // The download tile states the size; keep it true to the file.
    expect(`${Math.round(statSync(blueprintFile).size / 1024)}KB`).toBe(MONDAY_BLUEPRINT_SIZE_LABEL)
  })

  it('is an instant scenario: Custom webhook, then monday.com Create an Item (v2)', () => {
    expect(blueprint.name).toBe('Formy → monday.com')
    expect(blueprint.metadata.instant).toBe(true)
    expect(blueprint.flow.map((module: { id: number }) => module.id)).toEqual([1, 2])

    const [webhook, createItem] = blueprint.flow
    expect(webhook).toMatchObject({ module: 'gateway:CustomWebHook', version: 1 })
    expect(createItem).toMatchObject({ module: 'monday:createItem2V2', version: 2 })
    expect(createItem.mapper.create_labels_if_missing).toBe(false)
  })

  it('carries nothing from the account it was drafted in', () => {
    const [webhook, createItem] = blueprint.flow

    // The importer creates their own webhook and monday.com connection, and
    // picks their own board and group.
    expect(webhook.parameters).not.toHaveProperty('hook')
    expect(createItem.parameters).not.toHaveProperty('__IMTCONN__')
    for (const key of ['boardId', 'groupId', 'columnIds', 'columnValues']) {
      expect(createItem.mapper, key).not.toHaveProperty(key)
    }
    expect(blueprint.metadata).not.toHaveProperty('zone')
    expect(JSON.stringify(blueprint)).not.toMatch(/restore|hook\.[a-z0-9]+\.make\.com|https?:\/\/(?!monday)/)
  })

  it('maps only keys Formy sends, and names the item from keys that are always there', () => {
    const keys = mappedKeys(blueprint.flow)
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) expect(MAKE_PAYLOAD_KEYS.has(key), key).toBe(true)

    const nameKeys = mappedKeys(blueprint.flow[1].mapper.name)
    expect(nameKeys).toEqual(['form_title', 'submission_id'])
    for (const key of nameKeys) expect(ALWAYS_SENT.has(key), key).toBe(true)
  })
})

describe('facts the guide states', () => {
  it('promises the PDF link lifetime the API actually signs', () => {
    const config = readFileSync(join(repoRoot, 'api/config/pdf.php'), 'utf8')
    const line = config.match(/'download_url_ttl_seconds'\s*=>\s*\(int\)\s*env\('FORMY_PDF_DOWNLOAD_URL_TTL_SECONDS',\s*([^)]+)\)/)

    expect(line, 'download_url_ttl_seconds default moved').not.toBeNull()
    expect(line![1].replace(/\s+/g, '')).toBe(`${PDF_LINK_LIFETIME_DAYS}*24*60*60`)

    // Production would override the default here if it ever did.
    const terraform = readdirSync(join(repoRoot, 'infra/terraform'))
      .filter((file) => file.endsWith('.tf'))
      .map((file) => readFileSync(join(repoRoot, 'infra/terraform', file), 'utf8'))
      .join('\n')
    expect(terraform).not.toContain('FORMY_PDF_DOWNLOAD_URL_TTL_SECONDS')
  })

  it('discloses the partner link on every placement', () => {
    expect(MONDAY_REFERRAL_URL).toBe('https://try.monday.com/j6s45bdg8eik')
    expect(MONDAY_REFERRAL_REL.split(' ')).toEqual(expect.arrayContaining(['sponsored', 'noopener']))
    expect(MONDAY_REFERRAL_DISCLOSURE).toBe('גילוי נאות: Formy היא שותפה של monday.com ועשויה לקבל עמלה על הרשמה דרך הקישור.')
  })

  it('keeps the guide at its integrations URL', () => {
    expect(MONDAY_GUIDE_PATH).toBe(`/integrations/${MONDAY_GUIDE_SLUG}`)
    expect(MONDAY_GUIDE_SLUG).toBe('how-to-connect-your-form-with-monday')
  })
})
