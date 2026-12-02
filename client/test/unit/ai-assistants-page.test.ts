import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import { knowledgeCapabilities } from '../../data/capability-knowledge/index.js'
import * as pageData from '../../data/seo/ai-assistants.js'
import { MCP_VENDORS } from '../../lib/mcp/vendors.js'
import { SIMPLE_MCP_ACCOUNT_GRANTS, SIMPLE_MCP_LEVELS } from '../../lib/mcp/simple-consent.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import { productionAuthorityGeneration } from '../support/authority-generation'

/*
 * /features/ai-assistants is the page assistants are meant to cite when asked
 * whether Formy connects to ChatGPT or Claude. Before it existed every answer
 * said there was no direct connection. So every fact it states is pinned here
 * to what makes it true: the assistants to the reviewed OAuth client profiles,
 * the limits to api/config/mcp.php, the authoring boundary (drafts only,
 * publishing on approval, never a published form) to the native entitlement
 * switch that exposes the authoring tools and to the code that refuses live
 * forms, and every quoted label to the Hebrew the product renders. When one of
 * them changes, this test fails before the page says something untrue.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  AI_ASSISTANTS_CAPABILITIES,
  AI_ASSISTANTS_PATH,
  AI_ASSISTANTS_PUBLISHED_AT,
  AI_ASSISTANTS_VERIFIED_AT,
  ASSISTANT_GUIDES,
  CAPABILITY_ROWS,
  CONSENT_CHOICES,
  FAQ_ITEMS,
  MCP_DISCOVERY,
  MCP_LIMITS,
  MCP_SERVER_URL,
  MCP_SETTINGS_PATH,
  NOT_SUPPORTED,
  PAGE,
  RELATED_LINKS,
  SECTION_NAV,
  SETUP_STEPS,
  UI_LABELS,
  VENDOR_SOURCES,
  partsToText,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/ai-assistants.vue'), 'utf8')
const mcpConfig = read('api/config/mcp.php')
const operationsConfig = read('api/config/mcp-operations.php')
const profiles: Array<{ id: string, redirect_uris: string[], cimd_identifiers?: string[], dynamic?: boolean }> = JSON.parse(read('infra/terraform/mcp-client-profiles.json'))

/** The integer a `'key' => <expr>,` line in a PHP config evaluates to (products of integers only). */
function phpInt(source: string, key: string): number {
  const match = source.match(new RegExp(`'${key}'\\s*=>\\s*([0-9_*\\s]+),`))
  expect(match, `${key} is no longer a literal in the config the page cites`).toBeTruthy()
  return match![1].replace(/_/g, '').split('*').map((part) => Number(part.trim())).reduce((a, b) => a * b, 1)
}

/** Every string the page renders from its data module, for copy checks. */
/**
 * Each operation manifest is `defaults` plus a list of operations that
 * override them; an operation without its own 'tool' or 'grants' inherits.
 */
function operationManifest(): Map<string, { tool?: string, grants: string[] }> {
  const manifest = new Map<string, { tool?: string, grants: string[] }>()
  const grantsIn = (text: string) => {
    const match = text.match(/'grants'\s*=>\s*\[([^\]]*)\]/)
    return match ? [...match[1].matchAll(/'([a-z.:]+)'/g)].map((grant) => grant[1]) : null
  }
  for (const file of readdirSync(resolve(repoRoot, 'api/resources/mcp/operations'))) {
    const [defaults, operations = ''] = read(`api/resources/mcp/operations/${file}`).split(/'operations'\s*=>\s*\[/)
    const defaultTool = defaults.match(/'tool'\s*=>\s*'([^']+)'/)?.[1]
    const defaultGrants = grantsIn(defaults) ?? []
    for (const chunk of operations.split(/'id'\s*=>\s*'/).slice(1)) {
      const id = chunk.slice(0, chunk.indexOf("'"))
      const ownTool = chunk.match(/'tool'\s*=>\s*(?:'([^']+)'|null)/)
      manifest.set(id, { tool: ownTool ? ownTool[1] : defaultTool, grants: grantsIn(chunk) ?? defaultGrants })
    }
  }
  return manifest
}

const grantLabel = (grant: string) => lookup(`mcp.grants.${grant.replaceAll('.', '_')}`)

