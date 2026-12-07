import { createHmac } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  ATTRIBUTION,
  DEVELOPER_DOCS_VERIFIED_AT,
  MAKE_DELIVERY,
  MCP_PROTOCOL,
  MCP_SCOPES,
  PAYMENT,
  RATE_LIMITS,
  SDK,
  SIGNING_REQUEST,
  TOKEN_ABILITIES,
  TOKEN_ROUTES,
  TOKEN_UNREACHABLE,
  UNUSED_TOKEN_ABILITIES,
  WEBHOOK,
} from '../../data/developers/facts.js'
import {
  DEVELOPERS_PATH,
  DEVELOPERS_VERIFIED_AT,
  developerDocPath,
  developerDocRef,
  developerDocs,
  developerDocsCapabilities,
  getDeveloperDoc,
} from '../../data/developers/catalog.js'
import { HUB, HUB_INTRO_HE } from '../../data/developers/hub.js'
import { DEVELOPER_UI_LABELS } from '../../data/developers/ui-labels.js'
import { DEVELOPER_FIGURES } from '../../data/developers/figures.js'
import { SIGNATURE_TEST_VECTOR } from '../../data/developers/pages/webhooks.js'
import { collectDeveloperStrings, developerRichTextLinks, parseDeveloperRichText } from '../../lib/developers/rich-text.js'
import { contentProvenanceNoteEn, englishDateLabel } from '../../lib/seo/content-provenance-note.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { INDEXABLE_DYNAMIC_ROUTE_FAMILIES, INDEXABLE_STATIC_MARKETING_PATHS } from '../../lib/seo/indexability-contract.js'
import { STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { normalizeSignupRef } from '../../lib/auth/signup-ref.js'
import { productionAuthorityGeneration } from '../support/authority-generation'
import keywordMap from '../../data/seo/keyword-map.json'

// SEO + GEO plan item #32: the developer docs at /developers. Every route,
// ability, limit, header, event and scope the pages state is pinned here to the
// code that enforces it, so the docs cannot drift from the product the way
// docs/api-reference did (it said tokens with forms-read could list and export
// submissions; every submission route answers a token with 404).

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const he = JSON.parse(read('client/i18n/lang/he.json'))
const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], he)

const pages = Object.fromEntries(await Promise.all(developerDocs.map(async (doc) => [
  doc.slug,
  (await import(`../../data/developers/pages/${doc.slug}.js`)).default,
])))

