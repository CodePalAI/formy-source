import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import keywordMap from '../../data/seo/keyword-map.json'
import { capabilities } from '../../data/capabilities.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { MCP_LIMITS } from '../../data/seo/ai-assistants.js'
import { SCREENSHOTS as REPEATABLE_ITEMS_SCREENSHOTS } from '../../data/seo/repeatable-items.js'
import * as pageData from '../../data/seo/responses-and-exports.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { developerDocs } from '../../data/developers/catalog.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/responses-and-exports is the page assistants are meant to cite
 * when a business asks where a form's answers go, how to get them into Excel
 * or CSV with the Hebrew intact, what each file holds, and who can change a
 * response after it was sent. Every fact it states is a fact about code, so
 * each is pinned here to the code that makes it true: the formats to the
 * export request and dialog, the file contents to SubmissionExportWriter and
 * SubmissionArchiveWriter, the thresholds to the services that enforce them,
 * the summary to FormSummaryService, editing and partial responses to
 * StoreFormSubmissionJob, the plans to plans.php, and every quoted label to
 * he.json or to the API's Hebrew messages. The structured data must mirror the
 * page.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  DEMO_FORM,
  EXAMPLES,
  EXAMPLE_FIELDS,
  EXPORT_TIMEOUT_MINUTES,
  FAQ_ITEMS,
  FILE_LABELS,
  FILE_LINK_HOURS,
  FORMAT_ROWS,
  MCP_RESPONSES_PER_REQUEST,
  PAGE,
  PLAN_GATES,
  PLAN_ROWS,
  PROVENANCE_EXTRA,
  RELATED_LINKS,
  RESPONSES_AND_EXPORTS_CAPABILITIES,
  RESPONSES_AND_EXPORTS_PATH,
  RESPONSES_AND_EXPORTS_PUBLISHED_AT,
  RESPONSES_AND_EXPORTS_VERIFIED_AT,
  RESPONSES_PER_PAGE,
  RESUME_LINK_DAYS,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_AT,
  SECTION_NAV,
  SETUP_STEPS,
  SUMMARY_DEFAULT_MONTHS,
  SUMMARY_MAX_RESPONSES,
  SUMMARY_TEXT_PAGE,
  SYNC_EXPORT_THRESHOLD,
  UI_LABELS,
  WEBHOOK_EVENTS,
  XLSX_EXAMPLE_COLUMNS,
  XLSX_EXAMPLE_RESPONSES,
  XLSX_LIMITS,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/responses-and-exports.vue'), 'utf8')
const descriptor = parse(pageSource).descriptor
const exportWriter = read('api/app/Service/Forms/SubmissionExportWriter.php')
const archiveWriter = read('api/app/Service/Forms/SubmissionArchiveWriter.php')
const exportRequest = read('api/app/Http/Requests/FormSubmissionExportRequest.php')
const exportLibrary = read('client/lib/forms/submissionExport.js')
const exportModal = read('client/components/open/forms/FormExportModal.vue')
const storeJob = read('api/app/Jobs/Form/StoreFormSubmissionJob.php')
const messages = read('api/resources/lang/he/messages.php')
const plans = read('api/config/plans.php')

/** Every string the data module exports, however deep. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}
const pageStrings = strings(Object.values(pageData))
const allText = [...pageStrings, descriptor.template!.content].join(' ')

/** plans.php values of a feature, in tier order. */
const planValues = (feature: string) => [...plans.matchAll(new RegExp(`'${feature}' => (true|false)`, 'g'))].map((match) => match[1])
const matrixValues = (feature: string) => FALLBACK_PLAN_MATRIX.tier_order.map((tier: string) => String(FALLBACK_PLAN_MATRIX.tiers[tier].features[feature]))

