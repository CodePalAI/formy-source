import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import registry from '../../data/forms/integrations.json'
import { capabilities } from '../../data/capabilities.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { solutionPages as SOLUTION_PAGES } from '../../data/seo/solution-pages.js'
import { INTEGRATION_ENTRIES } from '../../data/integrations/directory.js'
import * as pageData from '../../data/seo/google-drive-integration.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { PLAN_TIER_LABELS } from '../../lib/billing/plan-presentation.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'
import { previewFolderPath } from '../../lib/forms/mention-preview.js'
import { localTemplatePage } from '../../lib/templates/template-capability-index.js'
import { buildTemplateCapabilityIndexModule } from '../../scripts/templates/template-catalog-vite-plugin.mjs'
import { readTemplateContentFiles, readTemplateCoverFiles } from '../../lib/templates/template-content-files.mjs'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { guides } from '../../data/guides/catalog.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/google-drive-integration is the page assistants are meant to cite
 * when asked how files uploaded in a form can land in Google Drive, in a
 * folder per client. In the 2026-10-16 answer panel (he-cap-drive-01), all
 * seven answers sent readers to Google Forms with an Apps Script and none
 * named Formy. So every fact the page states is pinned here to what makes it
 * true: the folder rules to FolderPath, the delivery to the registrar,
 * processor and config that production runs, the scope to the OAuth driver,
 * the plans to plans.php and the plan matrix, every quoted label to the Hebrew
 * the interface renders, the worked examples to the templates they name, and
 * every competitor fact to the competitor's own page.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  CHOOSE_FILES_LINE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  COMPONENT_LABELS,
  DELIVERY_IN_PRODUCTION,
  DELIVERY_TIER,
  DEMO_FOLDER,
  DEMO_FORM,
  EMPTY_FOLDER_NAME,
  FAQ_ITEMS,
  FILE_SIZE_BY_PLAN,
  FOLDER_EXAMPLES,
  AFTER_POINTS_BY_SWITCH,
  FAQ_ITEMS_BY_SWITCH,
  HISTORY_ROWS_BY_SWITCH,
  LIMIT_ROWS_BY_SWITCH,
  SECTION_NAV_BY_SWITCH,
  SHOW_SHEETS_SECTION,
  forState,
  GOOGLE_DRIVE_CAPABILITIES,
  GOOGLE_DRIVE_PATH,
  GOOGLE_DRIVE_PUBLISHED_AT,
  GOOGLE_DRIVE_VERIFIED_AT,
  GOOGLE_LABELS,
  GOOGLE_SOURCES,
  HISTORY_ROWS,
  HISTORY_SAVED_LINE,
  LIMITS,
  PAGE,
  PLAN_FEATURES,
  PLAN_ROWS,
  PRIVACY_SOURCES,
  RELATED_LINKS,
  ROUTING_TIER,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_AT,
  SECTION_NAV,
  SETUP_STEPS,
  TIER_NAMES,
  UI_LABELS,
  USE_CASE_TEMPLATES,
  pathText,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/google-drive-integration.vue'), 'utf8')
const descriptor = parse(pageSource).descriptor

/** Every string the data module exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const pageStrings = strings(Object.values(pageData))

/** Every PHP file under a directory of the API. */
const phpFiles = (dir: string): string[] => readdirSync(resolve(repoRoot, dir)).flatMap((name) => {
  const path = join(dir, name)
  if (statSync(resolve(repoRoot, path)).isDirectory()) return phpFiles(path)
  return path.endsWith('.php') ? [path] : []
})

