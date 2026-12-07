import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import blocksTypes from '../../data/blocks_types.json'
import openFilters from '../../data/open_filters.json'
import { capabilities } from '../../data/capabilities.js'
import { CAPABILITY_ROWS, TRIAL_WITHHELD_FEATURES } from '../../data/seo/capability-directory.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { solutionPages as SOLUTION_PAGES } from '../../data/seo/solution-pages.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import * as pageData from '../../data/seo/barcode-scanner-field.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { REPEATER_ALLOWED_CHILD_TYPES } from '../../lib/forms/repeater.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { guides } from '../../data/guides/catalog.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/barcode-scanner-field is the page assistants are meant to cite
 * when asked whether a Formy form can scan a barcode or a QR code with the
 * phone's camera. Every fact it states is pinned here to what makes it true:
 * the blocks to blocks_types.json, the decoders to the field settings and the
 * scanner's own mapping, UPC-E to the library code that cannot return it, the
 * states to the components that render them, the embed to the snippets that
 * write the frame, the data to the export and Sheets rules, the plans to the
 * plan matrix, every quoted label to the Hebrew the interface renders, and the
 * structured data to the page. The scanning itself was verified on a local
 * stack on 2026-10-17 (docs/seo/briefs/features/barcode-scanner-field.md).
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)
const template = (slug: string) => JSON.parse(read(`client/data/templates/content/${slug}.json`))