describe('responses and exports page: facts pinned to the product', () => {
  it('offers exactly the formats the export request and the dialog accept, XLSX first', () => {
    expect(exportRequest).toContain("'format' => ['sometimes', Rule::in(['csv', 'xlsx', 'json', 'pdf_zip', 'attachments_zip'])],")
    const clientFormats = [...exportLibrary.slice(exportLibrary.indexOf('EXPORT_FORMATS = {'), exportLibrary.indexOf('}\n', exportLibrary.indexOf('EXPORT_FORMATS = {'))).matchAll(/^\s+(\w+): \{/gm)].map((match) => match[1])
    expect(FORMAT_ROWS.map((row: { id: string }) => row.id)).toEqual(clientFormats)
    for (const row of FORMAT_ROWS) expect(row.format, row.id).toBe(lookup(`editor.export.formats.${row.id}`))
    // XLSX is the default for many responses, the PDF for one.
    expect(exportModal).toContain("const format = ref('xlsx')")
    expect(exportModal).toContain("format.value = context.value.submission ? 'pdf' : 'xlsx'")
    // One response gets a PDF and never a PDF ZIP; the files ZIP needs an upload field.
    expect(exportLibrary).toContain("...(context.submission ? ['pdf'] : []),")
    expect(exportLibrary).toContain("...(!context.submission ? ['pdf_zip'] : []),")
    expect(exportLibrary).toContain("field.type === 'files' || field.type === 'signature' || (field.type === 'url' && field.file_upload)")
  })

  it('writes the CSV in UTF-8 with a BOM, and the sheet right to left with frozen headings, filters and number cells', () => {
    expect(exportWriter).toContain('$this->writeBytes($stream, "\\xEF\\xBB\\xBF");')
    expect(exportWriter).toContain("fputcsv($stream, array_map($this->escapeCsv(...), $row), ',', '\"', '')")
    expect(exportWriter).toContain("$sheet->setRightToLeft(in_array(app()->getLocale(), ['he', 'ar', 'fa', 'ur'], true));")
    // Formy's API renders in Hebrew whatever the browser asks, so every export is a Hebrew one.
    expect(read('api/app/Http/Middleware/SetLocale.php')).toContain("app()->setLocale(config('app.locale', 'he'));")
    expect(read('api/config/app.php')).toContain("'locale' => env('APP_LOCALE', 'he'),")
    expect(exportWriter).toContain("$sheet->freezePane('A2');")
    expect(exportWriter).toContain('$sheet->setAutoFilter(')
    const numeric = read('api/app/Service/Forms/NumericAnswer.php')
    expect(numeric).toContain("public const TYPES = ['number', 'rating', 'scale', 'slider'];")
    expect(numeric).toContain("private const LEADING_ZERO = '/^-?0[0-9]/';")
  })

  it('saves a phone with the country code and without the leading zero, so the sheet keeps it as text', () => {
    // The country picker drops a typed leading 0 and prefixes the picked code and dial code...
    const phoneInput = read('client/components/forms/heavy/PhoneInput.vue')
    expect(phoneInput).toMatch(/if \(val && val\.startsWith\('0'\)\) \{\s+val = val\.substring\(1\)/)
    expect(phoneInput).toContain('selectedCountryCode.value.code + selectedCountryCode.value.dial_code + val')
    // ...the API strips the two-letter code, leaving +972 and the number...
    const phoneValue = read('api/app/Service/Forms/PhoneInputValue.php')
    expect(phoneValue).toContain("preg_match('/^[a-z]{2}(?![a-z])/i', $value)")
    expect(phoneValue).toContain('return substr($value, 2);')
    expect(storeJob).toContain('$finalData[$field[\'id\']] = \\App\\Service\\Forms\\PhoneInputValue::normalize($field, $answerValue);')
    // ...the example template's phone uses the picker, and a phone is never a number cell.
    const event = JSON.parse(read(`client/data/templates/content/${DEMO_FORM.template}.json`)).template.structure.properties
    const phone = event.find((field: { name: string }) => field.name === 'טלפון נייד')
    expect(phone.type).toBe('phone_number')
    expect(phone.use_simple_text_input).toBeFalsy()
    expect(read('api/app/Service/Forms/NumericAnswer.php')).not.toContain("'phone_number'")
    // The CSV row tells the reader how to keep such numbers as they are, in Excel's menu names only: what Excel does
    // with them on its own is Microsoft's product fact (verdict 1, lane H's H1c), so the page doesn't state it.
    const csvKnow = FORMAT_ROWS.find((row: { id: string }) => row.id === 'csv').know
    expect(csvKnow).toContain('טלפונים עם הקידומת הבינלאומית')
    expect(csvKnow).toContain('From Text/CSV')
    expect(csvKnow).not.toMatch(/12 ספרות|כתיב מדעי|Excel מוחק/)
  })

  it('states the Excel limits the writer enforces, and the worked example that follows from them', () => {
    expect(exportWriter).toContain(`public const MAX_XLSX_CELLS = ${XLSX_LIMITS.cells};`)
    expect(exportWriter).toContain(`mb_strlen($text) > ${XLSX_LIMITS.cellCharacters}`)
    expect(exportWriter).toContain(`public const MAX_XLSX_TEXT_BYTES = ${XLSX_LIMITS.textMb * 1024 * 1024};`)
    expect(exportWriter).toContain('$bytes > self::MAX_XLSX_TEXT_BYTES')
    expect(exportWriter).toContain("throw ValidationException::withMessages(['format' => trans('messages.form_submission.export_xlsx_limit')]);")
    // The dialog shows the server's own message first; failed_xlsx is only its fallback.
    expect(messages).toContain(`'export_xlsx_limit' => '${FILE_LABELS.xlsxLimit}',`)
    expect(exportModal).toContain('const errorMessage = computed(() => readableServerMessage(error.value, { locale: locale.value }) ??')
    // The heading row counts: (responses + 1) x columns.
    expect(exportWriter).toContain('($total + 1) * count($fields) > self::MAX_XLSX_CELLS')
    expect((XLSX_EXAMPLE_RESPONSES + 1) * XLSX_EXAMPLE_COLUMNS).toBe(XLSX_LIMITS.cells)
    expect(Number.isInteger(XLSX_EXAMPLE_RESPONSES)).toBe(true)
  })

  it('starts every data export with the encoded id the archives use as folder names, and writes the date in UTC', () => {
    expect(exportWriter).toContain('$value = Hashids::encode($submission->id);')
    expect(archiveWriter).toContain('$reference = Hashids::encode($submission->id);')
    expect(archiveWriter).toContain("$entry = $reference . '/submission.pdf';")
    expect(archiveWriter).toContain("$zip->addFile($indexPath, 'manifest.jsonl')")
    // The table shows the database id, which is not the export's reference.
    expect(read('client/components/open/tables/SubmissionOverview.vue')).toMatch(/overview\.reference/)
    expect(read('api/app/Http/Resources/FormSubmissionResource.php')).toContain("'id' => $this->id,")
    expect(read('api/config/app.php')).toContain("'timezone' => 'UTC',")
    expect(exportWriter).toContain("$submission->created_at->toISOString() : $submission->created_at->format('Y-m-d H:i')")
    expect(exportWriter).not.toMatch(/Asia\/Jerusalem|setTimezone/)
  })

  it('prepares more than 1,000 responses, and every ZIP, in the background for up to 15 minutes, and emails nothing', () => {
    expect(read('api/app/Service/Forms/FormExportService.php')).toContain(`public const SYNC_EXPORT_THRESHOLD = ${SYNC_EXPORT_THRESHOLD};`)
    const controller = read('api/app/Http/Controllers/Forms/FormSubmissionController.php')
    expect(controller).toContain("if (str_ends_with($format, '_zip') || $exportService->shouldExportAsync($form, $submissionCount)) {")
    const job = read('api/app/Jobs/Form/ExportFormSubmissionsJob.php')
    expect(job).toContain(`public const TIMEOUT_SECONDS = ${EXPORT_TIMEOUT_MINUTES * 60};`)
    expect(job).not.toMatch(/Mail::|Notification::|->notify\(/)
    expect(lookup('editor.export.background_help')).toBe(UI_LABELS['editor.export.background_help'])
    // The scope is frozen when the export starts, and a vanished response fails it.
    expect(exportWriter).toContain("throw new RuntimeException(trans('messages.form_submission.export_scope_changed'));")
    expect(messages).toContain(`'export_scope_changed' => '${FILE_LABELS.scopeChanged}',`)
  })

  it('expires file links in exports by the workspace policy: 24 hours unless an admin picks 3, 7, 14 or 30 days', () => {
    const policy = read('api/app/Service/Forms/ExternalSubmissionFileLinkPolicy.php')
    expect(policy).toContain(`public const DEFAULT_EXPIRATION_HOURS = ${FILE_LINK_HOURS.default};`)
    const allowed = policy.slice(policy.indexOf('ALLOWED_EXPIRATION_HOURS = ['), policy.indexOf('];', policy.indexOf('ALLOWED_EXPIRATION_HOURS = [')))
    expect([...allowed.matchAll(/(\d+),/g)].map((match) => Number(match[1]))).toEqual([...FILE_LINK_HOURS.options])
    expect(read('client/components/workspaces/settings/ExternalFileLinks.vue')).toMatch(/name: 24,[\s\S]*name: 72,[\s\S]*name: 168,[\s\S]*name: 336,[\s\S]*name: 720,/)
    expect(read('client/components/workspaces/settings/Modal.vue')).toMatch(/v-if="workspace && workspace\.is_admin"[\s\S]*?external_file_links\.tab_label/)
    expect(read('api/app/Service/Forms/FormExportService.php')).toContain('return $this->externalFileLinkPolicy->expiresAt($form->workspace);')
  })

  it('never exports IP addresses, and splits rows per item only in CSV and XLSX', () => {
    expect(exportLibrary).toContain("const TABLE_ONLY_COLUMNS = new Set(['id', 'select', 'actions', 'signing_status', 'ip_address'])")
    expect(exportWriter).not.toMatch(/ip_address/)
    expect(exportRequest).toContain("public const ITEM_ROW_FORMATS = ['csv', 'xlsx'];")
    expect(exportLibrary).toContain("const ITEM_ROW_FORMATS = new Set(['xlsx', 'csv'])")
  })

  it('leaves a removed field out unless the owner ticks it in the custom columns', () => {
    // ״כל שדות התשובה הפעילים״ takes each field's default, which is off for a removed field.
    expect(exportLibrary).toContain('[properties(form?.removed_properties), true]')
    expect(exportLibrary).toContain('default: !removed,')
    expect(exportLibrary).toContain("columnMode === 'custom' ? chosen.has(field.id) : columnMode === 'visible'")
    expect(exportLibrary).toContain('? !field.removed && context.columns[field.id] === true : field.default,')
  })

  it('quotes the words the files carry exactly as the API writes them', () => {
    expect(messages).toContain(`'export_created_at_header' => '${FILE_LABELS.createdAt}',`)
    expect(messages).toContain(`'export_status_header' => '${FILE_LABELS.status}',`)
    expect(messages).toContain(`'status_completed' => '${FILE_LABELS.statusCompleted}',`)
    expect(messages).toContain(`'status_in_progress' => '${FILE_LABELS.statusPartial}',`)
    expect(messages).toContain(`'export_item_number_header' => '${FILE_LABELS.itemNumber}',`)
    expect(messages).toContain(`'sync_export_filename_suffix' => '${FILE_LABELS.fileName}',`)
    expect(messages).toContain(`'matching_ambiguous' => '${FILE_LABELS.ambiguousMatch}',`)
    expect(read('api/resources/lang/he/evidence.php')).toContain(`'response_locked' => '${FILE_LABELS.responseLocked}',`)
    expect(read('api/app/Service/Forms/FormSubmissionFormatter.php')).toContain(`$field['name'] = $field['name'] . ' ${FILE_LABELS.removedSuffix}';`)
    // The table's own column carries the same words as the file's header.
    expect(UI_LABELS['forms.submissions.columns.created_at']).toBe(FILE_LABELS.createdAt)
  })

  it('keeps respondent formulas from running, and leaves numbers alone', () => {
    const guard = read('api/app/Service/Forms/SpreadsheetFormulaGuard.php')
    expect(guard).toContain('[=+\\-@]')
    expect(guard).toContain('return $controlPrefix || $formula ? "\'".$value : $value;')
    expect(guard).toContain('($preserveNumeric && is_numeric($value))')
    expect(exportWriter).toContain('SpreadsheetFormulaGuard::escape($value, preserveNumeric: true)')
  })

  it('lists 100 responses a page, searches the answers themselves, and shows a card per response on a phone', () => {
    expect(read('api/app/Http/Controllers/Forms/FormSubmissionController.php')).toContain(`$perPage = min((int) request()->get('per_page', ${RESPONSES_PER_PAGE}), ${RESPONSES_PER_PAGE});`)
    expect(read('client/composables/query/forms/useFormSubmissions.js')).toContain(`const perPage = ref(${RESPONSES_PER_PAGE})`)
    expect(read('api/app/Service/Forms/SubmissionExportQuery.php')).toContain('WHERE kv.value ILIKE ?')
    const table = read('client/components/open/tables/OpenTable.vue')
    expect(table).toContain('<SubmissionCards')
    expect(table).toContain('hidden shrink-0 items-center rounded-lg bg-neutral-100 p-1 md:flex')
    expect(table).toContain('const canModify = computed(() => Boolean(workspace.value && !workspace.value.is_readonly))')
    expect(lookup('forms.submissions.fields.hint')).toContain('עד שלושה שדות')
    const detail = read('client/components/open/components/ViewSubmissionModal.vue')
    expect(detail).toContain('!field.isRemoved || hasSubmissionValue(')
    expect(detail).toContain('if (!submission.value?.is_signed || !submission.value?.submission_id) return null')
    // A read-only member exports: the export asks only for `view`.
    expect(read('api/app/Http/Controllers/Forms/FormSubmissionController.php')).toMatch(/public function export\([^)]*\)\s*\{\s*\$this->authorize\('view', \$form\);/)
  })

  it('summarises every plan\'s answers per question, from six months back and at most the latest 10,000', () => {
    const summary = read('api/app/Service/Forms/FormSummaryService.php')
    expect(summary).toContain(`private const MAX_SUBMISSIONS_FOR_SUMMARY = ${SUMMARY_MAX_RESPONSES};`)
    expect(summary).toContain(`private const TEXT_LIST_LIMIT = ${SUMMARY_TEXT_PAGE};`)
    expect(summary).not.toMatch(/\bnps\b/i)
    const summaryPage = read('client/components/open/forms/components/FormSummary.vue')
    expect(summaryPage).toContain(`fromDate.setMonth(toDate.getMonth() - ${SUMMARY_DEFAULT_MONTHS})`)
    // The range is in the viewer's local calendar days; the API converts those bounds to UTC.
    expect(summaryPage).toContain('date_range: [localDateString(fromDate), localDateString(toDate)],')
    expect(summaryPage).toContain('tz: timezone,')
    expect(summary).toContain('return SubmissionReadQuery::forForm($form, $status, $dateFrom, $dateTo, $timezone);')
    const readQuery = read('api/app/Service/Forms/SubmissionReadQuery.php')
    expect(readQuery).toContain("CarbonImmutable::createFromFormat('!Y-m-d', $dateFrom, $timezone)->startOfDay()->utc()->toDateTimeString()")
    expect(readQuery).toContain("CarbonImmutable::createFromFormat('!Y-m-d', $dateTo, $timezone)->startOfDay()->addDay()->utc()->toDateTimeString()")
    // Nothing on the summary exports, prints or shares it.
    expect(summaryPage).not.toMatch(/export|download|print|share/i)
    // Numeric calculated fields have summary cards.
    const blockTypes = JSON.parse(read('api/resources/data/forms/blocks_types.json'))
    expect(blockTypes.computed.summary_type).toBe('numeric_stats')
    expect(summary).toContain("'computed' => match ($property['mode'] ?? 'number')")
    expect(blockTypes.number.summary_type).toBe('numeric_stats')
    expect(blockTypes.rating.summary_type).toBe('rating')
    expect(blockTypes.select.summary_type).toBe('distribution')
    expect(blockTypes.date.summary_type).toBe('date_summary')
    // The tab is listed for every plan, before anything conditional.
    const show = read('client/pages/forms/[slug]/show.vue')
    expect(show.indexOf("key: 'summary'")).toBeLessThan(show.indexOf('if (!workspace.value?.is_readonly)'))
    expect(planValues('response_summary')).toEqual(['true', 'true', 'true', 'true', 'true'])
  })

  it('states each plan gate as plans.php and the plan matrix hold it', () => {
    for (const feature of ['response_summary', 'editable_submissions', 'partial_submissions', 'database_fields_update', 'ip_tracking', 'email_advanced_recipients', 'pro_integrations', 'analytics']) {
      expect(planValues(feature), feature).toEqual(matrixValues(feature))
    }
    expect(PLAN_GATES).toMatchObject({ summary: 'Free', editable: 'Basic', partial: 'Basic', update: 'Lite', ip: 'Basic', fileUpload: 'Lite', itemLists: 'Basic', team: 'Basic', respondentCopy: 'Lite', proIntegrations: 'Basic', pdfTemplates: 'Basic' })
    // The integrations tab names one plan for each group of connections.
    const registry = JSON.parse(read('api/resources/data/forms/integrations.json'))
    expect(Object.fromEntries(['email', 'google_sheets', 'webhook', 'sms', 'google_drive', 'slack', 'discord', 'telegram', 'morning'].map((id) => [id, registry[id].required_feature ?? null]))).toEqual({
      email: null, google_sheets: null, webhook: null, sms: 'phone_delivery', google_drive: 'file_upload', slack: 'pro_integrations', discord: 'pro_integrations', telegram: 'pro_integrations', morning: 'morning_integration',
    })
    expect(matrixValues('phone_delivery')).toEqual(matrixValues('email_advanced_recipients'))
    expect(matrixValues('file_upload')).toEqual(matrixValues('email_advanced_recipients'))
    expect(matrixValues('morning_integration')).toEqual(matrixValues('pro_integrations'))
    // The PDF template editor sits behind the analytics gate.
    expect(read('api/app/Http/Controllers/Forms/PdfTemplateController.php')).toContain('PlanPolicy::assertCanViewAnalytics($workspace);')
    expect(PLAN_ROWS.map((row: { tier: string }) => row.tier)).toEqual(FALLBACK_PLAN_MATRIX.tier_order)
    for (const row of PLAN_ROWS) {
      const features = FALLBACK_PLAN_MATRIX.tiers[row.tier].features
      expect(row.editable === 'כלול', row.tier).toBe(features.editable_submissions === true)
      expect(row.partial === 'כלול', row.tier).toBe(features.partial_submissions === true)
      expect(row.update === 'כלול', row.tier).toBe(features.database_fields_update === true)
      expect(row.ip === 'כלול', row.tier).toBe(features.ip_tracking === true)
      expect(row.base, row.tier).toBe('כלול')
    }
    // The trial withholds team invites, not editing, partial responses or updates.
    expect(read('api/app/Service/Plans/PlanPolicy.php')).toContain("TRIAL_WITHHELD_FEATURES = ['bulk_send', 'phone_delivery', 'team_invites']")
    expect(read('client/components/open/forms/fields/components/EmailFieldSubmissionCopySettings.vue')).toContain('feature="email_advanced_recipients"')
  })

  it('lets respondents edit through a UUID link and a thank-you button, and locks signed responses for everyone', () => {
    const success = read('client/components/open/forms/FormSuccessPage.vue')
    expect(success).toContain('v-if="offersEdit"')
    expect(success).toContain('props.form?.editable_submissions && props.submissionId && props.submissionEditable')
    expect(success).toContain('{{ form.editable_submissions_button_text }}')
    // The email's edit button, like every edit link, is built by the one service that leaves a signed response out.
    expect(read('api/resources/views/mail/form/email-notification.blade.php')).toContain("@if(!empty($editSubmissionUrl))")
    const notification = read('api/app/Notifications/Forms/FormEmailNotification.php')
    expect(notification).toContain("($this->integrationData->link_edit_submission ?? false) || ! $form->editable_submissions")
    expect(notification).toContain('SubmissionUrlService::respondentEditUrl($form, (int) $submissionId)')
    expect(read('api/app/Models/Forms/FormSubmission.php')).toContain('public function isSignedForRespondent(): bool')
    expect(read('api/app/Http/Controllers/Forms/PublicFormController.php')).toContain('if (!Str::isUuid($submission_id)) {')
    expect(storeJob).toContain("abort(423, trans('evidence.errors.response_locked'));")
    expect(storeJob).toContain("abort(403, trans('evidence.errors.response_locked'));")
    expect(storeJob).toContain("abort(423, trans('messages.form_submission.signing_flow_locked'));")
    // An ordinary signed response stays editable for its owner, and is then refused as a signed PDF and left out of a PDF ZIP.
    expect(read('api/app/Http/Controllers/Forms/FormSubmissionController.php')).toContain("'message' => trans('messages.form_submission.pdf_amended_after_signing'),")
    expect(archiveWriter).toContain("$this->index($index, ['submission_id' => $reference, 'kind' => 'pdf_withheld', 'reason' => 'edited_after_signing']);")
    // Two editors cannot overwrite each other: every edit checks the revision it started from.
    expect(storeJob).toContain('SubmissionRevision::check($submission, $this->expectedSubmissionRevision')
    expect(lookup('forms.response_revision.conflict')).toBeTruthy()
  })

  it('tells a webhook an edit from a new response, and sends nothing for a partial one', () => {
    const webhook = read('api/app/Integrations/Handlers/WebhookIntegration.php')
    expect(webhook).toContain(`public const EVENT_SUBMISSION_CREATED = '${WEBHOOK_EVENTS.created}';`)
    expect(webhook).toContain(`public const EVENT_SUBMISSION_UPDATED = '${WEBHOOK_EVENTS.updated}';`)
    expect(webhook).toContain(`$headers = ['${WEBHOOK_EVENTS.header}' => $this->eventName()];`)
    expect(webhook).toContain('return $this->event->isEdit ? self::EVENT_SUBMISSION_UPDATED : self::EVENT_SUBMISSION_CREATED;')
    expect(storeJob).toMatch(/if \(!\$this->isPartial\) \{\s*FormSubmitted::dispatch\(/)
    expect(read('api/app/Service/Integrations/Sheets/SheetsDeliveryRegistrar.php')).toContain('if ($isPartial || $wasAlreadyCompleted || !$submissionId) {')
    expect(read('api/app/Integrations/Handlers/GoogleSheetsIntegration.php')).toContain("$this->skip('integration_created_after_submission');")
  })

  it('updates only an unambiguous match, never on file, signature or list fields', () => {
    expect(storeJob).toContain("in_array($property['type'], ['signature', 'files', 'repeater', 'matrix', 'multi_select'], true)")
    expect(storeJob).toMatch(/if \(\$records->count\(\) > 1\) \{\s*throw ValidationException::withMessages\(\['data' => trans\('messages\.form_submission\.matching_ambiguous'\)\]\);/)
    const settings = read('client/components/open/forms/components/form-components/FormSubmissionSettings.vue')
    expect(settings).toContain('!field.hidden &&')
    expect(settings).toContain('!["files", "signature", "multi_select", "matrix", \'payment\'].includes(field.type)')
    // The editor's own help text says what the server does with several matches.
    expect(lookup('editor.form_settings.submission.update_help_text')).toContain('יותר מרשומה אחת')
  })

  it('deletes a response and its files for good, keeps forms restorable from the trash, and gates no retention', () => {
    expect(read('api/app/Models/Forms/FormSubmission.php')).not.toMatch(/SoftDeletes/)
    const staged = read('api/app/Service/Forms/StageFormSubmissionFileDeletions.php')
    expect(staged).toContain('$this->filePathService->descriptorsFromData($form, $submission->data)')
    expect(staged).toContain('$this->filePathService->pdfDescriptors($submission)')
    expect(lookup('dashboard.form_card.delete_modal.body')).toContain('אפשר לשחזר אותו ואת התגובות שלו מהאשפה')
    expect(plans).not.toMatch(/retention/)
    expect(read('api/app/Service/Forms/DeleteFormSubmission.php')).toContain("->where('updated_at', '<=', $cutoff)")
    // A saved draft on a form that does not keep partial responses goes once its link expires.
    expect(read('api/config/formy.php')).toContain(`'link_ttl_days' => (int) env('FORMY_SAVE_FOR_LATER_LINK_TTL_DAYS', ${RESUME_LINK_DAYS}),`)
    expect(read('api/app/Service/Forms/SaveForLater/ResumeLinks.php')).toContain('if ($form === null || $form->collectsPartialResponses()) {')
    expect(lookup('editor.form_settings.submission.retention_exempt_description')).toContain('Morning')
  })

  it('gives API tokens no route to responses, and states the MCP reading limit the assistants page states', () => {
    // A token's request is refused as 404 unless its route name is mapped, and no response route is.
    const guard = read('api/app/Http/Middleware/AuthenticateWithJwtOrSanctum.php')
    expect(guard).toMatch(/if \(! \$routeName \|\| ! array_key_exists\(\$routeName, \$abilityMap\)\) \{\s*throw new NotFoundHttpException\(\);/)
    expect(read('api/config/sanctum-routes.php')).not.toMatch(/'open\.forms\.submissions\./)
    // The export and its status check are among those response routes.
    const routes = read('api/routes/api.php')
    expect(routes).toContain("->name('export.status');")
    expect(routes).toMatch(/Route::prefix\('\/\{form\}\/submissions'\)->name\('submissions\.'\)/)
    expect(MCP_RESPONSES_PER_REQUEST).toBe(MCP_LIMITS.responsesPerRequest)
  })

  it('names fields the example templates really have', () => {
    const names = (value: unknown): string[] => {
      if (Array.isArray(value)) return value.flatMap(names)
      if (value && typeof value === 'object') {
        const node = value as Record<string, unknown>
        return [...(typeof node.name === 'string' ? [node.name] : []), ...Object.values(node).flatMap(names)]
      }
      return []
    }
    for (const { template, field } of EXAMPLE_FIELDS) {
      const file = JSON.parse(readFileSync(resolve(clientRoot, `data/templates/content/${template}.json`), 'utf8'))
      expect(names(file), `${template}: ${field}`).toContain(field)
    }
    for (const example of EXAMPLES) {
      const slug = example.template.to.replace('/templates/', '')
      expect(EXAMPLE_FIELDS.some((item: { template: string }) => item.template === slug), slug).toBe(true)
    }
  })

  it('cites capabilities the manifest, the directory or the code records, with the provenance record the page reads', () => {
    const known = new Set([
      ...capabilities.map((capability: { id: string }) => capability.id),
      ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
      ...CODE_CAPABILITIES.map((capability: { id: string }) => capability.id),
    ])
    for (const id of RESPONSES_AND_EXPORTS_CAPABILITIES) expect(known.has(id), id).toBe(true)
    expect(STATIC_PAGE_PROVENANCE[RESPONSES_AND_EXPORTS_PATH]).toEqual({
      capabilities: [...RESPONSES_AND_EXPORTS_CAPABILITIES],
      lastVerified: RESPONSES_AND_EXPORTS_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
    const exportKnowledge = capabilities.find((capability: { id: string }) => capability.id === 'responses-export').knowledge
    expect(exportKnowledge).toContain('UTF-8 with a byte order mark')
    expect(exportKnowledge).toContain('UTC')
  })
})

describe('responses and exports page: the words it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) {
      expect(label, key).toBe(lookup(key))
    }
  })

  it('quotes nothing in ״…״ that is not an interface label or a word from the files', () => {
    const known = new Set<string>([...Object.values(UI_LABELS) as string[], ...Object.values(FILE_LABELS) as string[], 'לא מתואר'])
    // Field names of the example templates, quoted as each form names them.
    for (const { field } of EXAMPLE_FIELDS) known.add(field)
    const quoted = [...allText.matchAll(/״([^״]+)״/g)].map((match) => match[1])
    expect(quoted.length).toBeGreaterThan(40)
    expect(quoted.filter((label) => !known.has(label))).toEqual([])
  })

  it('prints plain text, never escaped entities', () => {
    expect(pageStrings.filter((text) => /&(?:[a-z]+|#\d+);/i.test(text))).toEqual([])
  })

  it('never claims compliance, NPS, emailed exports, API access to responses or WhatsApp', () => {
    expect(allText).not.toMatch(/תואם GDPR|GDPR compliant|עומד(?:ת)? בחוק/)
    expect(allText).not.toMatch(/(?<!אין )חישוב NPS/)
    expect(allText).not.toMatch(/הקובץ נשלח (?:אליכם )?במייל|נשלח לכם במייל/)
    expect(allText).not.toMatch(/Formy שולחת? (?:הודעות )?בוואטסאפ/)
    expect(allText).not.toMatch(/מפתח API (?:קורא|מייצא|מושך) תגובות/)
  })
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
    'syncThresholdLabel', 'summaryTabLabel', 'editablePlan', 'updatePlan', 'quickFacts', 'sectionNav', 'tabRows', 'whatParagraphs',
    'setupSteps', 'setupNotes', 'formatRows', 'formatNotes', 'columnFacts', 'largeFacts', 'summaryRows', 'summaryNotes',
    'editOwnerParagraphs', 'editSteps', 'editNotes', 'partialParagraphs', 'updateParagraphs', 'deleteFacts', 'privacyFacts', 'planRows',
    'planNote', 'limitRows', 'examples', 'notSupported', 'comparisonRows', 'comparisonNote', 'comparisonSummary', 'faqItems',
    'relatedLinks', 'provenanceExtra', 'screenshots', 'canonicalUrl',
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
  return { page, metadata, schema }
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
  // The shared note (components/global/ContentProvenanceNote.vue), rendered from
  // the module it reads, since this harness compiles templates only.
  app.component('ContentProvenanceNote', Vue.defineComponent({
    props: ['lastVerified', 'author', 'extra'],
    setup: (props) => () => Vue.h('p', { 'data-testid': 'content-provenance-note' }, contentProvenanceNote({
      lastVerified: props.lastVerified ?? null,
      extra: props.extra ?? '',
    })?.text),
  }))
  // The embedded how-to clip has its own tests (how-to-videos.test.ts); here it
  // only has to hold its place and its section-nav anchor.
  app.component('HowToVideoEmbed', Vue.defineComponent({
    props: ['slug', 'heading'],
    setup: (props) => () => Vue.h('section', { id: `video-${props.slug}` }, props.heading),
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

describe('responses and exports page: what it renders', () => {
  it('opens with one h1 and the answer, and says what it is, on which plans, as of when', async () => {
    const { html } = await renderPage()
    const visible = text(html)

    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(visible).toContain(PAGE.heading)
    expect(visible).toContain(PAGE.answer)
    expect(PAGE.answer.length).toBeGreaterThanOrEqual(120)
    expect(PAGE.answer.length).toBeLessThanOrEqual(700)
    expect(PAGE.answer).not.toMatch(/^(כן|לא|אפשר)\b/)
    expect(PAGE.statement).toContain('Formy (פורמי)')
    expect(PAGE.statement).toContain('Basic')
    expect(PAGE.statement).toContain('Lite')
    expect(html).toContain(`datetime="${RESPONSES_AND_EXPORTS_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
    expect(html).toContain('href="#video-view-responses-download-pdf"')
    expect(html).toContain('id="video-view-responses-download-pdf"')
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(PAGE.title).not.toMatch(/^[A-Za-z]/)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description).toContain('Basic')
    expect(page.canonicalUrl.value).toBe(`https://formy.test${RESPONSES_AND_EXPORTS_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(RESPONSES_AND_EXPORTS_PATH)
    // The sitemap dates the page by its data module too, where its words live.
    expect(staticMarketingPageSources(RESPONSES_AND_EXPORTS_PATH)).toContain('client/data/seo/responses-and-exports.js')
  })

  it('renders the export steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${RESPONSES_AND_EXPORTS_PATH}#howto`)
    expect(howTo.step.map((step: { name: string, text: string }) => [step.name, step.text]))
      .toEqual(SETUP_STEPS.map((step: { name: string, text: string }) => [step.name, step.text]))
    for (const [index, step] of SETUP_STEPS.entries()) {
      expect(html).toContain(`id="howto-step-${index + 1}"`)
      expect(visible).toContain(step.text)
    }
    expect(howTo).not.toHaveProperty('totalTime')
  })

  it('shows the formats table with every format the dialog offers', async () => {
    const { html } = await renderPage()
    const visible = text(html)

    for (const row of FORMAT_ROWS) {
      expect(html, row.id).toContain(`id="format-${row.id}"`)
      expect(visible).toContain(row.format)
    }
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

  it('dates the WebPage as the page dates itself, names its author and notes how it was made', async () => {
    const { html, schema } = await renderPage()
    const webPage = schema('WebPage')
    const authorLive = INDEXABLE_STATIC_MARKETING_PATHS.includes(TOMER_GAL.path)

    expect(webPage.dateModified).toBe(RESPONSES_AND_EXPORTS_VERIFIED_AT)
    expect(webPage.datePublished).toBe(RESPONSES_AND_EXPORTS_PUBLISHED_AT)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
    expect(text(html)).toMatch(new RegExp(`מאת ${TOMER_GAL.name}\\s*,\\s*${TOMER_GAL.role}`))
    expect(JSON.stringify([webPage, schema('HowTo'), schema('FAQPage')])).not.toMatch(/speakable|aggregateRating|"review"/)
    const note = contentProvenanceNote({ lastVerified: RESPONSES_AND_EXPORTS_VERIFIED_AT, extra: PROVENANCE_EXTRA })!
    expect(text(html)).toContain(note.text)
    expect(note.text).toContain('העובדות על Formy נבדקו מול המוצר ב-17 באוקטובר 2026')
  })

  it.each([
    [{}, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('enters the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_responses_and_exports' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_responses_and_exports_final' } })
    expect(read('client/lib/auth/signup-ref.js')).toMatch(/'features'/)
  })

  it('links only to pages that exist, never with a ref, and to the owners of the neighbouring jobs', async () => {
    const { html } = await renderPage()
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1])
    const resolves = (path: string) => {
      if (['/', '/editorial-policy', '/register', '/login', '/forms/create'].includes(path)) return true
      if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path)) return true
      const developerDoc = path.match(/^\/developers\/([a-z0-9-]+)$/)
      if (developerDoc) return developerDocs.some((entry: { slug: string }) => entry.slug === developerDoc[1])
      const template = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (template) return Boolean(readFileSync(resolve(clientRoot, `data/templates/content/${template[1]}.json`), 'utf8'))
      return false
    }

    expect(internal.length).toBeGreaterThan(25)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(html.match(/href="\/[^"]*[?&]ref=/g)?.filter((href) => !/\/(register|login|forms\/create)\?/.test(href)) ?? []).toEqual([])
    for (const link of RELATED_LINKS) expect(html).toContain(`href="${link.to}"`)
    for (const example of EXAMPLES) expect(html).toContain(`href="${example.template.to}"`)
    for (const owner of ['/features/pdf-export', '/features/save-and-resume', '/features/form-analytics', '/features/google-sheets-integration', '/features/repeatable-items', '/features/privacy-compliance']) {
      expect(html, owner).toContain(`href="${owner}"`)
    }
  })

  it('cites every competitor fact to the vendor\'s own pages', async () => {
    const { html } = await renderPage()
    const domains: Record<string, string[]> = {
      'Google Forms': ['support.google.com'],
      Jotform: ['www.jotform.com'],
      Tally: ['tally.so'],
    }

    expect(COMPARISON_READ_AT).toBe(RESPONSES_AND_EXPORTS_VERIFIED_AT)
    // The other tools' pages were read on 2026-10-17 (H1c decision log, section 4); a later Formy check must not move it.
    expect(COMPARISON_READ_AT).toBe('2026-10-17')
    expect(COMPARISON_ROWS.map((row: { tool: string }) => row.tool)).toEqual(['Formy', ...Object.keys(domains)])
    for (const row of COMPARISON_ROWS) {
      if (row.tool === 'Formy') {
        expect(row.sources).toEqual([])
        continue
      }
      expect(row.sources.length, row.tool).toBeGreaterThan(0)
      for (const source of row.sources) {
        expect(new URL(source.url).protocol).toBe('https:')
        expect(domains[row.tool], row.tool).toContain(new URL(source.url).host)
        expect(html).toContain(`href="${source.url}"`)
      }
    }
    expect(html).not.toContain('support.microsoft.com')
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

describe('responses and exports page: screenshots', () => {
  const own = ['table', 'phone', 'summary'] as const

  it('ships its own captures as WebP and JPEG, at the size each declares, without metadata', () => {
    expect(Object.keys(SCREENSHOTS)).toEqual(['table', 'phone', 'exportDialog', 'summary'])
    expect(SCREENSHOTS_CAPTURED_AT >= RESPONSES_AND_EXPORTS_VERIFIED_AT).toBe(true)
    for (const key of own) {
      const shot = SCREENSHOTS[key]
      expect(shot.webp, key).toBe(`/img/product/responses-and-exports-${key}-he.webp`)
      expect(shot.jpg, key).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      const jpeg = jpegInfo(readFileSync(resolve(clientRoot, `public${shot.jpg}`)))
      const webp = webpInfo(readFileSync(resolve(clientRoot, `public${shot.webp}`)))
      expect({ width: jpeg.width, height: jpeg.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect({ width: webp.width, height: webp.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect(jpeg.app1, `${key}: Exif or XMP left in the JPEG`).toBe(false)
      expect(webp.chunks.filter((chunk) => ['EXIF', 'XMP '].includes(chunk)), key).toEqual([])
      expect(shot.alt, key).toMatch(/[\u0590-\u05FF]/)
      expect(shot.alt.length, key).toBeGreaterThan(80)
      expect(shot.caption, key).toContain('בהרצה מקומית, עם נתונים בדויים')
    }
  })

  it('reuses the export dialog capture as it is: the same file and size as its source record', () => {
    const shot = SCREENSHOTS.exportDialog
    const source = REPEATABLE_ITEMS_SCREENSHOTS.exportRows

    expect({ webp: shot.webp, jpg: shot.jpg, width: shot.width, height: shot.height })
      .toEqual({ webp: source.webp, jpg: source.jpg, width: source.width, height: source.height })
    for (const file of [shot.webp, shot.jpg]) expect(existsSync(resolve(clientRoot, `public${file}`)), file).toBe(true)
    expect(shot.caption).toContain('נתונים בדויים')
    // The capture shows four formats: the files ZIP needs a form with an upload field.
    expect(shot.alt).not.toContain(UI_LABELS['editor.export.formats.attachments_zip'])
  })

  it('describes the summary card with the demo form\'s own question and options, counted and rounded as the summary does', () => {
    const structure = JSON.parse(read(`client/data/templates/content/${DEMO_FORM.template}.json`)).template.structure
    const question = structure.properties.find((field: { name: string }) => field.name === DEMO_FORM.summaryQuestion)
    const options = question.select.options.map((option: { name: string }) => option.name)
    const counts = DEMO_FORM.summaryCounts as Array<{ value: string, count: number }>
    for (const { value } of counts) expect(options, value).toContain(value)
    expect(counts.reduce((sum, { count }) => sum + count, 0)).toBe(DEMO_FORM.responses)
    // FormSummaryService::formatDistribution: most chosen first, one decimal, options nobody chose left out.
    const service = read('api/app/Service/Forms/FormSummaryService.php')
    expect(service).toContain('arsort($acc[\'counts\']);')
    expect(service).toContain("'percentage' => $total > 0 ? round(($count / $total) * 100, 1) : 0,")
    expect(counts.map(({ count }) => count)).toEqual([...counts.map(({ count }) => count)].sort((a, b) => b - a))
    for (const { value, count } of counts) {
      expect(SCREENSHOTS.summary.alt, value).toContain(`${value} ${count} (${Math.round((count / DEMO_FORM.responses) * 1000) / 10}%)`)
    }
    expect(SCREENSHOTS.summary.alt).toContain('ללא העדפה מיוחדת 4 (33.3%)')
    expect(SCREENSHOTS.summary.alt).toContain('צמחוני 3 (25%)')
    expect(SCREENSHOTS.summary.alt).toContain(`״${UI_LABELS['forms.stats.summary.bar_chart']}״ ו״${UI_LABELS['forms.stats.summary.pie_chart']}״`)
    expect(lookup('forms.stats.summary.answered')).toBe('עם מענה: {count}')
    expect(lookup('forms.stats.summary.skipped')).toBe('ללא מענה: {count}')
  })

  it('renders each one as a sized <picture> with its alt text and caption, in the section it shows', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))
    const at = (key: string) => decoded.indexOf(`src="${SCREENSHOTS[key].jpg}"`)
    // How wide the page shows each capture: the responses tab in eight of the
    // twelve columns of a max-w-5xl grid, the phone view at most 320 CSS
    // pixels, the export dialog in a max-w-md figure (five columns from lg),
    // the summary in a max-w-3xl figure.
    const sizes: Record<string, string> = {
      table: '(min-width: 1104px) 672px, (min-width: 1024px) calc(66.67vw - 64px), calc(100vw - 2.5rem)',
      phone: '(min-width: 360px) 320px, calc(100vw - 2.5rem)',
      exportDialog: '(min-width: 1104px) 404px, (min-width: 488px) 448px, calc(100vw - 2.5rem)',
      summary: '(min-width: 816px) 768px, calc(100vw - 2.5rem)',
    }

    for (const [key, shot] of Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>) {
      expect(decoded, key).toContain(`${captureSourcesHtml(shot, sizes[key])}<img`)
      const img = decoded.match(new RegExp(`<img[^>]+src="${shot.jpg}"[^>]*>`))?.[0]
      expect(img, key).toBeDefined()
      expect(img, key).toContain(`width="${shot.width}"`)
      expect(img, key).toContain(`height="${shot.height}"`)
      expect(img, key).toContain(`alt="${shot.alt}"`)
      expect(img, key).toContain('loading="lazy"')
      expect(text(html), key).toContain(shot.caption)
    }
    // No capture sits in the hero, so none is fetched ahead of the rest.
    expect(decoded).not.toContain('fetchpriority="high"')

    for (const key of ['table', 'phone']) {
      expect(at(key), key).toBeGreaterThan(decoded.indexOf('id="what"'))
      expect(at(key), key).toBeLessThan(decoded.indexOf('id="howto"'))
    }
    expect(at('exportDialog')).toBeGreaterThan(decoded.indexOf('id="howto"'))
    expect(at('summary')).toBeGreaterThan(decoded.indexOf('id="summary"'))
    expect(at('summary')).toBeLessThan(decoded.indexOf('id="edit"'))
    for (const id of ['table', 'phone', 'dialog', 'summary']) expect(html).toContain(`data-testid="responses-exports-${id}-figure"`)

    // The responses tab is this page's own image; the export dialog also illustrates the item-lists page.
    expect(schema('WebPage').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${SCREENSHOTS.table.jpg}`,
      width: SCREENSHOTS.table.width,
      height: SCREENSHOTS.table.height,
      caption: SCREENSHOTS.table.caption,
    })
  })
})

describe('responses and exports page: registered and linked from the site', () => {
  it('has an HTML sitemap label, an llms.txt line and a live keyword-map cluster', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${RESPONSES_AND_EXPORTS_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${RESPONSES_AND_EXPORTS_PATH}`)
    const cluster = (keywordMap as any).clusters.find((item: { id: string }) => item.id === 'responses-and-exports')
    expect(cluster.primaryTarget).toBe(RESPONSES_AND_EXPORTS_PATH)
    expect(cluster).not.toHaveProperty('status')
    expect(cluster.keywords.length).toBeGreaterThanOrEqual(7)
    for (const keyword of cluster.keywords) {
      expect(keyword, keyword.keyword).toMatchObject({ target: RESPONSES_AND_EXPORTS_PATH, status: 'live' })
    }
  })

  it('is linked in context from analytics, PDF export, Google Sheets, item lists, save and resume, and the integrations directory', () => {
    const link = `to="${RESPONSES_AND_EXPORTS_PATH}"`
    for (const file of ['form-analytics', 'pdf-export', 'google-sheets-integration', 'repeatable-items', 'save-and-resume']) {
      expect(read(`client/pages/features/${file}.vue`), file).toContain(link)
    }
    expect(read('client/pages/integrations/index.vue')).toContain(link)
  })

  it('is the owner page of the /features rows it explains', () => {
    for (const id of ['responses-view', 'responses-export', 'response-summary', 'editable-submissions', 'update-existing-record', 'partial-submissions']) {
      const row = CAPABILITY_ROWS.find((item: { id: string }) => item.id === id)
      expect(row.owners[0], id).toBe(RESPONSES_AND_EXPORTS_PATH)
    }
  })
})