function allCopy(): string {
  const strings: string[] = []
  const walk = (value: unknown) => {
    if (typeof value === 'string') strings.push(value)
    else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') Object.values(value).forEach(walk)
  }
  for (const [name, value] of Object.entries(pageData)) {
    if (typeof value !== 'function' && name !== 'UI_LABELS' && name !== 'VENDOR_SOURCES') walk(value)
  }
  return strings.join('\n')
}

describe('/features/ai-assistants states only what production does', () => {
  it('cites the production MCP resource and its discovery documents', () => {
    const domain = read('infra/terraform/variables.tf').match(/variable "domain_name"[\s\S]*?default\s*=\s*"([^"]+)"/)
    expect(domain?.[1]).toBe('formy.co.il')
    expect(read('infra/terraform/service_common.tf')).toMatch(/mcp_resource_url\s*=\s*"https:\/\/\$\{var\.domain_name\}\/mcp"/)
    expect(MCP_SERVER_URL).toBe(`https://${domain?.[1]}/mcp`)
    // deploy-prod.yml's smoke checks assert exactly these two documents after every deploy.
    const deploy = read('.github/workflows/deploy-prod.yml')
    expect(deploy).toContain('/.well-known/oauth-protected-resource/mcp')
    expect(deploy).toContain('/.well-known/oauth-authorization-server')
    expect(MCP_DISCOVERY.protectedResource).toBe(`${MCP_SERVER_URL.replace(/\/mcp$/, '')}/.well-known/oauth-protected-resource/mcp`)
    expect(MCP_DISCOVERY.authorizationServer).toBe(`${MCP_SERVER_URL.replace(/\/mcp$/, '')}/.well-known/oauth-authorization-server`)
  })

  it('lists exactly the assistants the production client profiles let sign in', () => {
    expect(ASSISTANT_GUIDES.map((guide) => guide.vendor)).toEqual([...MCP_VENDORS])
    const ids = new Set(profiles.map((profile) => profile.id))
    const covered = new Set(ASSISTANT_GUIDES.flatMap((guide) => guide.profiles))
    for (const id of covered) expect(ids.has(id), `${id} is no longer a reviewed client profile`).toBe(true)
    // Cursor's web agents have their own profile; the page and the in-product
    // guide describe the desktop app. Any other new profile is a new assistant
    // the page must describe (or a removed one it must stop promising).
    expect([...ids].filter((id) => !covered.has(id)).sort()).toEqual(['cursor-web'])
  })

  it('says Claude Code signs in by its published identity, not by dynamic registration', () => {
    const claudeCode = profiles.find((profile) => profile.id === 'claude-code')!
    expect(claudeCode.dynamic).not.toBe(true)
    expect(claudeCode.cimd_identifiers).toEqual(['https://claude.ai/oauth/claude-code-client-metadata'])
    expect(ASSISTANT_GUIDES.find((guide) => guide.vendor === 'claude-code')!.requirement).toContain('בלי רישום אוטומטי')
  })

  it('states the limits api/config/mcp.php enforces', () => {
    const day = 86400
    expect(phpInt(mcpConfig, 'max_connections_per_user')).toBe(MCP_LIMITS.connectionsPerUser)
    expect(phpInt(mcpConfig, 'max_workspaces')).toBe(MCP_LIMITS.workspacesPerConnection)
    expect(phpInt(mcpConfig, 'max_forms_per_workspace')).toBe(MCP_LIMITS.formsPerWorkspace)
    expect(phpInt(mcpConfig, 'max_fields_per_form')).toBe(MCP_LIMITS.fieldsPerForm)
    expect(phpInt(mcpConfig, 'consent_seconds')).toBe(MCP_LIMITS.consentDays * day)
    expect(phpInt(mcpConfig, 'refresh_idle_seconds')).toBe(MCP_LIMITS.refreshIdleDays * day)
    expect(phpInt(mcpConfig, 'refresh_absolute_seconds')).toBe(MCP_LIMITS.refreshAbsoluteDays * day)
    expect(phpInt(mcpConfig, 'authorization_request_seconds')).toBe(MCP_LIMITS.consentRequestMinutes * 60)
    expect(phpInt(mcpConfig, 'requests_per_user_per_minute')).toBe(MCP_LIMITS.requestsPerUserPerMinute)
    expect(phpInt(mcpConfig, 'requests_per_connection_per_minute')).toBe(MCP_LIMITS.requestsPerConnectionPerMinute)
    expect(phpInt(mcpConfig, 'max_page_size')).toBe(MCP_LIMITS.responsesPerRequest)
    // submissions.query pages through CoreSchemas::pagination(); its limit is the page's "per request".
    expect(read('api/app/Service/Mcp/Schemas/CoreSchemas.php')).toContain(`'limit' => ValueSchema::integer(1, ${MCP_LIMITS.responsesPerRequest}), 'cursor'`)
    expect(read('api/app/Service/Mcp/Schemas/DataSchemas.php')).toContain('CoreSchemas::pagination()')
    expect(phpInt(mcpConfig, 'rows')).toBe(MCP_LIMITS.exportRows)
    expect(phpInt(mcpConfig, 'retention_seconds')).toBe(MCP_LIMITS.exportRetentionMinutes * 60)
    expect(phpInt(operationsConfig, 'approval_seconds')).toBe(MCP_LIMITS.approvalMinutes * 60)
    expect(phpInt(mcpConfig, 'access_token_seconds')).toBe(300)
    expect(pageSource).toContain('אסימון גישה תקף 5 דקות')
  })

  it('says "read only" while production hides the authoring tools, and "drafts only" once it exposes them', () => {
    // Draft authoring, publishing, trashing and cancellation need native
    // entitlement authority generation 1. Production runs the committed
    // Terraform default, and no deploy can change it (see
    // productionAuthorityGeneration). At 0 those tools are hidden and the page
    // says "read only". Production has run 1 since the activation, and the page
    // says what that exposes: drafts only, publishing on approval, never a
    // published form. A rollback to 0 rewrites the page in the same commit.
    expect(read('api/config/native-entitlements.php')).toContain("env('FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION', 0)")
    if (productionAuthorityGeneration() === 0) {
      expect(PAGE.statement).toContain('מיועד לקריאה')
    } else {
      expect(PAGE.statement).not.toContain('מיועד לקריאה')
      expect(PAGE.statement).toContain('טופס שכבר פורסם הוא לא עורך')
      expect(PAGE.statement).toContain('פרסום מחכה לאישור שלכם ב-Formy')
    }
  })

  it('names production tools and the grants their contracts require', () => {
    const manifest = operationManifest()
    for (const row of CAPABILITY_ROWS) {
      for (const [operation, tool] of Object.entries(row.operations)) {
        const contract = manifest.get(operation)
        expect(contract, `${operation} is no longer an MCP operation`).toBeTruthy()
        expect(contract!.tool, operation).toBe(tool)
        for (const grant of contract!.grants) {
          expect(row.grants, `${tool} needs "${grant}", which the page must name`).toContain(grantLabel(grant))
        }
      }
    }
    // Reading answer values also needs the sensitive-data grant (SubmissionReadFields).
    expect(read('api/app/Service/Mcp/Submissions/SubmissionReadFields.php')).toContain('Grant::SensitiveDataRead')
    const answers = CAPABILITY_ROWS.find((row) => 'submissions.query' in row.operations)!
    expect(answers.grants).toContain(grantLabel('data.sensitive.read'))
    // The choice each row names on the consent screen grants everything its
    // tools need; "advanced settings" only where no one-screen choice does.
    const levels = SIMPLE_MCP_LEVELS as Record<string, readonly string[]>
    for (const row of CAPABILITY_ROWS) {
      const needed = Object.keys(row.operations).flatMap((operation) => manifest.get(operation)!.grants)
      if ('submissions.query' in row.operations) needed.push('data.sensitive.read')
      expect(Object.keys(CONSENT_CHOICES), row.ask).toContain(row.choice)
      const covering = Object.keys(levels).filter((level) => needed.every((grant) => [...levels[level], ...SIMPLE_MCP_ACCOUNT_GRANTS].includes(grant)))
      expect(row.choice, row.ask).toBe(covering[0] ?? 'advanced')
    }
    // Exports are approval-gated and their file never reaches the chat, so the
    // page lists them under what the connection does not do, not as a capability.
    expect(CAPABILITY_ROWS.some((row) => 'submissions.export' in row.operations)).toBe(false)
    expect(manifest.get('submissions.export')?.tool).toBe('formy_prepare_submission_export')
  })

  it('claims no plan gate, because there is none', () => {
    expect(read('api/config/plans.php')).not.toMatch(/mcp/i)
    const entry: any = knowledgeCapabilities.find((item: any) => item.id === 'connect-ai-assistants')
    expect(entry, 'the manifest entry the page cites').toBeTruthy()
    expect(entry.gates.map((gate: any) => gate.deployment)).toEqual(['mcp'])
    expect(AI_ASSISTANTS_CAPABILITIES).toEqual(['connect-ai-assistants'])
    expect(lookup('mcp.plan_limits')).toContain('בכל המסלולים')
  })

  it('quotes every Formy label exactly as the product renders it', () => {
    for (const [key, value] of Object.entries(UI_LABELS)) {
      expect(lookup(key), key).toBe(value)
    }
  })

  it('never offers more authoring than production exposes', () => {
    const copy = allCopy()
    expect(copy).not.toMatch(/מפרסם את הטופס בשבילכם|יוצר בשבילכם טופס|שולח לחתימה בשמכם/)
    for (const step of SETUP_STEPS) expect(partsToText(step.parts)).not.toContain('[object')
    if (productionAuthorityGeneration() === 0) {
      // While authoring is off the product hides its authoring prompt, so the page does too.
      expect(copy).not.toContain(lookup('mcp.connect.prompt_3'))
      return
    }
    // Generation 1 exposes draft creation and editing, and publishing that
    // waits for browser approval. Editing a published form is a later step:
    // the draft domain refuses any form that is not a draft, and the live
    // write grant is never named, so the page claims neither.
    const forms = read('api/resources/mcp/operations/forms.php')
    expect(read('api/app/Service/Mcp/Authoring/DraftAuthoringDomain.php')).toContain("$form->visibility !== 'draft'")
    expect(forms).toMatch(/'id' => 'forms\.visibility',[^\n]*\n\s*'classification' => 'approval_gated'/)
    expect(copy).not.toContain(lookup('mcp.grants.forms_live_write'))
    const claims = copy.split('\n').filter((text) => !NOT_SUPPORTED.includes(text))
    expect(claims.join('\n')).not.toMatch(/(?<!לא )(?:עורך|יערוך|לערוך) (?:גם )?(?:טופס|טפסים) (?:שכבר )?(?:פורסם|פורסמו|מפורסם|מפורסמים|פעיל|פעילים)/)
    expect(NOT_SUPPORTED[0]).toMatch(/^לערוך טופס שכבר פורסם\./)
    const publish = CAPABILITY_ROWS.find((row) => 'forms.visibility' in row.operations)!
    expect(publish.gets).toContain('מחכה לאישור שלכם')
    // Every permission a row names is one its tools really check: the
    // manifest's grants, plus the form-structure read that creating
    // (FormCreatePlan::GRANTS) and editing (DraftAuthoringTool) also require.
    expect(read('api/app/Service/Mcp/Lifecycle/FormCreatePlan.php')).toContain('GRANTS = [Grant::FormsDraftsWrite, Grant::FormsRead, Grant::JobsRead]')
    expect(read('api/app/Service/Mcp/Authoring/DraftAuthoringTool.php')).toContain('[Grant::FormsDraftsWrite->value, Grant::FormsRead->value, Grant::JobsRead->value]')
    const manifest = operationManifest()
    for (const row of CAPABILITY_ROWS) {
      const allowed = Object.keys(row.operations).flatMap((operation) => manifest.get(operation)!.grants)
      if ('submissions.query' in row.operations) allowed.push('data.sensitive.read')
      if (allowed.includes('forms.drafts.write')) allowed.push('forms.metadata.read')
      for (const grant of row.grants) expect(allowed.map(grantLabel), row.ask).toContain(grant)
    }
  })
})

