import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import registry from '../../data/forms/integrations.json'
import { NUDGE_WITHHELD_CAPABILITIES } from '../../lib/billing/plan-marketing.js'
import { capabilities } from '../../data/capabilities.js'

const clientRoot = resolve(__dirname, '../..')
const apiRoot = resolve(clientRoot, '../api')

const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const readApi = (path: string) => readFileSync(resolve(apiRoot, path), 'utf8')

/**
 * Morning (חשבונית ירוקה) front-end contract.
 *
 * A Morning document cannot be edited or deleted once issued, so the UI has
 * exactly two jobs it must never get wrong: it must not offer to create a
 * second document for work whose outcome is unknown, and it must not present
 * an error it cannot explain. Both are pinned here.
 */
describe('Morning integration UI', () => {
  const history = read('components/open/integrations/components/MorningIssuanceHistory.vue')
  const editor = read('components/open/integrations/MorningIntegration.vue')

  it('registers the editor component so the modal can resolve it', () => {
    const componentRegistry = read('composables/components/useComponentRegistry.js')

    expect(registry.morning.file_name).toBe('MorningIntegration')
    expect(componentRegistry).toContain("['morning', () => import('~/components/open/integrations/MorningIntegration.vue')]")
  })

  it('never offers a retry based on the state string', () => {
    // `uncertain` means Formy does not know whether a document exists. The
    // server decides what may be attempted; the UI only renders that decision.
    expect(history).toContain('v-if="issuance.can_retry && installationEnabled"')
    expect(history).toContain('v-if="issuance.can_reconcile"')
    expect(history).not.toMatch(/v-if="[^"]*state\s*===\s*'uncertain'[^"]*"[^>]*>\s*ניסיון חוזר/)
    expect(history).not.toMatch(/state\s*!==?\s*'succeeded'/)
  })

  it('asks for confirmation before every irreversible action', () => {
    // Reprocessing paused submissions and activating the integration both
    // produce real tax documents.
    expect(history).toContain('confirm(')
    expect(editor).toContain('showActivationConfirmation')
    expect(editor).toContain('confirmActivation')
  })

  it('opens a new integration inactive', () => {
    // The shared modal defaults every integration to `active`; for a fiscal
    // writer that is the wrong side of the safe default.
    expect(editor).toContain("props.integrationData.status = 'inactive'")
  })

  it('defaults Morning email delivery to off', () => {
    expect(editor).toMatch(/send_email:\s*false/)
  })

  it('previews as a draft so the activation guard cannot mask the real problem', () => {
    expect(editor).toMatch(/status:\s*'inactive'/)
  })

  it('explains every problem code the API can return', () => {
    const validator = readApi('app/Service/Morning/MorningConfigurationValidator.php')
    const preview = readApi('app/Service/Morning/MorningPreviewService.php')

    const codes = new Set<string>()

    // $add('code', ...) and ['code' => 'code', ...]
    for (const source of [validator, preview]) {
      for (const match of source.matchAll(/\$add\('([a-z_]+)'/g)) codes.add(match[1])
      for (const match of source.matchAll(/'code'\s*=>\s*'([a-z_]+)'/g)) codes.add(match[1])
    }

    // Connection statuses are interpolated: $add('connection_' . $status),
    // so the literal scrape yields the bare prefix. Expand it explicitly.
    expect(validator).toContain("'connection_' . \$connection->status")
    codes.delete('connection_');
    ['pending', 'invalid', 'revoked', 'plan_paused'].forEach(status => codes.add(`connection_${status}`))

    expect(codes.size).toBeGreaterThan(10)

    const uncovered = [...codes].filter(code => !editor.includes(`  ${code}:`))
    expect(uncovered, `unexplained Morning problem codes: ${uncovered.join(', ')}`).toEqual([])
  })

  it('reads only the fields the API is willing to return from a preview', () => {
    const preview = readApi('app/Service/Morning/MorningPreviewService.php')

    // `documents/preview` answers with one field — a Base64 PDF — so the
    // editor's numbers come from the request Formy built instead. This test
    // exists because the editor once rendered a table of totals the provider
    // has never sent, against an allow-list that could never match.
    const documentFields = [...preview.matchAll(/'(available|mime|file|reason)' =>/g)]
      .map(match => match[1])

    expect(new Set(documentFields)).toEqual(new Set(['available', 'mime', 'file', 'reason']))

    const renderedDocument = [...editor.matchAll(/previewDocument\.value\?\.([a-zA-Z]+)|document\.([a-zA-Z]+)/g)]
      .map(match => match[1] ?? match[2])
    const unavailable = [...new Set(renderedDocument)].filter(field => !documentFields.includes(field))

    expect(unavailable, `preview fields the API never sends: ${unavailable.join(', ')}`).toEqual([])
  })

  it('renders preview numbers only from keys the payload actually redacts', () => {
    const payload = readApi('app/Service/Morning/MorningDocumentPayload.php')
    const redacted = payload.match(/public function redacted\(\): array\s*\{(.*?)\n    \}/s)?.[1] ?? ''
    const redactedKeys = [...redacted.matchAll(/'([a-z_]+)' =>/g)].map(match => match[1])

    expect(redactedKeys).toContain('unit_price')

    const rendered = [...editor.matchAll(/request\.([a-z_]+)/g)].map(match => match[1])
    const missing = [...new Set(rendered)].filter(field => !redactedKeys.includes(field))

    expect(missing, `preview request fields the API never builds: ${missing.join(', ')}`).toEqual([])
  })

  it('ships Hebrew and English copy for the Unlimited contact-sales path', () => {
    for (const locale of [he, en] as Array<Record<string, any>>) {
      expect(locale.plan_limits.scenarios.morning_integration.title).toBeTruthy()
      expect(locale.plan_limits.scenarios.morning_integration.description).toBeTruthy()
      expect(locale.plan_limits.scenarios.morning_integration.cta).toBeTruthy()
      expect(locale.plan_limits.contact_sales_cta).toBeTruthy()
      expect(locale.integrations.list_option.tooltip_contact_sales).toBeTruthy()
      expect(locale.integrations.list_option.contact_sales_modal_title).toBeTruthy()
      expect(locale.integrations.list_option.contact_sales_modal_description).toContain('{name}')
    }
  })

  it('hides the workspace credentials tab unless Morning is enabled or credentials exist', () => {
    // This used to require `workspace.is_admin && morningEnabled`, which meant
    // flipping the kill switch hid the only screen that can revoke a stored
    // Morning API key. The switch stops writes; it must not strand credentials.
    // See morning-settings-tab-visibility.test.ts for the full boundary.
    const modal = read('components/workspaces/settings/Modal.vue')

    expect(modal).toContain("useFeatureFlagRef('integrations.morning', false)")
    expect(modal).toContain('workspace.is_admin && showMorningTab')
    expect(modal).toContain('has_morning_connections')
  })

  it('never asks anyone to paste a key, and never shows one back', () => {
    // Morning is connected by approval only: the owner types their Morning
    // email and approves an email from Morning. Nothing here may collect or
    // render a key, and the API no longer accepts one.
    const surfaces = [
      'components/workspaces/settings/Morning.vue',
      'components/morning/MorningConnectFlow.vue',
      'components/morning/MorningConnectionCard.vue',
      'components/morning/MorningDisconnectDialog.vue',
      'components/morning/MorningMoveFormsDialog.vue',
      'components/open/integrations/MorningIntegration.vue',
      'api/morning.js',
    ].map(read).join('\n')

    expect(surfaces).not.toMatch(/api_key_id|api_key_secret|api_secret|rotateForm|createForm/)
    expect(surfaces).not.toContain('credential_fingerprint')

    const controller = readApi('app/Http/Controllers/Morning/MorningConnectionController.php')
    expect(controller).not.toMatch(/'api_key_(id|secret)' => \[/)
    expect(controller).not.toContain('function rotate(')
    expect(controller).not.toContain('function store(')
  })

  it('has a next step for every answer Morning can give to a connection request', () => {
    const outcomes = readApi('app/Service/Morning/Partner/MorningPartnerRequestOutcome.php')
    const copy = read('lib/morning/connect-copy.js')
    const block = copy.slice(copy.indexOf('export const OUTCOME_COPY'), copy.indexOf('export const CONNECTION_PROBLEM_COPY'))

    const cases = [...outcomes.matchAll(/case [A-Z_]+ = '([a-z_]+)';/g)].map(match => match[1])
    expect(cases.length).toBeGreaterThan(15)

    for (const outcome of cases) {
      expect(block, `${outcome} has no Hebrew next step`).toMatch(new RegExp(`\\b${outcome}: \\{\\s*title: '[^']*[\\u0590-\\u05FF]`))
    }
  })

  it('explains every way Morning can refuse a connection that was working', () => {
    const health = readApi('app/Service/Morning/MorningConnectionHealth.php')
    const tokens = readApi('app/Service/Morning/MorningTokenProvider.php')
    const copy = read('lib/morning/connect-copy.js')
    const block = copy.slice(copy.indexOf('export const CONNECTION_PROBLEM_COPY'), copy.indexOf('const DEFAULT_PROBLEM'))

    const codes = new Set([
      ...[...health.matchAll(/'([a-z_]+)',\n/g)].map(match => match[1]),
      ...[...tokens.matchAll(/\['([a-z_]+)', 'messages\.morning\.[a-z_]+'\]/g)].map(match => match[1]),
      'verification_unavailable',
    ])
    expect(codes).toContain('partner_cancelled')

    for (const code of codes) {
      expect(block, `${code} has no explanation`).toContain(`${code}: {`)
    }
  })

  it('speaks to customers without technical words', () => {
    // No API, key, token, secret, partner or webhook — in either language —
    // in anything a customer reads while connecting. Staff-only controls are
    // the one place the word "sandbox" may appear.
    const copy = read('lib/morning/connect-copy.js')
    const strings = [...copy.matchAll(/'([^'\n]*[\u0590-\u05FF][^'\n]*)'/g)].map(match => match[1]).join('\n')

    const flow = read('components/morning/MorningConnectFlow.vue')
    const template = flow.slice(0, flow.indexOf('<script setup>'))
    const customerTemplate = template.replace(/<!--[\s\S]*?-->/g, '').replace(/<fieldset[\s\S]*?<\/fieldset>/g, '')

    const help = read('components/morning/MorningRequestHelp.vue')
    const helpTemplate = help.slice(0, help.indexOf('<script setup>'))

    for (const text of [strings, customerTemplate, helpTemplate]) {
      expect(text).not.toMatch(/\bAPI\b|token|secret|sandbox|partner|webhook|מפתח|טוקן|אסימון|סוד|פרטנר|סנדבוקס/i)
    }
  })
  it('can explain every failure the server can record', () => {
    const job = readApi('app/Jobs/Morning/IssueMorningDocumentJob.php')

    // `finish()` always sets `error_code` but only sometimes sets
    // `error_message`, and the history used to render the message alone. A
    // row that failed on missing context or a switched-off integration then
    // showed a bare red "נכשל" next to an enabled retry button, with nothing
    // telling the admin that retrying cannot work until they act.
    const codes = [...job.matchAll(/'error_code' => '([a-z_]+)'/g)].map(match => match[1])

    expect(codes.length).toBeGreaterThan(0)

    const errorMap = history.slice(history.indexOf('const ERROR_CODES'), history.indexOf('const SKIP_REASONS'))

    for (const code of new Set(codes)) {
      expect(errorMap).toContain(`${code}:`)
    }

    expect(history).toContain('v-if="issuance.error_code || issuance.error_message"')
  })

  it('can explain every reason a reprocess skips a row', () => {
    const reprocessor = readApi('app/Service/Morning/MorningReprocessor.php')
    const reasons = [...reprocessor.matchAll(/'reason' => '([a-z_]+)'/g)].map(match => match[1])

    expect(new Set(reasons)).toEqual(
      new Set(['integration_inactive', 'submission_missing', 'already_moved', 'not_eligible']),
    )

    const skipMap = history.slice(history.indexOf('const SKIP_REASONS'), history.indexOf('function stateLabel'))

    for (const reason of new Set(reasons)) {
      expect(skipMap).toContain(`${reason}:`)
    }
  })

  it('reports a reprocess count, not the list of queued ids', () => {
    // The endpoint returns `queued` as an array of ids and the count as
    // `queued_count`; interpolating the array printed "נשלחו להפקה: 12,13,14"
    // and an empty batch rendered as no number at all.
    const controller = readApi('app/Service/Morning/MorningReprocessor.php')

    expect(controller).toContain("'queued' => $queued->all()")
    expect(controller).toContain("'queued_count' => $queued->count()")

    expect(history).toContain('response?.queued_count')
    expect(history).not.toMatch(/\$\{response\?\.queued\s*\?\?/)

    // Skipped rows have to reach the admin: after a bulk reprocess that
    // queued nothing, a lone "0" is indistinguishable from a broken button.
    expect(history).toContain('skipReasons(skipped)')
  })

  it('labels the VAT dropdown by Morning\u2019s enum, not by intuition', () => {
    // DocumentVatType is 0 = default for the business, 1 = the whole document
    // is exempt, 2 = mixed. The intuitive reading \u2014 1 means "liable" \u2014 is
    // wrong and inverts the meaning: a VAT-registered business that picks the
    // option it thinks says "\u05d7\u05d9\u05d9\u05d1 \u05d1\u05de\u05e2\u05f4\u05de" would issue every invoice VAT-exempt,
    // which is a tax filing problem, not a display bug.
    const block = editor.slice(editor.indexOf('const vatTypes'), editor.indexOf('const languages'))

    expect(block).toMatch(/value:\s*0,\s*label:\s*'\u05db\u05e8\u05d2\u05d9\u05dc/)
    expect(block).toMatch(/value:\s*1,\s*label:\s*'\u05d4\u05de\u05e1\u05de\u05da \u05db\u05d5\u05dc\u05d5 \u05e4\u05d8\u05d5\u05e8/)
    expect(block).toMatch(/value:\s*2,\s*label:\s*'\u05de\u05e2\u05d5\u05e8\u05d1/)

    // The old labels, in any position, are the actual regression.
    expect(block).not.toContain('\u05d7\u05d9\u05d9\u05d1 \u05d1\u05de\u05e2\u05f4\u05de')
    expect(block).not.toContain('\u05e9\u05d9\u05e2\u05d5\u05e8 \u05d0\u05e4\u05e1')
  })

  it('offers currencies as a list rather than asking a business owner to type a code', () => {
    // Free text here meant a Hebrew-speaking user typed "\u05e9\u05e7\u05dc" and the
    // configuration was rejected at issuance time, long after saving.
    expect(editor).toContain('MORNING_CURRENCY_OPTIONS')
    expect(editor).toMatch(/name="data\.currency"[\s\S]{0,120}:options="currencyOptions"/)
  })

  it('explains every failure code the server can store', () => {
    // A code with no entry renders as raw snake_case English in an otherwise
    // Hebrew screen, which reads as a crash rather than as a problem to fix.
    const codes = history.slice(history.indexOf('const ERROR_CODES'), history.indexOf('function errorLabel'))

    for (const code of [
      'missing_context',
      'integration_inactive',
      'configuration_invalid',
      'client_sync_failed',
      'rejected',
      'uncertain',
      'job_failed',
      'worker_lost',
      'never_dispatched',
    ]) {
      expect(codes).toContain(`${code}:`)
    }
  })

  it('does not report a failed connection lookup as having no connection', () => {
    // Telling an admin who already connected Morning that they have no
    // connection sends them to workspace settings to fix nothing.
    expect(editor).toContain('connectionsFailed')
    expect(editor).toContain('v-if="connectionsFailed"')
  })

  it('has Hebrew for every review reason the server can send', () => {
    // `reviewLabel()` falls back to the raw value, so an unmapped reason puts a
    // bare `reconcile_no_match` in the middle of a Hebrew screen. The audience
    // is a business owner, not an engineer reading snake_case.
    const reasons = history.slice(
      history.indexOf('const REVIEW_REASONS = {'),
      history.indexOf('const ERROR_CODES = {'),
    )

    // Cross-checked against the API, so a reason added there fails here rather
    // than shipping as English.
    const sources = [
      'app/Jobs/Morning/IssueMorningDocumentJob.php',
      'app/Service/Morning/MorningReconciler.php',
      'app/Listeners/Forms/IssueMorningDocuments.php',
      'app/Console/Commands/Morning/RecoverStrandedMorningIssuancesCommand.php',
    ].map(readApi).join('\n')

    const emitted = new Set<string>()
    for (const match of sources.matchAll(/'review_reason'\s*=>\s*'([a-z_]+)'/g)) {
      emitted.add(match[1])
    }
    // The allocation-number failure is set through a constant.
    const allocation = readApi('app/Service/Morning/MorningAllocation.php')
    for (const match of allocation.matchAll(/REVIEW_REASON = '([a-z_]+)'/g)) {
      emitted.add(match[1])
    }
    expect(emitted).toContain('tax_authority_allocation_failed')
    // The two the reconciler passes in as a variable.
    emitted.add('reconcile_no_match')
    emitted.add('reconcile_multiple_matches')
    // Both sides of the reconciler's amount-agreement ternaries.
    for (const match of sources.matchAll(/\?\s*'([a-z_]+)'\s*:\s*'([a-z_]+)'/g)) {
      emitted.add(match[1])
      emitted.add(match[2])
    }

    expect(emitted.size).toBeGreaterThan(5)

    for (const reason of emitted) {
      expect(reasons, `${reason} has no Hebrew label`).toContain(`${reason}:`)
      // Hebrew, not a placeholder echoing the key back.
      expect(reasons).toMatch(new RegExp(`${reason}:\\s*'[^']*[\\u0590-\\u05FF]`))
    }
  })
})

/**
 * Morning customer connections are open from the 2026-10-19 switch-on: the
 * production partner code is deployed and MORNING_PARTNER_CUSTOMERS_ENABLED=true.
 * Every in-product surface should now sell the Basic upgrade honestly and
 * describe the email-approval flow.
 */
describe('while connecting a Morning account is open', () => {
  const DARK_PERIOD = /עוד לא (נפתח|פתוח)|עוד אי אפשר לחבר|not open for connecting|no reason to upgrade/
  const prompt = (locale: typeof he) => locale.plan_limits.scenarios.morning_integration
  const morning = capabilities.find((capability: { id: string }) => capability.id === 'morning-invoices')

  it('is the state this build is in', () => {
    expect(NUDGE_WITHHELD_CAPABILITIES).toEqual([])
  })

  it('sells the upgrade in Hebrew and English alike', () => {
    for (const locale of [he, en]) {
      expect(DARK_PERIOD.test(prompt(locale).title), prompt(locale).title).toBe(false)
      expect(DARK_PERIOD.test(prompt(locale).description), prompt(locale).description).toBe(false)
    }
    expect(prompt(he).title).toContain('בייסיק')
    expect(prompt(he).description).toContain('מאשרים את המייל שמורנינג שולחת')
    expect(prompt(en).description).toMatch(/approve the email Morning sends/)
  })

  it('asks customers to upgrade and enable it', () => {
    expect(prompt(he).cta.startsWith('שדרוג')).toBe(true)
    expect(/^upgrade/i.test(prompt(en).cta)).toBe(true)
  })

  it('tells the assistant the same thing', () => {
    expect(DARK_PERIOD.test(morning.knowledge)).toBe(false)
    expect(morning.knowledge).toContain('Morning then sends an approval email')
    expect(morning.knowledge).toContain('6-digit code')
    const planGate = morning.gates.find((gate: { feature?: string }) => gate.feature === 'morning_integration')
    expect(planGate.closed).toContain('email-approval connection flow')
    const manifest = JSON.parse(readApi('resources/data/capability-manifest.json'))
    const served = manifest.capabilities.find((capability: { id: string }) => capability.id === 'morning-invoices')
    expect(DARK_PERIOD.test(served.knowledge)).toBe(false)
    expect(served.knowledge).toContain('Morning then sends an approval email')
  })

  it("keeps the form integration lock on the prompt's own call to action", () => {
    const modal = read('components/open/integrations/components/IntegrationModal.vue')

    expect(modal).toContain("'plan_limits.scenarios.morning_integration.cta'")
  })
})