const {
  BARCODE_SCANNER_FIELD_CAPABILITIES,
  BARCODE_SCANNER_FIELD_PATH,
  BARCODE_SCANNER_FIELD_PUBLISHED_AT,
  BARCODE_SCANNER_FIELD_VERIFIED_AT,
  BLOCKS,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  DECODER_LIBRARY,
  DECODERS,
  DEFAULT_DECODERS,
  FAQ_ITEMS,
  FILE_UPLOAD_TIER,
  FREE_FIELDS_PER_FORM,
  FREE_SIGNED_DOCUMENTS,
  HANDOVER_ASSET_FIELD,
  LIMIT_ROWS,
  OFFICIAL_SOURCES,
  PAGE,
  PLAN_FEATURES,
  PLAN_ROWS,
  READ_FORMAT_NAMES,
  RELATED_LINKS,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_AT,
  SECTION_NAV,
  SETUP_STEPS,
  TEMPLATE_ITEMS,
  TRIAL_NOTE,
  UI_LABELS,
  UPDATE_EXISTING_TIER,
  VERIFIED_SCANS,
  WAREHOUSE_TEMPLATE,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/barcode-scanner-field.vue'), 'utf8')
const descriptor = parse(pageSource).descriptor

/** Every string the data module exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const pageStrings = strings(Object.values(pageData))

const cameraUpload = read('client/components/forms/heavy/components/CameraUpload.vue')
const barcodeInput = read('client/components/forms/heavy/BarcodeInput.vue')
const fieldOptions = read('client/components/open/forms/fields/components/FieldOptions.vue')

describe('barcode scanner field page: facts pinned to the product', () => {
  it('offers the scan field and its QR-only block with no plan gate, in both form styles', () => {
    const barcode = (blocksTypes as Record<string, any>).barcode
    const qrcode = (blocksTypes as Record<string, any>).qrcode
    expect(barcode).toMatchObject({ title: BLOCKS.barcode.title, default_block_name: BLOCKS.barcode.defaultName, is_input: true })
    expect(qrcode).toMatchObject({ title: BLOCKS.qrcode.title, default_block_name: BLOCKS.qrcode.defaultName, actual_input: 'barcode' })
    expect(barcode.default_values.decoders).toEqual([...DEFAULT_DECODERS])
    expect(qrcode.default_values.decoders).toEqual(['qr_reader'])
    for (const block of [barcode, qrcode]) {
      expect(block.available_in).toEqual(['classic', 'focused'])
      expect(block).not.toHaveProperty('required_feature')
    }
    expect(read('api/config/plans.php')).not.toMatch(/barcode|qrcode|decoder/)
    const row = CAPABILITY_ROWS.find((entry: { id: string }) => entry.id === 'barcode-scanner')
    expect(row.gates).toEqual([])
    expect(row.owners).toContain(BARCODE_SCANNER_FIELD_PATH)
    for (const plan of PLAN_ROWS) expect(plan.field, plan.tier).toBe('כלול')
  })

  it('lists exactly the decoders the field settings offer, as the scanner maps them', () => {
    const offered = [...fieldOptions.matchAll(/\{ name: this\.\$t\('(editor\.field_options\.decoder_[a-z0-9]+)'\), value: '([a-z0-9_]+)' \}/g)]
      .map((match) => ({ labelKey: match[1], value: match[2] }))
    expect(offered).toEqual(DECODERS.map(({ labelKey, value }: { labelKey: string, value: string }) => ({ labelKey, value })))
    expect(cameraUpload).toContain("decoder.replace('_reader', '')")
    const mapped: Record<string, string> = {
      qr_reader: "case 'qr':", ean_reader: "case 'ean': ", ean_8_reader: "case 'ean_8': return BarcodeFormat.EAN_8",
      upc_reader: "case 'upc':", upc_e_reader: "case 'upc_e': return BarcodeFormat.UPC_E",
      code_128_reader: "case 'code_128': return BarcodeFormat.CODE_128", code_39_reader: "case 'code_39': return BarcodeFormat.CODE_39",
    }
    for (const decoder of DECODERS) expect(cameraUpload, decoder.value).toContain(mapped[decoder.value])
    expect(cameraUpload).toContain("case 'ean_13': return BarcodeFormat.EAN_13")
    expect(cameraUpload).toContain("case 'upc_a': return BarcodeFormat.UPC_A")
    expect(cameraUpload).toContain("case 'qr_code': return BarcodeFormat.QR_CODE")
    expect(JSON.parse(read('client/package.json')).dependencies[DECODER_LIBRARY.name]).toBe(DECODER_LIBRARY.range)
    // Nothing else is offered, so the page can say which symbologies are absent.
    for (const absent of ['data_matrix', 'pdf_417', 'aztec', 'itf', 'codabar']) {
      expect(DECODERS.map((decoder: { value: string }) => decoder.value)).not.toContain(`${absent}_reader`)
    }
  })

  it('says UPC-E does not read, because the pinned library cannot return a UPC-E result', () => {
    // UPCEReader.decodeMiddle returns a number while UPCEANReader.decodeRow
    // reads `.resultString` from what it returns. Re-check the page when this
    // test fails: the library has been fixed or replaced.
    const upce = read('client/node_modules/@zxing/library/cjs/core/oned/UPCEReader.js')
    const upcean = read('client/node_modules/@zxing/library/cjs/core/oned/UPCEANReader.js')
    const decodeMiddle = upce.slice(upce.indexOf('UPCEReader.prototype.decodeMiddle'), upce.indexOf('UPCEReader.prototype.decodeEnd'))
    expect(decodeMiddle).toContain('return rowOffset;')
    expect(upcean).toContain('var result = budello.resultString;')
    expect(DECODERS.find((decoder: { name: string }) => decoder.name === 'UPC-E').reads).toBe(false)
    expect(READ_FORMAT_NAMES).toEqual(['QR', 'EAN-13', 'EAN-8', 'UPC-A', 'Code 128', 'Code 39'])
    const upceScans = VERIFIED_SCANS.filter((scan: { format: string }) => scan.format === 'UPC-E')
    expect(upceScans.length).toBe(2)
    for (const scan of upceScans) expect(scan.value).toBeNull()
    // Every format the page says reads was read in the run, as it was written.
    for (const name of READ_FORMAT_NAMES) {
      const scan = VERIFIED_SCANS.find((entry: { format: string, value: string | null }) => entry.format === name && entry.value)
      expect(scan, name).toBeDefined()
    }
    for (const claim of [PAGE.statement, PAGE.description, ...LIMIT_ROWS.filter((row: { limit: string }) => row.limit !== 'UPC-E').map((row: { value: string }) => row.value)]) {
      expect(claim).not.toContain('UPC-E')
    }
    expect(CAPABILITY_ROWS.find((entry: { id: string }) => entry.id === 'barcode-scanner').line).not.toContain('UPC-E')
  })

  it('reads one code per tap, then closes the camera, and keeps only the text', () => {
    expect(barcodeInput).toMatch(/handleBarcodeDetected\(code\) \{[\s\S]*?this\.compVal = code\s*this\.stopScanning\(\)/)
    // No text box: the field takes a scan, or a value from a prefilled link.
    expect(descriptorTemplate(barcodeInput)).not.toMatch(/<input[\s/>]|<textarea\b|<UInput\b/)
    expect(cameraUpload).toContain("this.$emit('barcodeDetected', result.text)")
    // The photo button, the only path that uploads an image, is not rendered in barcode mode.
    expect(cameraUpload).toMatch(/v-if="!isBarcodeMode"[\s\S]{0,400}@click="processCapturedImage"/)
  })

  it('opens the rear camera first on a phone, and offers the switch only there', () => {
    expect(cameraUpload).toMatch(/if \(this\.isBarcodeMode && this\.isMobileDevice\) \{\s*this\.currentFacingMode = 'environment'/)
    expect(cameraUpload).toMatch(/v-if="isMobileDevice"[\s\S]{0,200}forms\.cameraUpload\.switchCamera/)
  })

  it('shows the permission and device messages the page quotes, in the states the page names', () => {
    expect(cameraUpload).toMatch(/cameraPermissionStatus === 'blocked'[\s\S]*?forms\.cameraUpload\.allowCameraPermission[\s\S]*?forms\.cameraUpload\.allowCameraPermissionDescription[\s\S]*?forms\.cameraUpload\.tryAgain[\s\S]*?forms\.cameraUpload\.gotIt/)
    expect(cameraUpload).toMatch(/forms\.cameraUpload\.cameraDeviceError[\s\S]*?forms\.cameraUpload\.cameraDeviceErrorDescription[\s\S]*?forms\.cameraUpload\.tryAgain[\s\S]*?forms\.cameraUpload\.goBack/)
    expect(cameraUpload).toContain("finalErr.name === 'NotAllowedError'")
    expect(barcodeInput).toContain("'forms.barcodeInput.clickToOpenCamera'")
    expect(barcodeInput).toContain("'forms.barcodeInput.clearValue'")
  })

  it('needs a secure page, and no embed snippet grants its frame the camera', () => {
    expect(cameraUpload).toContain('Camera APIs are only exposed in a secure context')
    const snippet = read('client/components/pages/forms/show/EmbedCode.vue')
    expect(snippet).toContain('\'<iframe style="\' + style + \'" id="\' + this.form.slug + \'" src="\' + share_url + \'"></iframe>\'')
    for (const file of ['client/components/pages/forms/show/EmbedCode.vue', 'client/public/widgets/embed.js', 'client/public/widgets/formy-sdk.js', 'client/public/widgets/iframe.js']) {
      const source = read(file)
      expect(source, file).not.toMatch(/allow=["\\']*camera|\.allow\s*=|setAttribute\(\s*['"]allow['"]/)
    }
    const policy = read('client/server/plugins/embeddable.js')
    expect(policy).toContain('response.headers["Permissions-Policy"]')
    expect(policy).not.toMatch(/camera=/)
  })

  it('cannot sit inside an item list', () => {
    expect(REPEATER_ALLOWED_CHILD_TYPES).not.toContain('barcode')
    expect(read('api/app/Service/Forms/RepeaterSchema.php')).not.toMatch(/ALLOWED_CHILD_TYPES = \[[^\]]*'barcode'/)
  })

  it('saves the code as text in the XLSX export and in Google Sheets', () => {
    const numeric = read('api/app/Service/Forms/NumericAnswer.php')
    expect(numeric).toContain("public const TYPES = ['number', 'rating', 'scale', 'slider'];")
    expect(read('api/app/Service/Forms/SubmissionExportWriter.php')).toContain("NumericAnswer::value($field['type'], $value)")
    const sheets = read('api/app/Integrations/Google/Sheets/SpreadsheetManager.php')
    expect(sheets).toContain("'valueInputOption' => 'RAW'")
    expect(read('api/tests/Feature/Integrations/Google/Sheets/NumericCellsTest.php')).toMatch(/->with\(\[[^\]]*'barcode'/)
  })

  it('updates an existing response by the scanned code, from the plan the matrix names', () => {
    const settings = read('client/components/open/forms/components/form-components/FormSubmissionSettings.vue')
    expect(settings).toContain('!["files", "signature", "multi_select", "matrix", \'payment\'].includes(field.type)')
    expect(read('api/app/Jobs/Form/StoreFormSubmissionJob.php')).toContain("in_array($property['type'], ['signature', 'files', 'repeater', 'matrix', 'multi_select'], true)")
    expect(UPDATE_EXISTING_TIER).toBe('lite')
    expect(FILE_UPLOAD_TIER).toBe('lite')
    const plans = read('api/config/plans.php')
    expect(plans).toContain(`'${PLAN_FEATURES.updateExisting}'`)
    expect(plans).toContain(`'${PLAN_FEATURES.fileUpload}'`)
  })

  it('applies conditions and prefilled links to the scanned code', () => {
    const comparators = Object.keys((openFilters as Record<string, any>).barcode.comparators)
    for (const comparator of ['equals', 'starts_with', 'is_not_empty']) expect(comparators).toContain(comparator)
    expect(read('client/lib/forms/FormLogicConditionChecker.js')).toMatch(/case "barcode":\s*return textConditionMet/)
    expect(read('client/lib/forms/composables/useFormInitialization.js')).toContain('form[key] = parsedValue')
  })

  it('states the plan facts as the plan matrix and the trial have them', () => {
    expect(FREE_FIELDS_PER_FORM).toBe(FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form)
    expect(FREE_FIELDS_PER_FORM).toBe(30)
    expect(FREE_SIGNED_DOCUMENTS).toBe(FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit)
    expect(read('api/config/formy.php')).toContain("'days' => (int) env('FORMY_PLAN_TRIAL_DAYS', 14)")
    expect(TRIAL_NOTE).toContain('14 יום')
    for (const feature of Object.values(PLAN_FEATURES)) expect(TRIAL_WITHHELD_FEATURES).not.toContain(feature)
  })

  it('names capabilities the manifest, the /features directory or the code records', () => {
    const known = new Set([
      ...capabilities.map((entry: { id: string }) => entry.id),
      ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
      ...Object.keys(CODE_CAPABILITIES),
    ])
    expect(BARCODE_SCANNER_FIELD_CAPABILITIES.filter((id: string) => !known.has(id))).toEqual([])
  })
})

function descriptorTemplate(source: string) {
  return parse(source).descriptor.template!.content
}

describe('barcode scanner field page: the interface and the templates it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) expect(label, key).toBe(lookup(key))
    for (const decoder of DECODERS) expect(UI_LABELS[decoder.labelKey], decoder.labelKey).toBe(lookup(decoder.labelKey))
  })

  it('quotes nothing in ״…״ that is neither an interface label nor a named template field', () => {
    const known = new Set<string>([
      ...Object.values(UI_LABELS) as string[],
      BLOCKS.barcode.title, BLOCKS.barcode.defaultName, BLOCKS.qrcode.title, BLOCKS.qrcode.defaultName,
      WAREHOUSE_TEMPLATE.field, WAREHOUSE_TEMPLATE.help, WAREHOUSE_TEMPLATE.nextField, WAREHOUSE_TEMPLATE.refill, WAREHOUSE_TEMPLATE.formTitle,
      HANDOVER_ASSET_FIELD,
      ...TEMPLATE_ITEMS.filter((item: { scan: unknown }) => item.scan).map((item: { scan: { field: string } }) => item.scan.field),
      // A name an owner might give the field, offered as an example.
      'מספר הנכס',
      // Other tools' feature names, as their own pages print them.
      'Barcode reader', 'Barcode Scanner', 'Multi Barcode Scanner', 'Scanner Input', 'Scan Modes', 'Barcode / QR Code', 'Barcode', 'סריקה ומילוי',
      // The comparison's own wording for a fact the cited pages do not state, and for one our read did not record.
      'לא מתואר', 'לא נבדק',
    ])
    const quoted = [...pageStrings, descriptor.template!.content]
      .flatMap((value) => [...value.matchAll(/״([^״]+)״/g)].map((match) => match[1]))

    expect(quoted.length).toBeGreaterThan(40)
    expect(quoted.filter((label) => !known.has(label))).toEqual([])
  })

  it('prints plain text, never escaped entities', () => {
    expect(pageStrings.filter((value) => /&(?:[a-z]+|#\d+);/i.test(value))).toEqual([])
  })

  it('names each template and its scan field as the template content files spell them', () => {
    const warehouse = template(WAREHOUSE_TEMPLATE.slug).he
    expect(warehouse.name).toBe(WAREHOUSE_TEMPLATE.name)
    expect(warehouse.structure.title).toBe(WAREHOUSE_TEMPLATE.formTitle)
    expect(warehouse.structure.submit_button_text).toBe(WAREHOUSE_TEMPLATE.submit)
    expect(warehouse.structure.re_fill_button_text).toBe(WAREHOUSE_TEMPLATE.refill)
    expect(warehouse.structure.properties[1]).toMatchObject({ name: WAREHOUSE_TEMPLATE.field, help: WAREHOUSE_TEMPLATE.help })
    expect(warehouse.structure.properties[2].name).toBe(WAREHOUSE_TEMPLATE.nextField)

    for (const item of TEMPLATE_ITEMS) {
      const file = template(item.slug)
      // An owned file holds its whole record under `template` (data/templates/README.md).
      const record = file.template || file.fallback || file.he
      expect(record.name, item.slug).toBe(item.label)
      const names = (record.structure?.properties || file.he?.structure?.properties || []).map((field: { name: string }) => field.name)
      if (item.scan) {
        expect(names, item.slug).toContain(item.scan.field)
      } else {
        expect(names, item.slug).toContain(HANDOVER_ASSET_FIELD)
        expect((file.template || file.fallback).structure.properties.some((field: { type: string }) => ['barcode', 'qrcode'].includes(field.type)), item.slug).toBe(false)
      }
    }
  })
})

/** The note's own wording (lib/seo/content-provenance-note.js), as the component renders it. */
const ContentProvenanceNoteStub = Vue.defineComponent({
  props: ['lastVerified'],
  setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note' }, contentProvenanceNote({ lastVerified: props.lastVerified })!.text),
})

/** No gallery template's local form has a scan field yet, so the derived list renders nothing. */
const CapabilityTemplatesStub = Vue.defineComponent({
  props: ['capability', 'sectionId', 'title', 'exclude'],
  setup: () => () => null,
})

async function pageSetup({ localActor = false, selfHosted = false, publicRegistration = false } = {}) {
  let metadata: Record<string, any> = {}
  const imported = { ...pageData, INDEXABLE_STATIC_MARKETING_PATHS, TOMER_GAL, authorPersonJsonLd }
  const dependencies = {
    ...imported,
    computed: Vue.computed,
    useMarketingCtaAuth,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    useCurrentActor: () => ({ isAuthenticated: Vue.ref(false), isLocalActorMode: Vue.ref(localActor) }),
    useFeatureFlag: (key: string) => (key === 'self_hosted' ? selfHosted : publicRegistration),
    useOpnSeoMeta: (value: Record<string, any>) => { metadata = value },
    usePublicAssetUrl: () => (path: string) => path,
  }
  const body = descriptor.scriptSetup!.content.replace(/^import\s[\s\S]*?\sfrom\s+'[^']+'\s*$/gm, '')
  expect(body).not.toMatch(/^import\s/m)
  const bindings = [
    'page', 'primaryCta', 'finalCta', 'author', 'authorPath', 'publicAssetUrl', 'verifiedAt', 'verifiedLabel', 'comparisonReadAt',
    'quickFacts', 'sectionNav', 'whatIntro', 'qrJobs', 'formatRows', 'formatNotes', 'setupSteps', 'respondentIntro', 'stateRows',
    'cameraPoints', 'embedNote', 'dataIntro', 'dataPoints', 'usesIntro', 'useCases', 'templatesIntro', 'templateItems',
    'warehouseTemplate', 'planRows', 'trialNote', 'limitRows', 'notSupported', 'comparisonNote', 'comparisonRows', 'faqItems',
    'officialSources', 'relatedLinks', 'screenshots', 'heroShots', 'canonicalUrl',
  ]
  let page: Record<string, any> | undefined
  await renderToString(Vue.createSSRApp({
    setup() {
      page = new Function('dependencies', `
        const { ${Object.keys(dependencies).join(', ')} } = dependencies
        ${body}
        return { ${bindings.join(', ')} }
      `)(dependencies)
      return () => null
    },
  }))
  if (!page) throw new Error('The page setup did not run')
  const jsonLd = Vue.unref(metadata.extraJsonLd) as Array<Record<string, any>>
  const schema = (type: string) => jsonLd.find((node) => node['@type'] === type)!
  return { page, metadata, schema, jsonLd }
}

async function renderPage(options = {}) {
  const result = await pageSetup(options)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/features', name: 'features', component: {} },
      { path: '/pricing', name: 'pricing', component: {} },
      { path: '/register', name: 'register', component: {} },
      { path: '/login', name: 'login', component: {} },
      { path: '/forms/create', name: 'forms-create', component: {} },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  })
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const app = Vue.createSSRApp({ setup: () => result.page, render })
  const warnings: string[] = []
  app.config.warnHandler = (message) => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', { href: router.resolve(props.to).href }, slots.default?.()),
  }))
  app.component('ContentProvenanceNote', ContentProvenanceNoteStub)
  app.component('CapabilityTemplates', CapabilityTemplatesStub)
  app.component('CaptureSources', CaptureSources)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