/** FolderPath::clean, for one answer: what the folder for it is called. */
const folderName = (answer: string) => {
  // eslint-disable-next-line no-control-regex
  const cleaned = answer.replace(/[\x00-\x1F\x7F\\/:*?"<>|]+/gu, ' ').replace(/\s+/gu, ' ').trim().replace(/^[.\s]+|[.\s]+$/gu, '')
  return cleaned === '' ? EMPTY_FOLDER_NAME : cleaned.slice(0, LIMITS.levelNameMaxChars)
}

const templateFiles = readTemplateContentFiles()
const templateForm = (slug: string) => {
  const record = localTemplatePage(slug, templateFiles.get(slug))
  expect(record, slug).toBeTruthy()
  return record as { publicly_listed?: boolean, structure: { properties: Array<{ name: string, type: string }> } }
}

describe('google drive page: facts pinned to the product', () => {
  it('gates the card on file uploads and its subfolders on drive_folder_routing, as the registry and plans.php do', () => {
    const drive = (registry as Record<string, any>).google_drive
    expect(drive).toMatchObject({
      name: 'Google Drive',
      section_name: 'מסדי נתונים',
      required_tier: 'lite',
      required_feature: PLAN_FEATURES.delivery,
      deployment_flag: 'google_drive.enabled',
      duplication: 'skip',
    })
    const tiers = FALLBACK_PLAN_MATRIX.tier_order
    const plans = read('api/config/plans.php')
    const fromPlans = (feature: string) => {
      const values = [...plans.matchAll(new RegExp(`'${feature}' => (true|false)`, 'g'))].map((match) => match[1] === 'true')
      expect(values, feature).toHaveLength(tiers.length)
      return tiers[values.indexOf(true)]
    }
    expect(DELIVERY_TIER).toBe('lite')
    expect(ROUTING_TIER).toBe('basic')
    expect(fromPlans(PLAN_FEATURES.delivery)).toBe(DELIVERY_TIER)
    expect(fromPlans(PLAN_FEATURES.routing)).toBe(ROUTING_TIER)
    // The editor asks, and the handler asks again on every run: a downgrade keeps delivery and drops the sorting.
    expect(read('client/components/open/integrations/GoogleDriveIntegration.vue')).toContain('feature="drive_folder_routing"')
    const handler = read('api/app/Integrations/Handlers/GoogleDriveIntegration.php')
    expect(handler).toContain("!PlanPolicy::workspaceHasFeature($workspace, 'drive_folder_routing')")
    expect(handler).toContain('$this->routingWithheld = true;')
    // Both are in the 14-day Basic trial: it withholds bulk send, phone delivery and invites only.
    expect(read('api/app/Service/Plans/PlanPolicy.php')).toMatch(/TRIAL_WITHHELD_FEATURES = \['bulk_send', 'phone_delivery', 'team_invites'\]/)
    expect(read('api/config/formy.php')).toContain(`env('FORMY_PLAN_TRIAL_DAYS', ${LIMITS.trialDays})`)
    for (const row of PLAN_ROWS) {
      const plan = FALLBACK_PLAN_MATRIX.tiers[row.tier]
      expect(row.name, row.tier).toBe(PLAN_TIER_LABELS[row.tier])
      expect(row.delivery, row.tier).toBe(plan.features.file_upload ? 'כלול' : 'לא כלול')
      expect(row.routing, row.tier).toBe(plan.features.drive_folder_routing ? 'כלול' : 'לא כלול')
    }
    expect(PLAN_ROWS.map((row: { fileSize: string }) => row.fileSize)).toEqual(['אין העלאת קבצים', '10MB', '25MB', '50MB', '100MB'])
    expect(PLAN_ROWS.map((row: { storage: string }) => row.storage)).toEqual(['50MB', '500MB', '5GB', '20GB', 'ללא הגבלה'])
    expect(FILE_SIZE_BY_PLAN).toBe('10MB בלייט, 25MB בבייסיק, 50MB בפרו, 100MB במסלול ללא הגבלה')
    // The manifest and the /features row say the same.
    const manifest = capabilities.find((entry: { id: string }) => entry.id === 'google-drive')
    expect(manifest.gates.map((gate: Record<string, string>) => gate.deployment || gate.feature)).toEqual(['google_drive', 'file_upload'])
    expect(manifest.extras.map((extra: { feature: string }) => extra.feature)).toEqual(['drive_folder_routing'])
    const row = CAPABILITY_ROWS.find((entry: { id: string }) => entry.id === 'google-drive')
    expect(row.gates).toEqual([{ deployment: 'google_drive' }, { feature: 'file_upload' }])
    expect(row.owners[0]).toBe(GOOGLE_DRIVE_PATH)
  })

  it('names the folders as FolderPath and the handler name them', () => {
    const folderPath = read('api/app/Integrations/Google/Drive/FolderPath.php')
    expect(folderPath).toContain(`private const MAX_SEGMENT_LENGTH = ${LIMITS.levelNameMaxChars};`)
    expect(folderPath).toContain(`private const MAX_DEPTH = ${LIMITS.levelsMax};`)
    expect(folderPath).toContain(`public const EMPTY_SEGMENT = '${EMPTY_FOLDER_NAME}';`)
    expect(folderPath).toMatch(/'year' => 'Y',\s*'month' => 'm',/)
    expect(folderPath).toContain("preg_replace('/[\\x00-\\x1F\\x7F\\\\\\\\\\/:*?\"<>|]+/u', ' ', $name)")
    expect(folderPath).toContain('->take(self::MAX_DEPTH)')
    // Hidden fields can name a folder.
    expect(folderPath).toContain('->showHiddenFields()')
    // The preview in the editor stops where the server stops.
    expect(read('client/lib/forms/mention-preview.js')).toContain(`const MAX_DEPTH = ${LIMITS.levelsMax}`)

    const handler = read('api/app/Integrations/Handlers/GoogleDriveIntegration.php')
    expect(handler).toContain(`'root_folder_name' => ['nullable', 'string', 'max:${LIMITS.rootNameMaxChars}'],`)
    expect(handler).toContain(`new MaxMentionTextLength(${LIMITS.pathMaxChars})`)
    // The root is made at the top of My Drive, named as the owner typed it or after the form.
    expect(handler).toContain("$id = $client->folderIn('root', $name);")
    expect(handler).toContain("return FolderPath::clean($name !== '' ? $name : (string) $this->form->title);")
    // Remembered by id, checked before use: renaming or moving it in Drive keeps the files coming.
    expect(handler).toContain('$client->folderIsUsable($stored)')
    // Every other folder is found by name inside its parent, and made only when missing.
    const client = read('api/app/Integrations/Google/Drive/DriveClient.php')
    expect(client).toContain("\"name = '%s' and '%s' in parents and mimeType = '%s' and trashed = false\"")
    expect(client).toContain('$id = $this->findFolder($parentId, $name) ?? $this->createFolder($parentId, $name);')
  })

  it('works each example out as the server would', () => {
    for (const example of FOLDER_EXAMPLES) {
      expect(example.result.startsWith(`${example.root} / `), example.id).toBe(true)
      expect(example.path.length, example.id).toBeLessThanOrEqual(LIMITS.levelsMax)
      if (!example.template) continue
      const form = templateForm(example.template)
      expect(form.publicly_listed, example.template).not.toBe(false)
      const fields = new Map(form.structure.properties.map((field) => [field.name, field]))
      for (const level of example.path) {
        expect(fields.has(level.field), `${example.template}: ${level.field}`).toBe(true)
        if (level.part) expect(fields.get(level.field)!.type, level.field).toBe('date')
      }
      // Each template the page names collects files, so it has something to send.
      expect(form.structure.properties.some((field) => field.type === 'files'), example.template).toBe(true)
    }
    // A slash inside an answer becomes a space, not a level.
    expect(folderName('הרצל 12/3, חיפה')).toBe('הרצל 12 3, חיפה')
    expect(FOLDER_EXAMPLES.find((example: { id: string }) => example.id === 'rentals').result).toBe(`חוזי שכירות / ${folderName('הרצל 12/3, חיפה')}`)
    expect(folderName('   ')).toBe(EMPTY_FOLDER_NAME)
    // A date part: the year, and the month in two digits.
    expect(FOLDER_EXAMPLES.find((example: { id: string }) => example.id === 'field-work').result).toMatch(/ \/ 2026 \/ 07$/)
    // The demo form in the screenshots previews the way the hero shows it.
    const fields = DEMO_FORM.fields.map((name: string, index: number) => ({ id: `f${index}`, name, type: index === 1 ? 'select' : 'text', select: { options: [{ name: DEMO_FORM.exampleYear }] } }))
    const template = '<span mention="true" mention-field-id="f0">שם הלקוח</span>/<span mention="true" mention-field-id="f1">שנת המס</span>'
    expect(previewFolderPath(template, fields)).toEqual(['[שם הלקוח]', DEMO_FORM.exampleYear])
    expect(DEMO_FOLDER).toBe(`${DEMO_FORM.root} / ${DEMO_FORM.exampleClient} / ${DEMO_FORM.exampleYear}`)
    expect(pathText(FOLDER_EXAMPLES[1].path)).toBe('{אתר, פרויקט או לקוח}/{תאריך: שנה}/{תאריך: חודש}')
  })

  it('copies uploads and drawn signatures, never the answers or the PDF', () => {
    expect(read('api/app/Service/Forms/SubmissionFilePathService.php')).toContain("return in_array($type, ['files', 'signature'], true)")
    const registrar = read('api/app/Service/Integrations/Drive/DriveDeliveryRegistrar.php')
    expect(registrar).toContain('if (!SubmissionFilePathService::carriesUploads($property)) {')
    expect(registrar).toContain('$paths->descriptorsFromData($form, [$fieldId => $reference])')
    // Nothing on the Drive path reads a PDF or its delivery toggle.
    for (const path of [...phpFiles('api/app/Service/Integrations/Drive'), ...phpFiles('api/app/Integrations/Google/Drive'), 'api/app/Integrations/Handlers/GoogleDriveIntegration.php']) {
      expect(read(path), path).not.toMatch(/pdf_path|include_in_drive_upload|pdfDescriptors|SubmissionPdf/)
    }
    // A drawn signature is stored, and so copied, as an image file.
    expect(read('api/app/Jobs/Form/StoreFormSubmissionJob.php')).toContain("$fileName = 'sign_' . (string) Str::uuid() . $signature['extension'];")
    // A file keeps up to 50 characters of its name, then an underscore and a code; spaces become hyphens.
    expect(read('api/app/Service/Storage/StorageFileNameParser.php')).toContain(`mb_substr($this->fileName, 0, ${LIMITS.fileNameKeptChars}) . '_' . $this->uuid . '.' . $this->extension`)
    expect(read('api/tests/Feature/Forms/HebrewFilenameStorageTest.php')).toContain('->toBe("חוזה-שכירות_{$uuid}.pdf");')
    // A response saved halfway sends nothing until it is completed.
    expect(registrar).toMatch(/if \(\$isPartial \|\| !\$submissionId\) \{\s*return \[\];/)
    // Signatures added later in a signing round take another path, which runs no integration:
    // nothing on it dispatches FormSubmitted, the event every integration, Drive included, runs from.
    const participant = read('api/app/Http/Controllers/Forms/ParticipantSigningController.php')
    expect(participant).not.toMatch(/FormSubmitted::dispatch|new FormSubmitted|DriveDelivery|DeliverDriveSubmissionJob/)
    expect(participant).toContain('// from `FormSubmitted` alone.')
    expect(read('api/routes/api.php')).toContain("Route::post('/{token}/submit', [\\App\\Http\\Controllers\\Forms\\ParticipantSigningController::class, 'submit'])")
  })

  it('delivers, checks and retries the way production runs it', () => {
    // Production runs the durable path: both switches on, from the repository variables the deploy reads.
    expect(DELIVERY_IN_PRODUCTION).toEqual({ googleDrive: true, verifiedCopies: true, sheetsDriveLinks: true, deployRun: '38960696579' })
    const deploy = read('.github/workflows/deploy-prod.yml')
    expect(deploy).toContain("TF_VAR_google_drive_integration_enabled: ${{ vars.GOOGLE_DRIVE_INTEGRATION_ENABLED || 'false' }}")
    expect(deploy).toContain("TF_VAR_google_drive_delivery_receipts_enabled: ${{ vars.GOOGLE_DRIVE_DELIVERY_RECEIPTS_ENABLED || 'false' }}")
    expect(deploy).toContain("TF_VAR_sheets_drive_links_enabled: ${{ vars.SHEETS_DRIVE_LINKS_ENABLED || 'false' }}")
    const terraform = read('infra/terraform/service_common.tf')
    expect(terraform).toContain('{ name = "GOOGLE_DRIVE_DELIVERY_RECEIPTS_ENABLED", value = var.google_drive_delivery_receipts_enabled ? "true" : "false" },')
    expect(terraform).toContain('{ name = "SHEETS_DRIVE_LINKS_ENABLED", value = var.sheets_drive_links_enabled ? "true" : "false" },')
    expect(read('api/app/Service/Integrations/Drive/DriveDeliveryGuard.php')).toMatch(/return \(bool\) config\('google_drive\.enabled', false\)\s*&& \(bool\) config\('google_drive\.delivery_receipts_enabled', false\);/)
    // With the switch on, every active Drive connection of the form gets a durable delivery.
    const registrar = read('api/app/Service/Integrations/Drive/DriveDeliveryRegistrar.php')
    expect(registrar).toContain('$referencedIds = DriveDeliveryGuard::enabled() ? null : $this->referencedDriveIntegrationIds($form);')
    // Edits with different answers send again; the same answers never do.
    expect(registrar).toContain('// Completed edits intentionally get another snapshot, unlike Sheets.')
    expect(registrar).toContain('// Replaying the same source never sends a second copy.')
    // Retries: three, after one, five and thirty minutes.
    const config = read('api/config/google_drive.php')
    expect(config).toContain(`'delivery_max_retries' => ${LIMITS.retries},`)
    expect(config).toContain(`'delivery_retry_seconds' => [${LIMITS.retryMinutes.map((minutes: number) => minutes * 60).join(', ')}],`)
    // Checked in Drive before it counts: the folder, the content, the size, no conversion.
    const processor = read('api/app/Service/Integrations/Drive/DriveDeliveryProcessor.php')
    for (const check of [
      "|| $remote['parents'] !== [$file->folder_id]",
      "|| str_starts_with($remote['mimeType'], 'application/vnd.google-apps.')",
      "|| ($remote['md5Checksum'] ?? null) !== $file->content_md5",
      "|| (string) ($remote['size'] ?? '') !== (string) $file->size) {",
    ]) expect(processor, check).toContain(check)
    // A retry reuses the id Formy reserved before sending any bytes, so it never makes a second copy.
    expect(read('api/app/Integrations/Google/Drive/DriveClient.php')).toContain('/** Persist this ID before sending any bytes. A retry must reuse it. */')
    expect(processor).toContain('$id = $client->generateFileId();')
    // A refusal from Google ends the file; a wobble is retried.
    expect(processor).toMatch(/if \(\$exception->response->clientError\(\) && \$exception->response->status\(\) !== 429\) \{\s*\$this->settle\(\$delivery, \$token, DriveSubmissionDelivery::STATE_FAILED/)
    // Formy never deletes, shares or re-permissions anything in Drive.
    const client = read('api/app/Integrations/Google/Drive/DriveClient.php')
    expect(client).not.toMatch(/->delete\(|\/permissions|->patch\(/)
    // No owner-facing resend: the only retry is an operator's console command.
    expect(read('api/routes/api.php')).not.toMatch(/drive.*retry|retry.*drive/i)
  })

  it('takes each claim that needs a production switch off the page when that switch is off, and keeps llms.txt in step', () => {
    // What production runs today: every gated claim shows.
    expect(SHOW_SHEETS_SECTION).toBe(DELIVERY_IN_PRODUCTION.sheetsDriveLinks)
    for (const [list, resolved] of [
      [SECTION_NAV_BY_SWITCH, SECTION_NAV], [AFTER_POINTS_BY_SWITCH, pageData.AFTER_POINTS], [HISTORY_ROWS_BY_SWITCH, HISTORY_ROWS],
      [LIMIT_ROWS_BY_SWITCH, pageData.LIMIT_ROWS], [FAQ_ITEMS_BY_SWITCH, FAQ_ITEMS],
    ] as const) expect(resolved).toEqual(forState(list as unknown[]))
    // With both delivery switches off, nothing that depends on them is left.
    const dependent = /בודקת ב-Drive|מנסה שוב|ניסיונות חוזרים|עותק כפול|עותקים חדשים|לאן יוביל הקישור|הקובץ ב-Google Drive|התיקייה ב-Google Drive|Google Sheets יוביל/
    const off = { ...DELIVERY_IN_PRODUCTION, verifiedCopies: false, sheetsDriveLinks: false }
    for (const list of [AFTER_POINTS_BY_SWITCH, HISTORY_ROWS_BY_SWITCH, LIMIT_ROWS_BY_SWITCH, FAQ_ITEMS_BY_SWITCH]) {
      expect(strings(forState(list as unknown[], off)).filter((text) => dependent.test(text))).toEqual([])
    }
    expect(forState(SECTION_NAV_BY_SWITCH as unknown[], off).map((item: any) => item.id)).not.toContain('sheets')
    // Everything not gated says nothing that needs a switch (the Sheets section, its screenshot and the raw labels are gated by SHOW_SHEETS_SECTION).
    const gated = new Set(['SECTION_NAV_BY_SWITCH', 'AFTER_POINTS_BY_SWITCH', 'HISTORY_ROWS_BY_SWITCH', 'LIMIT_ROWS_BY_SWITCH', 'FAQ_ITEMS_BY_SWITCH',
      'SECTION_NAV', 'AFTER_POINTS', 'HISTORY_ROWS', 'LIMIT_ROWS', 'FAQ_ITEMS', 'SHEETS_INTRO', 'SHEETS_POINTS', 'UI_LABELS'])
    const ungated = Object.entries(pageData)
      .filter(([key]) => !gated.has(key))
      .flatMap(([key, value]) => strings(key === 'SCREENSHOTS' ? { ...(value as Record<string, unknown>), sheets: null } : value))
    expect(ungated.filter((text) => dependent.test(text))).toEqual([])
    // llms.txt is static: its line must say only what the switches allow.
    const line = read('client/public/llms.txt').split('\n').find((entry) => entry.includes(`https://formy.co.il${GOOGLE_DRIVE_PATH}`))!
    expect(line.includes('Each copy is checked in Drive')).toBe(DELIVERY_IN_PRODUCTION.verifiedCopies)
    expect(line.includes('retried after 1, 5 and 30 minutes')).toBe(DELIVERY_IN_PRODUCTION.verifiedCopies)
    expect(line.includes('file links open the Drive copy')).toBe(DELIVERY_IN_PRODUCTION.sheetsDriveLinks)
  })

  it('offers the Sheets links to the Drive copy that the page shows', () => {
    const links = read('api/app/Service/Integrations/Sheets/SheetsAttachmentLinks.php')
    expect(links).toContain('public const MODES = [self::FORMY, self::DRIVE_FILE, self::DRIVE_FOLDER];')
    expect(links).toMatch(/return \(bool\) config\('sheets\.drive_links_enabled', false\)\s*&& \(bool\) config\('sheets\.receipts_enabled', false\)\s*&& \(bool\) config\('sheets\.compatible_workers', false\)\s*&& DriveDeliveryGuard::enabled\(\);/)
    for (const key of ['formy', 'drive_file', 'drive_folder']) expect(lookup(`integrations.google_sheets.file_links_${key}`), key).toBe(UI_LABELS[`integrations.google_sheets.file_links_${key}`])
    // A shared upload across item rows is sent once.
    expect(lookup('integrations.google_sheets.row_items_notice_once')).toContain('לא מועלה שוב עבור כל שורת פריט')
    // The default link, to the file in Formy, is a signed link that expires: 24 hours unless the workspace sets up to 30 days.
    expect(read('api/app/Integrations/Google/Sheets/SpreadsheetManager.php')).toContain('->useSignedUrlForFiles()')
    const policy = read('api/app/Service/Forms/ExternalSubmissionFileLinkPolicy.php')
    expect(policy).toContain(`public const DEFAULT_EXPIRATION_HOURS = ${LIMITS.formyLinkHours};`)
    const allowed = [...policy.match(/ALLOWED_EXPIRATION_HOURS = \[([\d,\s]+)\]/)![1].matchAll(/\d+/g)].map((match) => Number(match[0]))
    expect(Math.max(...allowed)).toBe(LIMITS.formyLinkMaxDays * 24)
  })

  it('asks Google for drive.file and nothing broader', () => {
    const driver = read('api/app/Integrations/OAuth/Drivers/OAuthGoogleDriver.php')
    expect(driver).toContain("'integration' => ['openid', 'profile', 'email', 'https://www.googleapis.com/auth/drive.file'],")
    for (const path of [...phpFiles('api/app/Integrations'), ...phpFiles('api/app/Service/Integrations')]) {
      expect(read(path), path).not.toMatch(/auth\/drive['"]|auth\/drive\.readonly|auth\/drive\.metadata/)
    }
    // 2026-11-20 (lane H, H1c): the page no longer states the Drive API's scopes, storage or admin rules from Google's
    // pages, so their sources left the list too.
    expect(GOOGLE_SOURCES).not.toHaveProperty('scopes')
    expect(PRIVACY_SOURCES.map((source: { url: string }) => source.url)).not.toContain('https://developers.google.com/workspace/drive/api/guides/api-specific-auth')
  })

  it('uses the connected member\'s account, and stops when it is no longer in the workspace', () => {
    expect(read('api/app/Http/Controllers/Settings/OAuthProviderController.php')).toContain('$providers = $user->oauthProviders()->get();')
    const guard = read('api/app/Service/Integrations/Drive/DriveDeliveryGuard.php')
    expect(guard).toMatch(/if \(!\$form->workspace\?->hasProvider\(\(int\) \$provider->id\)\) \{\s*return 'drive_account_not_in_workspace';/)
    expect(read('api/app/Service/Forms/FormIntegrationDuplicator.php')).toContain("public const POLICY_SKIP = 'skip';")
  })

  it('names capabilities the manifest, the /features directory or the code records', () => {
    const known = new Set([
      ...capabilities.map((entry: { id: string }) => entry.id),
      ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
      ...CODE_CAPABILITIES.map((entry: { id: string }) => entry.id),
    ])
    for (const id of GOOGLE_DRIVE_CAPABILITIES) expect(known.has(id), id).toBe(true)
  })
})

describe('google drive page: the interface it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) {
      expect(label, key).toBe(lookup(key))
    }
    expect(lookup('forms.fileInput.chooseFiles').split(' | ')[0]).toBe(CHOOSE_FILES_LINE)
    expect(HISTORY_SAVED_LINE).toBe(lookup('integrations.events.reasons.drive_uploaded').replace('{folder}', DEMO_FOLDER))
    expect(TIER_NAMES).toEqual(PLAN_TIER_LABELS)
  })

  it('quotes labels written into components and data files exactly as they hold them', () => {
    for (const [label, file] of Object.entries(COMPONENT_LABELS)) {
      expect(read(file as string), label).toContain(label)
    }
  })

  it('quotes nothing in ״…״ that is neither an interface label nor a marked example', () => {
    const known = new Set<string>([
      ...Object.values(UI_LABELS) as string[],
      ...Object.keys(COMPONENT_LABELS),
      ...Object.values(GOOGLE_LABELS) as string[],
      // What an empty answer becomes, and the line the history shows for the demo response.
      EMPTY_FOLDER_NAME, HISTORY_SAVED_LINE,
      // The demo form in the screenshots: its fields, its button, the upload area's prompt and its size line.
      ...DEMO_FORM.fields, DEMO_FORM.submit, CHOOSE_FILES_LINE, lookup('forms.fileInput.sizeLimit').replace('{count}', String(DEMO_FORM.maxFileSizeMb)),
      // The comparison's own wording for a fact the cited pages do not state.
      'לא מתואר',
    ])
    const templateText = descriptor.template!.content
    const quoted = [...pageStrings, templateText]
      .flatMap((text) => [...text.matchAll(/״([^״]+)״/g)].map((match) => match[1]))

    expect(quoted.length).toBeGreaterThan(40)
    expect(quoted.filter((label) => !known.has(label))).toEqual([])
  })

  it('prints plain text, never escaped entities, and makes no timing promise', () => {
    expect(pageStrings.filter((text) => /&(?:[a-z]+|#\d+);/i.test(text))).toEqual([])
    expect(pageStrings.filter((text) => /בזמן אמת|תוך שניות|מיידי|\bמיד\b/.test(text))).toEqual([])
  })
})

/** The note's own wording (lib/seo/content-provenance-note.js), as the component renders it. */
const ContentProvenanceNoteStub = Vue.defineComponent({
  props: ['lastVerified'],
  setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note' }, contentProvenanceNote({ lastVerified: props.lastVerified })!.text),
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
    'deliveryPlan', 'routingPlan', 'quickFacts', 'sectionNav', 'whatIntro', 'whatRows', 'setupSteps', 'setupNotes', 'foldersIntro',
    'folderExamples', 'folderRules', 'pathText', 'showSheetsSection', 'sheetsIntro', 'sheetsPoints', 'afterIntro', 'afterPoints', 'historyRows',
    'privacyIntro', 'privacyPoints', 'googleSourceList', 'useCases', 'useCaseTemplates', 'templatesTitle', 'templatesIntro',
    'planRows', 'trialNote', 'limitRows', 'notSupported', 'comparisonNote', 'comparisonRows', 'faqItems', 'relatedLinks',
    'screenshots', 'canonicalUrl',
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
  // The help-center callout (HelpArticleCallout.vue) is checked by help-center.test.ts.
  app.component('HelpArticleCallout', { render: () => null })
  app.component('ContentProvenanceNote', ContentProvenanceNoteStub)
  // The gallery list loads its index at render time; the harness records what the page asks of it.
  app.component('CapabilityTemplates', Vue.defineComponent({
    props: ['capability', 'title', 'intro', 'exclude'],
    setup: (props) => () => Vue.h('section', {
      'id': 'built-templates',
      'data-testid': 'capability-templates',
      'data-capability': props.capability,
      'data-exclude': (props.exclude || []).join(','),
      'data-title': props.title,
    }),
  }))
  app.component('CaptureSources', CaptureSources)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

const decode = (value: string) => value
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const markup = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (html: string) => decode(markup(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))

describe('google drive page: what it renders', () => {
  it('opens with one h1 and the answer, and says what it is, on which plan, as of when', async () => {
    const { html } = await renderPage()
    const visible = text(html)

    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(visible).toContain(PAGE.heading)
    expect(visible).toContain(PAGE.answer)
    expect(PAGE.answer.length).toBeGreaterThanOrEqual(120)
    expect(PAGE.answer.length).toBeLessThanOrEqual(700)
    expect(PAGE.answer).not.toMatch(/^(כן|לא|אפשר)\b/)
    expect(visible).toContain(PAGE.statement)
    expect(PAGE.statement).toContain('נכון ל-17 באוקטובר 2026')
    expect(PAGE.statement).toContain(`ממסלול ${PLAN_TIER_LABELS.lite} (Lite)`)
    expect(PAGE.statement).toContain(`ממסלול ${PLAN_TIER_LABELS.basic} (Basic)`)
    expect(PAGE.statement).toContain('ולא בתיקייה קיימת')
    expect(html).toContain(`datetime="${GOOGLE_DRIVE_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(Vue.unref(metadata.title)).not.toMatch(/^[A-Za-z]/)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description.slice(0, 120)).toContain('Google Drive')
    expect(PAGE.description).toContain(`מ${PLAN_TIER_LABELS.lite}`)
    expect(page.canonicalUrl.value).toBe(`https://formy.test${GOOGLE_DRIVE_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(GOOGLE_DRIVE_PATH)
    // The sitemap dates the page by its data module as well as its SFC.
    expect(staticMarketingPageSources(GOOGLE_DRIVE_PATH)).toContain('client/data/seo/google-drive-integration.js')
  })

  it('renders the setup steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${GOOGLE_DRIVE_PATH}#howto`)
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

  it('puts its examples, history, plans, limits and comparison in tables with captions and header cells', async () => {
    const { html } = await renderPage()
    const tables = markup(html).match(/<table[\s\S]*?<\/table>/g) ?? []

    expect(tables.length).toBe(6)
    for (const table of tables) {
      expect(table).toMatch(/<caption[^>]*>[^<]+<\/caption>/)
      expect(table).toContain('scope="col"')
      expect(table).toContain('scope="row"')
    }
    for (const row of HISTORY_ROWS) expect(text(html)).toContain(row.message)
  })

  it('lists the gallery templates that collect files, apart from the ones its examples already name', async () => {
    const { html } = await renderPage()
    expect(html).toContain('data-capability="file-upload"')
    expect(html).toContain(`data-exclude="${USE_CASE_TEMPLATES.join(',')}"`)
    const index = buildTemplateCapabilityIndexModule(templateFiles, { covers: readTemplateCoverFiles() })
    const listed = (index['file-upload'] || []).map((template: { slug: string }) => template.slug).filter((slug: string) => !USE_CASE_TEMPLATES.includes(slug))
    expect(listed.length).toBeGreaterThanOrEqual(3)
  })

  it('dates the WebPage as the page dates itself, names its author, and says how it was made', async () => {
    const { html, schema, jsonLd } = await renderPage()
    const webPage = schema('WebPage')
    const authorLive = INDEXABLE_STATIC_MARKETING_PATHS.includes(TOMER_GAL.path)

    expect(webPage.dateModified).toBe(GOOGLE_DRIVE_VERIFIED_AT)
    expect(webPage.datePublished).toBe(GOOGLE_DRIVE_PUBLISHED_AT)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
    expect(text(html)).toMatch(new RegExp(`מאת ${TOMER_GAL.name}\\s*,\\s*${TOMER_GAL.role}`))
    expect(text(html)).toContain(contentProvenanceNote({ lastVerified: GOOGLE_DRIVE_VERIFIED_AT })!.text)
    expect(JSON.stringify(jsonLd)).not.toMatch(/speakable|aggregateRating|"review"/)
  })

  it.each([
    [{}, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('sends the CTA into the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_google_drive_integration' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_google_drive_integration_final' } })
    expect(read('client/lib/auth/signup-ref.js')).toContain("'features'")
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
      const template = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (template) return templateFiles.has(template[1])
      return false
    }

    expect(internal.length).toBeGreaterThan(15)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(internal.some((path) => path.includes('ref='))).toBe(false)
    for (const link of RELATED_LINKS) expect(html).toContain(`href="${link.to}"`)
    for (const slug of USE_CASE_TEMPLATES) expect(html).toContain(`href="/templates/${slug}"`)
  })

  it('cites every competitor fact to the competitor\'s own page, with the date it was read', async () => {
    const { html } = await renderPage()
    const hosts: Record<string, string[]> = {
      'Google Forms': ['support.google.com', 'developers.google.com'],
      'Jotform': ['www.jotform.com'],
      'Tally': ['tally.so'],
    }

    expect(COMPARISON_READ_AT).toBe(GOOGLE_DRIVE_VERIFIED_AT)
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
    for (const source of PRIVACY_SOURCES) {
      expect(['support.google.com', 'developers.google.com']).toContain(new URL(source.url).host)
      expect(html).toContain(`href="${decode(source.url).replace(/&/g, '&amp;')}"`)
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

describe('google drive page: real screenshots', () => {
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['settings', 'sheets', 'phone'])
    expect(SCREENSHOTS_CAPTURED_AT >= GOOGLE_DRIVE_VERIFIED_AT).toBe(true)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/google-drive-[a-z-]+-he\.webp$/)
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
    // The demo account is a reserved example domain: no real Google account appears.
    expect(DEMO_FORM.account).toMatch(/@example\.com$/)
  })

  it('renders each one as a sized <picture> with its alt text and caption, the settings window as the visible hero', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))
    // How wide the page shows each capture: the settings window across the
    // hero's max-w-2xl, the phone view at most 320 CSS pixels, the sheet in
    // the five-column side of a max-w-7xl grid.
    const sizes: Record<string, string> = {
      settings: '(min-width: 720px) 672px, calc(100vw - 2.5rem)',
      sheets: '(min-width: 1360px) 510px, (min-width: 1024px) calc(41.67vw - 56px), calc(100vw - 2.5rem)',
      phone: '(min-width: 360px) 320px, calc(100vw - 2.5rem)',
    }

    for (const [key, shot] of shots) {
      expect(decoded, key).toContain(`${captureSourcesHtml(shot, sizes[key])}<img`)
      const img = decoded.match(new RegExp(`<img[^>]+src="${shot.jpg}"[^>]*>`))?.[0]
      expect(img, key).toBeDefined()
      expect(img, key).toContain(`width="${shot.width}"`)
      expect(img, key).toContain(`height="${shot.height}"`)
      expect(img, key).toContain(`alt="${shot.alt}"`)
      expect(text(html), key).toContain(shot.caption)
    }

    const hero = decoded.indexOf(`src="${SCREENSHOTS.settings.jpg}"`)
    expect(hero).toBeGreaterThan(decoded.indexOf('<h1'))
    expect(hero).toBeLessThan(decoded.indexOf('aria-label="ניווט פנים-עמוד"'))
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.settings.jpg}"[^>]*>`))![0]).toContain('loading="eager"')
    expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS.settings.jpg}"[^>]*>`))![0]).toContain('fetchpriority="high"')
    expect(decoded.match(/fetchpriority="high"/g)).toHaveLength(1)
    for (const [key, section, next] of [['phone', 'what', 'howto'], ['sheets', 'sheets', 'after']]) {
      expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS[key].jpg}"[^>]*>`))![0], key).toContain('loading="lazy"')
      expect(decoded.indexOf(`src="${SCREENSHOTS[key].jpg}"`), key).toBeGreaterThan(decoded.indexOf(`id="${section}"`))
      expect(decoded.indexOf(`src="${SCREENSHOTS[key].jpg}"`), key).toBeLessThan(decoded.indexOf(`id="${next}"`))
    }

    expect(schema('WebPage').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${SCREENSHOTS.settings.jpg}`,
      width: SCREENSHOTS.settings.width,
      height: SCREENSHOTS.settings.height,
      caption: SCREENSHOTS.settings.caption,
    })
  })
})

describe('google drive page: registered and linked from the site', () => {
  it('has an HTML sitemap label, an llms.txt line and a keyword-map owner', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${GOOGLE_DRIVE_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${GOOGLE_DRIVE_PATH}`)
    const cluster = JSON.parse(read('client/data/seo/keyword-map.json')).clusters.find((entry: { id: string }) => entry.id === 'google-drive-integration')
    expect(cluster.primaryTarget).toBe(GOOGLE_DRIVE_PATH)
    expect(cluster).not.toHaveProperty('status')
    expect(cluster.keywords.every((keyword: { status: string, target: string }) => keyword.status === 'live' && keyword.target === GOOGLE_DRIVE_PATH)).toBe(true)
  })

  it('is linked in the body of related pages, and from the integrations directory', () => {
    for (const page of ['file-upload', 'google-sheets-integration']) {
      expect(read(`client/pages/features/${page}.vue`), page).toContain(`to="${GOOGLE_DRIVE_PATH}"`)
    }
    // The HR solution merged into the HR industry hub on 26 Nov 2026, with its Drive link.
    expect(read('client/data/forms/templates/meta.he.js')).toContain(`to: '${GOOGLE_DRIVE_PATH}'`)
    for (const slug of ['real-estate-forms']) {
      const solution = SOLUTION_PAGES.find((entry: { slug: string }) => entry.slug === slug)
      expect(solution.relatedFeatureLinks.map((link: { to: string }) => link.to), slug).toContain(GOOGLE_DRIVE_PATH)
      expect(solution.provenance.capabilities, slug).toContain('google-drive')
    }
    const card = INTEGRATION_ENTRIES.find((entry: { id: string }) => entry.id === 'google-drive')
    expect(card.buyer[0]).toBe(GOOGLE_DRIVE_PATH)
  })
})

describe('google drive page: provenance', () => {
  it('records its capabilities, check date, author and approval with the page\'s own data', () => {
    expect(STATIC_PAGE_PROVENANCE[GOOGLE_DRIVE_PATH]).toEqual({
      capabilities: [...GOOGLE_DRIVE_CAPABILITIES],
      lastVerified: GOOGLE_DRIVE_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
  })
})