describe('/features/ai-assistants page contract', () => {
  it('compiles', () => {
    const { descriptor, errors } = parse(pageSource)
    expect(errors).toEqual([])
    const compileErrors: unknown[] = []
    compile(descriptor.template!.content, { onError: (error) => compileErrors.push(error) })
    expect(compileErrors).toEqual([])
  })

  it('has one h1, dated provenance and an honest title and description', () => {
    expect(pageSource.match(/<h1\b/g)).toHaveLength(1)
    expect(pageSource).toContain('useOpnSeoMeta(')
    expect(AI_ASSISTANTS_PUBLISHED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(AI_ASSISTANTS_VERIFIED_AT).toBe('2026-11-12')
    expect(`${PAGE.title} | Formy`.length).toBeLessThanOrEqual(65)
    expect(PAGE.description.length).toBeGreaterThanOrEqual(120)
    expect(PAGE.description.length).toBeLessThanOrEqual(170)
    expect(PAGE.answer).toContain(MCP_SERVER_URL)
    expect(PAGE.answer).not.toMatch(/^(כן|לא|אפשר)\b/)
  })

  it('builds HowTo and FAQPage from the same data it shows', () => {
    expect(pageSource).toContain("'@type': 'HowTo'")
    expect(pageSource).toContain('SETUP_STEPS.map(')
    expect(pageSource).toContain('v-for="(step, index) in setupSteps"')
    expect(pageSource).toContain("'@type': 'FAQPage'")
    expect(pageSource).toContain('FAQ_ITEMS.map(')
    expect(pageSource).toContain('v-for="item in faqItems"')
    expect(pageSource).not.toMatch(/speakable|aggregateRating/)
    expect(FAQ_ITEMS.length).toBeGreaterThanOrEqual(8)
    for (const item of FAQ_ITEMS) {
      expect(item.answer.length, item.question).toBeGreaterThan(40)
    }
  })

  it('links each section from the in-page navigation', () => {
    for (const item of SECTION_NAV) {
      expect(pageSource, item.id).toContain(`id="${item.id}"`)
    }
  })

  it('dates and links the vendor documentation each guide follows', () => {
    for (const guide of ASSISTANT_GUIDES) {
      const source = VENDOR_SOURCES[guide.source as keyof typeof VENDOR_SOURCES]
      expect(source, guide.vendor).toBeTruthy()
      expect(source.url).toMatch(/^https:\/\//)
    }
  })

  it('is registered, labelled and listed where people and assistants browse', () => {
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(AI_ASSISTANTS_PATH)
    expect(staticMarketingPageSources(AI_ASSISTANTS_PATH)).toContain('client/data/seo/ai-assistants.js')
    expect(readFileSync(resolve(clientRoot, 'pages/sitemap.vue'), 'utf8')).toContain(`'${AI_ASSISTANTS_PATH}':`)
    expect(readFileSync(resolve(clientRoot, 'public/llms.txt'), 'utf8')).toContain(`https://formy.co.il${AI_ASSISTANTS_PATH}`)
    for (const link of RELATED_LINKS) {
      expect(link.to.startsWith('/'), link.to).toBe(true)
      expect(link.to, 'no ?ref= between marketing pages').not.toContain('?')
    }
  })

  it('is linked from the body of at least three related pages', () => {
    const linkingSources = [
      'pages/features/ai-form-builder.vue',
      'pages/features/zapier-make-integration.vue',
      'components/pages/integrations/MakeIntegrationBody.vue',
    ]
    for (const file of linkingSources) {
      expect(readFileSync(resolve(clientRoot, file), 'utf8'), file).toContain(`to="${AI_ASSISTANTS_PATH}"`)
    }
  })

  it('bylines the page with the site\'s one author record and its Person node', () => {
    expect(pageSource).toContain("import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'")
    expect(pageSource).toContain('const author = TOMER_GAL')
    expect(pageSource).toContain("authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })")
    expect(pageSource).toContain('data-testid="ai-assistants-byline"')
    expect(pageSource).toContain('rel="author"')
    expect(pageSource).toContain('{{ author.role }}')
    // The name follows the avatar, so the image is decorative and its size is fixed.
    expect(pageSource).toMatch(/<source :srcset="publicAssetUrl\(author\.photo\.avatarWebp\)" type="image\/webp">/)
    expect(pageSource).toMatch(/:src="publicAssetUrl\(author\.photo\.avatarJpg\)"\s+alt=""\s+width="24"\s+height="24"/)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain('/authors/tomer-gal')
    // The layout's note says how the page was written (R); the section keeps no approval words.
    expect(pageSource).not.toMatch(/ערך ואישר|עורך ומאשר/)
    expect(pageSource).not.toMatch(/נבדק ידנית|בדיקה ידנית של כל/)
  })

  it('sends signed-in readers to the real connections page', () => {
    expect(MCP_SETTINGS_PATH).toBe('/settings/mcp')
    expect(readFileSync(resolve(clientRoot, 'pages/settings/mcp/index.vue'), 'utf8')).toContain('McpConnectGuide')
    expect(pageSource).toContain("ctaFor('features_ai_assistants')")
  })
})

/** Width and height of a baseline or progressive JPEG, and whether it carries APP1 (Exif or XMP). */
function jpegInfo(bytes: Buffer) {
  expect(bytes.readUInt16BE(0)).toBe(0xFFD8)
  let offset = 2
  let app1 = false
  while (offset < bytes.length) {
    const marker = bytes.readUInt16BE(offset)
    const length = bytes.readUInt16BE(offset + 2)
    if (marker === 0xFFE1) app1 = true
    if (marker === 0xFFC0 || marker === 0xFFC2) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7), app1 }
    }
    offset += 2 + length
  }
  throw new Error('No SOF marker')
}