/** `'open.forms.show' => [...]` entries of api/config/sanctum-routes.php, normalised. */
function sanctumMap() {
  const source = read('api/config/sanctum-routes.php')
  const cases = Object.fromEntries([...read('api/app/Enums/AccessTokenAbility.php').matchAll(/case (\w+) = '([^']+)';/g)].map((m) => [m[1], m[2]]))
  const body = source.slice(source.indexOf("'abilities' => ["))
  const entries: Record<string, unknown> = {}
  const keys = [...body.matchAll(/'(open\.[a-z.-]+)'\s*=>/g)]
  keys.forEach((match, index) => {
    const end = index + 1 < keys.length ? keys[index + 1].index : body.length
    const chunk = body.slice(match.index! + match[0].length, end)
    const abilities = [...chunk.matchAll(/AccessTokenAbility::(\w+)->value/g)].map((m) => cases[m[1]])
    if (/'any'\s*=>/.test(chunk)) entries[match[1]] = { any: abilities }
    else if (/'all'\s*=>/.test(chunk)) entries[match[1]] = { all: abilities }
    else entries[match[1]] = abilities.length === 1 ? abilities[0] : { all: abilities }
  })
  return { entries, cases }
}

describe('token abilities, pinned to the code', () => {
  const { entries, cases } = sanctumMap()

  it('lists exactly the /open routes api/config/sanctum-routes.php opens to a token, with the same ability', () => {
    const documented = TOKEN_ROUTES.filter((route) => route.name)
    expect(Object.fromEntries(documented.map((route) => [route.name, route.ability]))).toEqual(entries)
    for (const route of documented) expect(route.path.startsWith('/open/'), route.name).toBe(true)
  })

  it('offers the five abilities the token dialog offers, and names the two nothing checks', () => {
    expect([...TOKEN_ABILITIES, ...UNUSED_TOKEN_ABILITIES].sort()).toEqual(Object.values(cases).sort())
    const dialog = read('client/composables/query/useTokens.js')
    for (const ability of UNUSED_TOKEN_ABILITIES) expect(dialog).toMatch(new RegExp(`name: '${ability}',\\s*assignable: false`))
    expect(JSON.stringify(entries)).not.toMatch(/workspace-users-/)
  })

  it('names the /external routes and their abilities as api/routes/api-external.php declares them', () => {
    const external = read('api/routes/api-external.php')
    const documented = TOKEN_ROUTES.filter((route) => !route.name)
    expect(documented.every((route) => route.path.startsWith('/external/'))).toBe(true)
    // Every ability middleware in the file is one the docs name.
    const used = new Set([...external.matchAll(/ability:([a-z-]+)/g)].map((m) => m[1]))
    expect(new Set(documented.map((route) => route.ability).filter(Boolean))).toEqual(used)
    // validate takes any token; the signing request needs forms-write.
    expect(external).toMatch(/Route::get\('validate', ValidateAuthController::class\)\s*->name\('external\.validate'\)/)
    expect(external).toMatch(/signing-requests', CreateSigningRequestController::class\)\s*->middleware\('ability:forms-write'\)/)
    expect(external).toMatch(/forms\/\{form\}\/fields', FormFieldsController::class\)\s*->middleware\('ability:forms-read'\)/)
    expect(external).toMatch(/Route::prefix\('make'\)\s*->name\('make\.'\)\s*->middleware\('ability:manage-integrations'\)/)
    expect(documented).toHaveLength([...external.matchAll(/Route::(get|post|delete)\(/g)].length)
  })

  it('says a token gets 404 for every submission route, export and its status included', () => {
    for (const item of TOKEN_UNREACHABLE) {
      for (const name of item.routes) expect(entries, name).not.toHaveProperty(name)
    }
    expect(read('api/app/Http/Middleware/AuthenticateWithJwtOrSanctum.php')).toContain('throw new NotFoundHttpException();')
    const api = pages.api
    const text = collectDeveloperStrings(api).join('\n')
    expect(text).toContain('No token can read, export or delete submissions')
  })
})

describe('limits and behaviour, pinned to the code', () => {
  it('states the rate limits the API enforces', () => {
    expect(read('api/app/Providers/RouteServiceProvider.php')).toMatch(new RegExp(`RateLimiter::for\\('api', function \\(Request \\$request\\) \\{\\s*return Limit::perMinute\\(${RATE_LIMITS.externalPerMinute}\\)`))
    expect(read('api/app/Http/Kernel.php')).toMatch(/'api-external' => \[\s*\\Illuminate\\Routing\\Middleware\\ThrottleRequests::class \. ':api',/)
    const formy = read('api/config/formy.php')
    expect(formy).toContain(`'api_authenticated_per_minute' => (int) env('FORMY_THROTTLE_API_AUTHENTICATED_PER_MINUTE', ${RATE_LIMITS.openPerEndpointPerMinute})`)
    expect(formy).toContain(`'create_per_minute' => (int) env('FORMY_MVP_THROTTLE_WORKSPACES_CREATE_PER_MINUTE', ${RATE_LIMITS.workspaceCreatePerMinute})`)
    expect(formy).toContain(`'write_per_minute' => (int) env('FORMY_MVP_THROTTLE_DASHBOARD_WRITE_PER_MINUTE', ${RATE_LIMITS.dashboardWritePerMinute})`)
    // Production overrides none of them.
    const infra = readdirSync(resolve(repoRoot, 'infra/terraform')).filter((file) => file.endsWith('.tf')).map((file) => read(`infra/terraform/${file}`)).join('\n')
    expect(infra).not.toMatch(/FORMY_THROTTLE_API_|FORMY_MVP_THROTTLE_/)
  })

  it('describes webhooks as the handler and the delivery job send them', () => {
    const handler = read('api/app/Integrations/Handlers/WebhookIntegration.php')
    expect(handler).toContain(`EVENT_SUBMISSION_CREATED = '${WEBHOOK.eventCreated}'`)
    expect(handler).toContain(`EVENT_SUBMISSION_UPDATED = '${WEBHOOK.eventUpdated}'`)
    expect(handler).toContain(`USER_AGENT = '${WEBHOOK.userAgent}'`)
    expect(handler).toContain(`DELIVERY_TIMEOUT_SECONDS = ${WEBHOOK.timeoutSeconds};`)
    expect(handler).toContain(`'webhook_secret' => 'nullable|string|min:${WEBHOOK.secretMinLength}'`)
    expect(handler).toContain(`count($value) > ${WEBHOOK.maxCustomHeaders}`)
    expect(handler).toContain(`strlen($headerValue) > ${WEBHOOK.maxHeaderLength}`)
    expect(handler).toContain("'t=%d,v1=%s'")
    expect(handler).toContain("hash_hmac('sha256', $timestamp . '.' . $payload, $secret)")
    expect(handler).toContain("return 'sha256=' . hash_hmac('sha256', $payload, $secret);")
    const blocked = handler.slice(handler.indexOf('BLOCKED_HEADERS = ['), handler.indexOf('];', handler.indexOf('BLOCKED_HEADERS = [')))
    const declared = [...blocked.matchAll(/'([^']+)'/g)].map((m) => m[1].toLowerCase())
    expect([...new Set(declared)].sort()).toEqual([...new Set(WEBHOOK.blockedHeaders.map((h) => h.toLowerCase()))].sort())

    const job = read('api/app/Jobs/Integrations/DeliverWebhookJob.php')
    expect(job).toContain(`ATTEMPT_SCHEDULE = [${WEBHOOK.attemptScheduleSeconds.join(', ')}];`)
    expect(job).toContain(`RETRYABLE_STATUSES = [${WEBHOOK.retryableStatuses.join(', ')}];`)
    expect(job).toContain('return $gap + random_int(0, intdiv($gap, 10));')
    expect(read('api/app/Service/Security/PublicWebhookUrl.php')).toContain("$options = ['allow_redirects' => false];")
    expect(read('api/app/Listeners/Forms/FormIntegrationsEventListener.php')).toContain("now()->addDay()")

    const files = read('api/app/Service/Forms/ExternalSubmissionFileLinkPolicy.php')
    expect(files).toContain(`DEFAULT_EXPIRATION_HOURS = ${WEBHOOK.fileLinkHoursDefault};`)
    for (const hours of WEBHOOK.fileLinkHoursOptions) expect(files).toMatch(new RegExp(`\\b${hours},`))
    expect(read('api/config/pdf.php')).toContain(`env('FORMY_PDF_DOWNLOAD_URL_TTL_SECONDS', ${WEBHOOK.pdfLinkDays} * 24 * 60 * 60)`)
  })

  it('leaves the PDF file out of a Make delivery past the size MakeIntegration allows', () => {
    const make = read('api/app/Integrations/Handlers/MakeIntegration.php')
    expect(make).toContain(`MAX_INLINE_PDF_BYTES = ${MAKE_DELIVERY.inlinePdfMaxMb} * 1024 * 1024;`)
    expect(make).toContain("unset($data['pdf_base64']);")
    expect(collectDeveloperStrings(pages.automation).join('\n')).toContain(`above ${MAKE_DELIVERY.inlinePdfMaxMb} MB`)
  })

  it('lists the 16 campaign parameters SubmissionAttribution records, in order', () => {
    const source = read('api/app/Service/Forms/SubmissionAttribution.php')
    const declared = [...source.slice(source.indexOf('PARAMETERS = ['), source.indexOf('];', source.indexOf('PARAMETERS = ['))).matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
    expect(declared).toEqual([...ATTRIBUTION.parameters])
    expect(source).toContain(`MAX_VALUE_LENGTH = ${ATTRIBUTION.maxValueLength};`)
    expect(read('api/app/Integrations/Handlers/AbstractIntegrationHandler.php')).toContain("$data['attribution'] = $attribution;")
  })

  it('keeps the payment object off every developer page until payments in forms launch, with its facts still matching the code', () => {
    // Tomer Gal, 2026-10-24: like the public OpenAPI spec, no page describes `payment` before payments in
    // forms launch. PAYMENT stays pinned to PaymentFacts and FormPayment, ready for that day.
    const facts = read('api/app/Service/Payments/PaymentFacts.php')
    const payload = facts.slice(facts.indexOf('public static function payload('), facts.indexOf('public static function sample('))
    expect([...payload.matchAll(/^ {12}'([a-z0-9_]+)' =>/gm)].map((m) => m[1])).toEqual([...PAYMENT.keys])
    expect([...payload.matchAll(/^ {16}'([a-z0-9_]+)' =>/gm)].map((m) => m[1])).toEqual([...PAYMENT.documentKeys])

    const model = read('api/app/Models/Payments/FormPayment.php')
    const statusList = model.slice(model.indexOf('STATUSES = ['), model.indexOf('];', model.indexOf('STATUSES = [')))
    const statuses = [...statusList.matchAll(/self::(STATUS_[A-Z_]+)/g)]
      .map((m) => model.match(new RegExp(`const ${m[1]} = '([a-z_]+)';`))?.[1])
    expect(statuses).toEqual([...PAYMENT.statuses])

    expect(read('api/app/Integrations/Handlers/AbstractIntegrationHandler.php')).toContain("$data['payment'] = $payment;")

    // `provider`, `status`, `amount`, `currency`, `document`, `paid`, `expired` and `cancelled`, and the
    // document's `type`, `number` and `url`, are ordinary words on these pages; these name only a payment.
    const paymentOnly = ['test_mode', 'product_name', 'installments', 'transaction_id', 'approval_number', 'card_last4', 'card_brand', 'paid_at', 'awaiting_payment', 'needs_review']
    expect(paymentOnly.filter((name) => ![...PAYMENT.keys, ...PAYMENT.statuses].includes(name))).toEqual([])
    for (const [slug, page] of Object.entries(pages)) {
      const text = collectDeveloperStrings(page).join('\n')
      expect(text, slug).not.toMatch(/payment/i)
      for (const name of paymentOnly) expect(text, `${slug}: ${name}`).not.toContain(name)
    }
    expect(pages.webhooks.sections.map((section: { id: string }) => section.id)).not.toContain('payment')
  })

  it('names the embed SDK\'s events and global as the script and the form send them', () => {
    const sdk = read('client/public/widgets/formy-sdk.js')
    const bridge = read('client/lib/sdk/useSdkBridge.js')
    for (const event of SDK.events) {
      expect(sdk, event).toMatch(new RegExp(`: '${event}',`))
      expect(bridge, event).toMatch(new RegExp(`: '${event}',`))
    }
    expect(sdk).toContain(`global.${SDK.globalName} = formy`)
    expect(sdk).toContain(`global.${SDK.legacyGlobalName} = formy`)
    expect(sdk).toContain(`}, ${SDK.handshakeTimeoutMs})`)
    expect(sdk).toContain(`}, ${SDK.commandTimeoutMs})`)
    // One submission is relayed twice: the legacy message and the bridge event.
    expect(sdk).toContain("if (data.type === 'form-submitted') {")
    expect(read('client/lib/forms/composables/useFormManager.js')).toContain("type: 'form-submitted',")
    expect(read('client/components/open/forms/OpenCompleteForm.vue')).toContain('sdkBridge?.onSubmitSuccess({')
    // create() builds a relative address, so it only works on Formy's own pages.
    expect(sdk).toContain('let url = `/forms/${slug}`')
    expect(read('client/components/pages/forms/show/EmbedCode.vue')).toContain("/widgets/formy-sdk.min.js")
  })

  it('states the signing request\'s limits as its request and config enforce them', () => {
    const request = read('api/app/Http/Requests/External/CreateSigningRequestRequest.php')
    expect(request).toContain(`'email' => ['required', 'email:filter', 'max:${SIGNING_REQUEST.emailMaxLength}']`)
    expect(request).toContain(`'data' => ['nullable', 'array', 'max:${SIGNING_REQUEST.dataMaxKeys}']`)
    expect(request).not.toMatch(/'name' =>/)
    expect(read('api/config/signing.php')).toContain(`env('FORMY_SIGNING_MAX_INVITES_PER_HOUR', ${SIGNING_REQUEST.invitationsPerWorkspacePerHour})`)
    expect(read('api/app/Service/Forms/Submissions/SubmissionRevision.php')).toContain("throw new \\App\\Exceptions\\FormRevisionException('form_revision_required', 428);")
  })

  it('describes the MCP server as api/config/mcp.php and the client profiles configure it', () => {
    const mcp = read('api/config/mcp.php')
    expect(mcp).toContain(`'request_versions' => ['${MCP_PROTOCOL.requestVersions.join("', '")}']`)
    expect(mcp).toContain(`'initialize_versions' => ['${MCP_PROTOCOL.initializeVersions.join("', '")}']`)
    expect(mcp).toContain(`'access_token_seconds' => ${MCP_PROTOCOL.accessTokenSeconds},`)
    expect(mcp).toContain(`'authorization_code_seconds' => ${MCP_PROTOCOL.authorizationCodeSeconds},`)
    expect(mcp).toContain(`'max_body_bytes' => ${MCP_PROTOCOL.maxBodyBytes},`)
    expect(mcp).toContain(`'requests_per_ip_per_minute' => ${MCP_PROTOCOL.requestsPerIpPerMinute},`)
    for (const [scope, value] of Object.entries(MCP_PROTOCOL.oauthThrottle)) expect(mcp).toMatch(new RegExp(`'${scope}' => ${value},`))
    // The advertised scopes are the union of the reviewed profiles' ceilings.
    const profiles = JSON.parse(read('infra/terraform/mcp-client-profiles.json')) as Array<{ scope_ceiling: string[] }>
    const advertised = [...new Set(profiles.flatMap((profile) => profile.scope_ceiling))].sort()
    expect(MCP_SCOPES.map((scope) => scope.scope).sort()).toEqual(advertised)
    for (const scope of MCP_SCOPES) {
      if (scope.label) expect(lookup(scope.label), scope.scope).toBe(DEVELOPER_UI_LABELS[scope.label].label)
    }
    // At native entitlement generation 0 authoring stays hidden and the page
    // says read-only; production runs 1 since the activation, and the committed
    // Terraform default says so, so the page describes drafts and approvals.
    expect(read('api/config/native-entitlements.php')).toContain("env('FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION', 0)")
    if (productionAuthorityGeneration() === 0) {
      expect(collectDeveloperStrings(pages.mcp).join('\n')).toContain('read-only today')
    } else {
      const text = collectDeveloperStrings(pages.mcp).join('\n')
      expect(text).not.toContain('read-only today')
      expect(text).not.toMatch(/switched off/)
      expect(text).toContain('never a form that is already published')
      expect(MCP_SCOPES.map((scope) => scope.grants).join('\n')).not.toMatch(/switched off/)
    }
  })
})

describe('the pages', () => {
  it('quotes every Formy label exactly as the product renders it', () => {
    for (const [key, entry] of Object.entries(DEVELOPER_UI_LABELS)) {
      if (key.startsWith('ui:')) {
        expect(read((entry as { source: string }).source), key).toContain((entry as { label: string }).label)
      } else {
        expect(lookup(key), key).toBe((entry as { label: string }).label)
      }
    }
  })

  it('parses every string, and links only to pages that exist', () => {
    const routes = new Set(INDEXABLE_STATIC_MARKETING_PATHS)
    const known = (path: string) => {
      const clean = path.split('#')[0]
      if (routes.has(clean)) return true
      if (clean.startsWith('/developers/')) return Boolean(getDeveloperDoc(clean.slice('/developers/'.length)))
      if (clean.startsWith('/integrations/')) return existsSync(resolve(clientRoot, 'pages/integrations/[slug].vue'))
      return ['/open-source', '/settings/mcp'].includes(clean)
    }
    const strings = [
      ...Object.values(pages).flatMap((page) => collectDeveloperStrings(page)),
      ...collectDeveloperStrings(HUB),
      ...collectDeveloperStrings(DEVELOPER_FIGURES),
    ]
    for (const text of strings) {
      expect(() => parseDeveloperRichText(text), text).not.toThrow()
      for (const link of developerRichTextLinks(text)) {
        if (link.startsWith('/')) expect(known(link), `${link} in "${text.slice(0, 60)}"`).toBe(true)
      }
      expect(text, 'unparsed label').not.toMatch(/\[\[(?!ext:)[^\]]*$/)
    }
    for (const page of Object.values(pages)) {
      for (const item of page.related) expect(known(item.to), item.to).toBe(true)
      for (const section of page.sections) {
        for (const block of section.blocks) {
          if (block.figure) expect(existsSync(resolve(clientRoot, `public${block.figure.webp}`)), block.figure.webp).toBe(true)
        }
      }
    }
    for (const link of HUB_INTRO_HE.noCodeLinks) expect(known(link.to), link.to).toBe(true)
  })

  it('answers first, and gives every page the sections, FAQ and related links the template renders', () => {
    for (const doc of developerDocs) {
      const page = pages[doc.slug]
      expect(page.answer.length, doc.slug).toBeGreaterThanOrEqual(1)
      expect(page.answer[0].length, doc.slug).toBeGreaterThan(120)
      expect(page.facts.length, doc.slug).toBeGreaterThanOrEqual(4)
      expect(page.sections.length, doc.slug).toBeGreaterThanOrEqual(4)
      expect(new Set(page.sections.map((section: { id: string }) => section.id)).size).toBe(page.sections.length)
      expect(page.sections.map((section: { id: string }) => section.id)).not.toContain('faq')
      expect(page.faq.length, doc.slug).toBeGreaterThanOrEqual(4)
      for (const item of page.faq) expect(item.answer.length, item.question).toBeGreaterThan(60)
      expect(page.related.length, doc.slug).toBeGreaterThanOrEqual(3)
    }
  })

  it('publishes nothing internal: no infrastructure names, keys or hosts', () => {
    const text = [
      ...Object.values(pages).flatMap((page) => collectDeveloperStrings(page)),
      ...collectDeveloperStrings(HUB),
      ...collectDeveloperStrings(HUB_INTRO_HE),
      ...collectDeveloperStrings(developerDocs),
    ].join('\n')
    expect(text).not.toMatch(/\b(?:arn:aws|amazonaws|secretsmanager|us-east-1|formy\.local|tf_var|paddle|terraform|redis|horizon|sentry)\b|\.internal\b/i)
    // Environment-variable names stay in the code; the pages describe behaviour.
    // The two allowed are the reader's own shell variables in the examples.
    const readerVariables = new Set(['FORMY_TOKEN', 'FORMY_WEBHOOK_SECRET'])
    const envNames = [...text.matchAll(/\b(?:FORMY|GOOGLE|SHEETS|MCP|NUXT|APP|DB|AWS)_[A-Z0-9_]{3,}\b/g)].map((m) => m[0])
    expect(envNames.filter((name) => !readerVariables.has(name))).toEqual([])
    expect(text).not.toMatch(/93\.184\.216\.34|127\.0\.0\.1|localhost/)
  })

  it('publishes a signature test vector that verifies', () => {
    const { secret, timestamp, body, v1, legacy } = SIGNATURE_TEST_VECTOR
    expect(createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')).toBe(v1)
    expect(createHmac('sha256', secret).update(body).digest('hex')).toBe(legacy)
  })
})

describe('the catalog and its registration', () => {
  it('keeps one honest record per page', () => {
    expect(new Set(developerDocs.map((doc) => doc.slug)).size).toBe(developerDocs.length)
    for (const doc of developerDocs) {
      expect(existsSync(resolve(clientRoot, `data/developers/pages/${doc.slug}.js`)), doc.slug).toBe(true)
      expect(doc.metaTitle.endsWith(' | Formy'), doc.metaTitle).toBe(true)
      expect(doc.metaTitle.length, doc.metaTitle).toBeLessThanOrEqual(60)
      expect(doc.metaDescription.length, doc.slug).toBeGreaterThanOrEqual(110)
      expect(doc.metaDescription.length, doc.slug).toBeLessThanOrEqual(160)
      expect(doc.provenance).toEqual({
        capabilities: expect.any(Array),
        lastVerified: DEVELOPER_DOCS_VERIFIED_AT,
        author: 'tomer-gal',
        approvedBy: STANDING_APPROVAL.approval,
      })
      expect(doc.sitemapLabel).toMatch(/[\u05d0-\u05ea]/)
      expect(normalizeSignupRef(developerDocRef(doc.slug))).toBe(`developers_${doc.slug.replaceAll('-', '_')}`)
    }
    expect(normalizeSignupRef('developers')).toBe('developers')
    expect(read('api/app/Service/Acquisition/SignupRefAttribution.php')).toMatch(/'developers',/)
  })

  it('is registered for the sitemap, the HTML sitemap, provenance, llms.txt and the keyword map', () => {
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(DEVELOPERS_PATH)
    expect(INDEXABLE_DYNAMIC_ROUTE_FAMILIES).toContain('/developers/*')
    expect(read('client/pages/sitemap.vue')).toContain("'/developers':")
    expect(STATIC_PAGE_PROVENANCE[DEVELOPERS_PATH].lastVerified).toBe(DEVELOPERS_VERIFIED_AT)
    expect([...STATIC_PAGE_PROVENANCE[DEVELOPERS_PATH].capabilities].sort()).toEqual(developerDocsCapabilities().sort())
    const llms = read('client/public/llms.txt')
    expect(llms).toContain('https://formy.co.il/developers\n')
    for (const doc of developerDocs) expect(llms).toContain(`https://formy.co.il${developerDocPath(doc.slug)}`)
    const cluster = (keywordMap as any).clusters.find((item: { id: string }) => item.id === 'developers')
    expect(cluster.status).toBeUndefined()
    expect(cluster.keywords.every((keyword: { status: string }) => keyword.status === 'live')).toBe(true)
    expect(read('client/scripts/seo/page-provenance-inventory.mjs')).toContain("catalogPages('developers', '/developers/', developerDocs")
    expect(read('client/scripts/generate-sitemap-lastmod.mjs')).toContain("{ prefix: '/developers/', dirs: ['client/data/developers/pages'], ext: '.js' }")
  })

  it('serves English documents, with the Hebrew chrome and introduction marked as Hebrew', () => {
    for (const page of ['client/pages/developers/index.vue', 'client/pages/developers/[slug].vue']) {
      const source = read(page)
      expect(source, page).toContain("useHead({ htmlAttrs: { lang: 'en', dir: 'ltr' } })")
      expect(source, page).toContain("layout: 'developers'")
      expect(source, page).toContain("ogLocale: 'en_US'")
      expect((source.match(/<h1\b/g) || []).length, page).toBe(1)
    }
    const layout = read('client/layouts/developers.vue')
    expect(layout.match(/lang="he"\s+dir="rtl"/g)).toHaveLength(2)
    expect(read('client/pages/developers/index.vue')).toMatch(/lang="he"\s+dir="rtl"/)
    expect(HUB_INTRO_HE.paragraphs.every((paragraph) => /[\u05d0-\u05ea]/.test(paragraph))).toBe(true)
    expect(read('client/components/global/CookieConsentBanner.vue')).toMatch(/lang="he"\s+dir="rtl"/)
  })

  it('says the English provenance note with the same facts as the Hebrew one', () => {
    expect(englishDateLabel('2026-10-17')).toBe('17 October 2026')
    expect(englishDateLabel('2026-02-30')).toBe('')
    expect(contentProvenanceNoteEn({ lastVerified: '2026-10-17', byline: true }).text)
      .toBe('Tomer Gal, Co-founder and CTO of Formy, is responsible for this page, and AI tools helped with the draft and research. Facts about Formy were checked against the product on 17 October 2026.')
    expect(contentProvenanceNoteEn({ lastVerified: null, byline: true }).text).toBe('Tomer Gal, Co-founder and CTO of Formy, is responsible for this page, and AI tools helped with the draft and research.')
    expect(contentProvenanceNoteEn({ lastVerified: null }).text).toBe('This page was written with AI assistance.')
    expect(contentProvenanceNoteEn({ approval: { kind: 'approved', on: '2026-11-27', scope: 'page' } }).text)
      .toBe('This page was written with AI assistance. Tomer Gal, Co-founder and CTO of Formy, approved the publication of this page on 27 November 2026.')
  })

  it('is linked from the capability pages whose technical side it documents', () => {
    const inbound: Record<string, string[]> = {
      '/developers/webhooks': ['client/pages/features/webhooks.vue'],
      '/developers/mcp': ['client/pages/features/ai-assistants.vue'],
      '/developers/prefill': ['client/pages/features/prefilled-links.vue'],
      '/developers/embed': ['client/pages/features/embed-forms.vue', 'client/pages/features/conversion-tracking.vue'],
      '/developers/automation': ['client/pages/features/zapier-make-integration.vue'],
      '/developers/signing-requests': ['client/pages/features/send-for-signature.vue'],
      '/developers/api': ['client/pages/features/responses-and-exports.vue'],
    }
    for (const [target, sources] of Object.entries(inbound)) {
      for (const source of sources) expect(read(source), `${source} -> ${target}`).toContain(`to="${target}"`)
    }
  })
})