const decode = (value: string) => value
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const markup = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (html: string) => decode(markup(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))

describe('barcode scanner field page: what it renders', () => {
  it('opens with one h1 and the answer, and says what it reads, on which plan, what it needs, as of when', async () => {
    const { html } = await renderPage()
    const visible = text(html)

    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(visible).toContain(PAGE.heading)
    expect(visible).toContain(PAGE.answer)
    expect(visible).toContain(PAGE.statement)
    expect(PAGE.answer.length).toBeGreaterThanOrEqual(120)
    expect(PAGE.answer.length).toBeLessThanOrEqual(700)
    expect(PAGE.answer).not.toMatch(/^(כן|לא|אפשר)\b/)
    expect(PAGE.statement).toContain('Formy (פורמי)')
    expect(PAGE.statement).toContain('כולל Free')
    expect(PAGE.statement).toContain('HTTPS')
    expect(PAGE.statement).toContain('ולא בטופס שמוטמע באתר')
    expect(PAGE.statement).toContain('גם בלי רשת')
    for (const name of READ_FORMAT_NAMES) expect(PAGE.statement, name).toContain(name)
    expect(html).toContain(`datetime="${BARCODE_SCANNER_FIELD_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(Vue.unref(metadata.title)).not.toMatch(/^[A-Za-z]/)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description).toContain('בכל המסלולים')
    expect(page.canonicalUrl.value).toBe(`https://formy.test${BARCODE_SCANNER_FIELD_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(BARCODE_SCANNER_FIELD_PATH)
    // The sitemap dates the page by its data module as well as its SFC.
    expect(staticMarketingPageSources(BARCODE_SCANNER_FIELD_PATH)).toContain('client/data/seo/barcode-scanner-field.js')
  })

  it('renders the setup steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${BARCODE_SCANNER_FIELD_PATH}#howto`)
    expect(howTo.step.map((step: { name: string, text: string }) => [step.name, step.text]))
      .toEqual(SETUP_STEPS.map((step: { name: string, text: string }) => [step.name, step.text]))
    for (const [index, step] of SETUP_STEPS.entries()) {
      expect(html).toContain(`id="howto-step-${index + 1}"`)
      expect(visible).toContain(step.text)
    }
    expect(howTo).not.toHaveProperty('totalTime')
  })

  it('shows every FAQ answer on the page, and the FAQPage says exactly that', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)

    expect(schema('FAQPage').mainEntity).toEqual(FAQ_ITEMS.map((item: { question: string, answer: string }) => ({
      '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })))
    for (const item of FAQ_ITEMS) {
      expect(visible).toContain(item.question)
      expect(visible).toContain(item.answer)
    }
    expect(html).not.toContain('<details')
  })

  it('puts its formats, states, plans, limits and comparison in tables with captions and header cells', async () => {
    const { html } = await renderPage()
    const tables = markup(html).match(/<table[\s\S]*?<\/table>/g) ?? []

    expect(tables.length).toBe(6)
    for (const table of tables) {
      expect(table).toMatch(/<caption[^>]*>[^<]+<\/caption>/)
      expect(table).toContain('scope="col"')
      expect(table).toContain('scope="row"')
    }
  })

  it('dates the WebPage as the page dates itself, names its author, and says how it was made', async () => {
    const { html, schema, jsonLd } = await renderPage()
    const webPage = schema('WebPage')
    const authorLive = INDEXABLE_STATIC_MARKETING_PATHS.includes(TOMER_GAL.path)

    expect(webPage.dateModified).toBe(BARCODE_SCANNER_FIELD_VERIFIED_AT)
    expect(webPage.datePublished).toBe(BARCODE_SCANNER_FIELD_PUBLISHED_AT)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
    expect(text(html)).toMatch(new RegExp(`מאת ${TOMER_GAL.name}\\s*,\\s*${TOMER_GAL.role}`))
    expect(text(html)).toContain(contentProvenanceNote({ lastVerified: BARCODE_SCANNER_FIELD_VERIFIED_AT })!.text)
    expect(JSON.stringify(jsonLd)).not.toMatch(/speakable|aggregateRating|"review"/)
  })

  it.each([
    [{}, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('sends the CTA into the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_barcode_scanner_field' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_barcode_scanner_field_final' } })
  })

  it('links only to pages that exist', async () => {
    const { html } = await renderPage()
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1])
    const resolves = (path: string) => {
      if (['/', '/editorial-policy', '/register', '/login', '/forms/create'].includes(path)) return true
      if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path)) return true
      const guide = path.match(/^\/guides\/([a-z0-9-]+)$/)
      if (guide) return guides.some((entry: { slug: string }) => entry.slug === guide[1])
      const integration = path.match(/^\/integrations\/([a-z0-9-]+)$/)
      if (integration) return PUBLISHED_INTEGRATION_SLUGS.includes(integration[1])
      const templatePage = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (templatePage) return Boolean(read(`client/data/templates/content/${templatePage[1]}.json`))
      const solution = path.match(/^\/solutions\/([a-z0-9-]+)$/)
      if (solution) return SOLUTION_PAGES.some((entry: { slug: string }) => entry.slug === solution[1])
      const comparison = path.match(/^\/compare\/([a-z0-9-]+)$/)
      if (comparison) return comparisonPages.some((entry: { slug: string }) => entry.slug === comparison[1])
      return false
    }

    expect(internal.length).toBeGreaterThan(15)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(internal.some((path) => path.includes('ref='))).toBe(false)
    for (const link of RELATED_LINKS) expect(html).toContain(`href="${link.to}"`)
    for (const item of TEMPLATE_ITEMS) expect(html).toContain(`href="/templates/${item.slug}"`)
  })

  it('cites every competitor fact to the competitor\'s own page, and every browser fact to an official one', async () => {
    const { html } = await renderPage()
    const hosts: Record<string, string[]> = {
      'Google Forms': ['support.google.com'],
      'Google AppSheet': ['support.google.com'],
      'Jotform': ['www.jotform.com'],
      'Zoho Forms': ['help.zoho.com', 'www.zoho.com'],
      // 2026-11-20 (lane H, H1c): Fulcrum's terms bar publishing an evaluation of it, and GoCanvas's terms could not be
      // read (a bot wall), so both rows left (docs/competitive/hosts.md).
      'Tally': ['tally.so'],
    }

    expect(COMPARISON_READ_AT).toBe(BARCODE_SCANNER_FIELD_VERIFIED_AT)
    // The other tools' pages were read on 2026-10-17 (H1c decision log, section 4); a later Formy check must not move it.
    expect(COMPARISON_READ_AT).toBe('2026-10-17')
    expect(COMPARISON_ROWS.map((row: { tool: string }) => row.tool)).toEqual(['Formy', ...Object.keys(hosts)])
    for (const row of COMPARISON_ROWS) {
      if (row.tool === 'Formy') {
        expect(row.sources).toEqual([])
        continue
      }
      expect(row.sources.length, row.tool).toBeGreaterThan(0)
      for (const source of row.sources) {
        expect(new URL(source.url).protocol).toBe('https:')
        expect(hosts[row.tool], row.tool).toContain(new URL(source.url).host)
        expect(html).toContain(`href="${source.url}"`)
      }
    }
    // 2026-11-20 (lane H, H1c): WebKit's note on Safari left with the Apple product fact it backed.
    const official = ['developer.mozilla.org', 'www.gs1.org', 'www.gs1il.org']
    for (const source of OFFICIAL_SOURCES) {
      expect(official).toContain(new URL(source.url).host)
      expect(html).toContain(`href="${source.url}"`)
    }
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

describe('barcode scanner field page: real screenshots', () => {
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>
  // How wide the page shows each capture: a phone view at most 320 CSS
  // pixels, the editor across max-w-5xl and the table across max-w-6xl.
  const phoneSizes = '(min-width: 360px) 320px, calc(100vw - 2.5rem)'
  const sizes: Record<string, string> = {
    idle: phoneSizes,
    scanning: phoneSizes,
    scanned: phoneSizes,
    editor: '(min-width: 1104px) 1024px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)',
    denied: phoneSizes,
    responses: '(min-width: 1232px) 1152px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)',
  }

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['idle', 'scanning', 'scanned', 'editor', 'denied', 'responses'])
    expect(SCREENSHOTS_CAPTURED_AT >= BARCODE_SCANNER_FIELD_VERIFIED_AT).toBe(true)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/barcode-scanner-field-[a-z-]+-he\.webp$/)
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
    // The camera views say the camera was simulated.
    for (const key of ['scanning', 'scanned']) expect(SCREENSHOTS[key].caption, key).toContain('מצלמה מדומה')
  })

  it('renders each one as a sized <picture> with its alt text and caption, the phone views first and the scanned one as the primary image', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))

    for (const [key, shot] of shots) {
      expect(decoded, key).toContain(`${captureSourcesHtml(shot, sizes[key])}<img`)
      const img = decoded.match(new RegExp(`<img[^>]+src="${shot.jpg}"[^>]*>`))?.[0]
      expect(img, key).toBeDefined()
      expect(img, key).toContain(`width="${shot.width}"`)
      expect(img, key).toContain(`height="${shot.height}"`)
      expect(img, key).toContain(`alt="${shot.alt}"`)
      expect(text(html), key).toContain(shot.caption)
    }

    for (const key of ['idle', 'scanning', 'scanned']) {
      const at = decoded.indexOf(`src="${SCREENSHOTS[key].jpg}"`)
      expect(at, key).toBeGreaterThan(decoded.indexOf('<h1'))
      expect(at, key).toBeLessThan(decoded.indexOf('aria-label="ניווט פנים-עמוד"'))
    }
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.idle.jpg}"[^>]*>`))![0]).toContain('loading="eager"')
    // The first phone view is the hero's image: the one the page asks for first.
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.idle.jpg}"[^>]*>`))![0]).toContain('fetchpriority="high"')
    expect(decoded.match(/fetchpriority="high"/g)).toHaveLength(1)
    for (const key of ['scanning', 'scanned', 'editor', 'denied', 'responses']) {
      expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS[key].jpg}"[^>]*>`))![0], key).toContain('loading="lazy"')
    }
    // Each section's screenshot sits in the section it illustrates.
    const inSection = (key: string, section: string, next: string) => {
      const at = decoded.indexOf(`src="${SCREENSHOTS[key].jpg}"`)
      expect(at, key).toBeGreaterThan(decoded.indexOf(`id="${section}"`))
      expect(at, key).toBeLessThan(decoded.indexOf(`id="${next}"`))
    }
    inSection('editor', 'howto', 'respondent')
    inSection('denied', 'respondent', 'camera')
    inSection('responses', 'data', 'uses')

    expect(schema('WebPage').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${SCREENSHOTS.scanned.jpg}`,
      width: SCREENSHOTS.scanned.width,
      height: SCREENSHOTS.scanned.height,
      caption: SCREENSHOTS.scanned.caption,
    })
  })
})

describe('barcode scanner field page: registered and linked from the site', () => {
  it('has an HTML sitemap label, an llms.txt line and a keyword-map owner', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${BARCODE_SCANNER_FIELD_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${BARCODE_SCANNER_FIELD_PATH}`)
    const cluster = JSON.parse(read('client/data/seo/keyword-map.json')).clusters.find((entry: { id: string }) => entry.id === 'barcode-scanner-field')
    expect(cluster.primaryTarget).toBe(BARCODE_SCANNER_FIELD_PATH)
    expect(cluster).not.toHaveProperty('status')
    expect(cluster.keywords.every((keyword: { status: string, target: string }) => keyword.status === 'live' && keyword.target === BARCODE_SCANNER_FIELD_PATH)).toBe(true)
  })

  it('is linked in the body of related pages, with the QR boundary stated where the QR page is', () => {
    const qr = read('client/pages/features/qr-code-forms.vue')
    expect(qr).toContain(`to="${BARCODE_SCANNER_FIELD_PATH}"`)
    expect(qr).toContain('הקוד כאן פותח את הטופס')
    expect(pageSource).toContain('to="/features/qr-code-forms"')
    const fieldService = SOLUTION_PAGES.find((entry: { slug: string }) => entry.slug === 'field-service-forms')
    expect(fieldService.relatedFeatureLinks.map((link: { to: string }) => link.to)).toContain(BARCODE_SCANNER_FIELD_PATH)
    for (const slug of [WAREHOUSE_TEMPLATE.slug, 'employee-equipment-handover-form-template']) {
      expect(read(`client/data/templates/content/${slug}.json`), slug).toContain(`<a href=\\"${BARCODE_SCANNER_FIELD_PATH}\\">`)
    }
  })
})

describe('barcode scanner field page: provenance', () => {
  it('records its capabilities, check date, author and approval with the page\'s own data', () => {
    expect(STATIC_PAGE_PROVENANCE[BARCODE_SCANNER_FIELD_PATH]).toEqual({
      capabilities: [...BARCODE_SCANNER_FIELD_CAPABILITIES],
      lastVerified: BARCODE_SCANNER_FIELD_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
  })
})