/** Width and height of a WebP, and the names of its RIFF chunks. */
function webpInfo(bytes: Buffer) {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
  expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
  const chunks: string[] = []
  let size: { width: number, height: number } | null = null
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', offset, offset + 4)
    const length = bytes.readUInt32LE(offset + 4)
    const data = offset + 8
    chunks.push(name)
    if (name === 'VP8 ') {
      size = { width: bytes.readUInt16LE(data + 6) & 0x3FFF, height: bytes.readUInt16LE(data + 8) & 0x3FFF }
    } else if (name === 'VP8L') {
      const bits = bytes.readUInt32LE(data + 1)
      size = { width: (bits & 0x3FFF) + 1, height: ((bits >> 14) & 0x3FFF) + 1 }
    } else if (name === 'VP8X') {
      size = { width: bytes.readUIntLE(data + 4, 3) + 1, height: bytes.readUIntLE(data + 7, 3) + 1 }
    }
    offset = data + length + (length % 2)
  }
  return { ...size!, chunks }
}

describe('/features/ai-assistants: real screenshots', () => {
  const {
    AI_ASSISTANTS_UPDATED_AT, DEMO_ACCOUNT, SCREENSHOTS, SCREENSHOTS_CAPTURED_AT,
  } = pageData as typeof pageData & Record<string, any>
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['guide', 'chatgpt', 'consent', 'scope', 'connection'])
    // The captures predate the authoring update; they show the consent screen,
    // which did not change, and are never dated after the page.
    expect(SCREENSHOTS_CAPTURED_AT <= AI_ASSISTANTS_UPDATED_AT).toBe(true)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/ai-assistants-[a-z-]+-he\.webp$/)
      expect(shot.jpg, key).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      const jpeg = jpegInfo(readFileSync(resolve(clientRoot, `public${shot.jpg}`)))
      const webp = webpInfo(readFileSync(resolve(clientRoot, `public${shot.webp}`)))
      expect({ width: jpeg.width, height: jpeg.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect({ width: webp.width, height: webp.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect(jpeg.app1, `${key}: Exif or XMP left in the JPEG`).toBe(false)
      expect(webp.chunks.filter((chunk) => ['EXIF', 'XMP '].includes(chunk)), key).toEqual([])
      expect(shot.alt, key).toMatch(/[\u0590-\u05FF]/)
      expect(shot.alt.length, key).toBeGreaterThan(80)
      expect(shot.caption, key).toContain('נתונים בדויים')
    }
  })

  it('says the consent and connection screenshots show a demo client, not Claude or ChatGPT', () => {
    for (const key of ['consent', 'connection']) {
      expect(SCREENSHOTS[key].caption, key).toContain(DEMO_ACCOUNT.client)
      expect(SCREENSHOTS[key].caption, key).toContain('יישום הדגמה')
    }
    // The one-screen consent quotes the labels and the summary the page renders.
    for (const key of ['mcp.consent_title', 'mcp.review_request', 'mcp.simple.level_structure', 'mcp.simple.level_responses',
      'mcp.simple.some_forms', 'mcp.simple.summary_limits', 'mcp.simple.advanced', 'mcp.simple.details', 'mcp.approve_connection', 'mcp.deny']) {
      expect(SCREENSHOTS.consent.alt, key).toContain(lookup(key))
    }
    expect(SCREENSHOTS.consent.alt).toContain(lookup('mcp.simple.summary_structure_some').replace('{name}', DEMO_ACCOUNT.client))
    expect(SCREENSHOTS.consent.alt).toContain(lookup('mcp.simple.level_legend').replace('{name}', DEMO_ACCOUNT.client))
    expect(pageSource).toContain('בלי חשבון Claude או ChatGPT')
    // The Formy labels the alt text quotes are the ones the product renders.
    expect(SCREENSHOTS.guide.alt).toContain(lookup('mcp.connect.waiting'))
    expect(SCREENSHOTS.connection.alt).toContain(lookup('mcp.status_active'))
    // The permission editor is the consent screen's advanced settings now.
    expect(SCREENSHOTS.scope.caption).toContain(`״${lookup('mcp.simple.advanced')}״`)
    expect(SCREENSHOTS.scope.alt).toContain(lookup('mcp.select_fields'))
    expect(SCREENSHOTS.scope.alt).toContain(lookup('mcp.categories.disclosure'))
    expect(SCREENSHOTS.scope.alt).toContain(lookup('mcp.select_forms'))
    for (const key of ['mcp.grants.submissions_read', 'mcp.grants.data_sensitive_read']) {
      expect(SCREENSHOTS.scope.alt, key).toContain(lookup(key))
    }
    for (const key of ['mcp.connections_title', 'mcp.view_access', 'mcp.reduce_access', 'mcp.disconnect', 'mcp.never_used']) {
      expect(SCREENSHOTS.connection.alt, key).toContain(lookup(key))
    }
    expect(SCREENSHOTS.guide.alt).toContain(lookup('mcp.connections_title'))
  })

  it('renders each one as a sized <picture> with its alt text and caption, the guide as the visible hero', () => {
    for (const [key, testid] of [['guide', 'ai-assistants-hero-figure'], ['consent', 'ai-assistants-consent-figure'],
      ['scope', 'ai-assistants-scope-figure'], ['connection', 'ai-assistants-connection-figure']]) {
      const start = pageSource.indexOf(`data-testid="${testid}"`)
      expect(start, testid).toBeGreaterThan(0)
      const block = pageSource.slice(start, pageSource.indexOf('</figure>', start))
      // Modern formats, at the width the layout shows the capture, ahead of the JPEG.
      expect(block).toMatch(new RegExp(`<CaptureSources\\s+:jpg="screenshots\\.${key}\\.jpg"\\s+:webp="screenshots\\.${key}\\.webp"\\s+sizes="[^"]+"\\s*/>\\s+<img`))
      expect(block).toContain(`:src="publicAssetUrl(screenshots.${key}.jpg)"`)
      for (const attribute of ['alt', 'width', 'height']) expect(block).toContain(`:${attribute}="screenshots.${key}.${attribute}"`)
      expect(block).toContain(`{{ screenshots.${key}.caption }}`)
      expect(block).toContain(key === 'guide' ? 'loading="eager"' : 'loading="lazy"')
    }
    expect(pageSource.indexOf('ai-assistants-hero-figure')).toBeLessThan(pageSource.indexOf('aria-label="ניווט פנים-עמוד"'))
    const chatgpt = ASSISTANT_GUIDES.find((guide) => guide.vendor === 'chatgpt') as Record<string, any>
    expect(chatgpt.screenshot).toBe('chatgpt')
    expect(pageSource).toContain(':webp="screenshots[guide.screenshot].webp"')
    expect(pageSource).toContain(':src="publicAssetUrl(screenshots[guide.screenshot].jpg)"')
  })

  it('points primaryImageOfPage at the hero and dates the page by its last change', () => {
    expect(pageSource).toContain('url: absoluteAsset(SCREENSHOTS.guide.jpg)')
    // absoluteAsset names the URL the hero <img> loads: the asset CDN's, made absolute.
    expect(pageSource).toMatch(/const absoluteAsset = \(assetPath\) => \{\s+const url = publicAssetUrl\(assetPath\)/)
    expect(pageSource).toContain('dateModified: AI_ASSISTANTS_UPDATED_AT')
    expect(pageSource).toContain('עודכן לאחרונה: <time :datetime="updatedAt">{{ updatedLabel }}</time>')
    expect(AI_ASSISTANTS_UPDATED_AT >= AI_ASSISTANTS_VERIFIED_AT).toBe(true)
    expect(AI_ASSISTANTS_UPDATED_AT >= AI_ASSISTANTS_PUBLISHED_AT).toBe(true)
    expect(pageSource).not.toMatch(/ogImage:\s*['"]\/img\/product\//)
  })
})
