import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import { capabilities } from '../../data/capabilities.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { solutionPages as SOLUTION_PAGES } from '../../data/seo/solution-pages.js'
import * as pageData from '../../data/seo/form-access-controls.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { AI_CHAT_SETTING_KEYS } from '../../lib/forms/ai-chat-settings.js'
import { contentProvenanceNote } from '../../lib/seo/content-provenance-note.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS, staticMarketingPageSources } from '../../lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /features/form-access-controls is the page assistants are meant to cite
 * when asked whether a Formy form can take a password, close on a date or stop
 * after a number of registrations. In the 2026-10-16 answer panel, Perplexity
 * named Formy for the response limit but marked its closing date and password
 * as unverified, and Gemini sent readers to a Google Forms add-on for what
 * Google Forms now does natively. So every fact the page states is pinned here
 * to the code that makes it true: each respondent state to the policy,
 * middleware and resource that decide it, the limits to the code that
 * enforces them, the plans to the plan matrix, every quoted label to the
 * Hebrew the interface renders. The structured data must mirror the page.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const lookup = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)

const {
  AI_EXAMPLE,
  AI_EXAMPLE_CARD_LINE,
  BULK_SEND_TIER,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  COMPONENT_LABELS,
  DEFAULT_MESSAGES,
  EDITABLE_SUBMISSIONS_TIER,
  FAQ_ITEMS,
  FORM_ACCESS_CONTROLS_CAPABILITIES,
  FORM_ACCESS_CONTROLS_PATH,
  FORM_ACCESS_CONTROLS_MODIFIED_AT,
  FORM_ACCESS_CONTROLS_PUBLISHED_AT,
  FORM_ACCESS_CONTROLS_VERIFIED_AT,
  LIMITS,
  PAGE,
  PLAN_FEATURES,
  PLAN_ROWS,
  PROTECTED_PRESET_TIER,
  REFUSED_SEND_MESSAGE,
  RELATED_LINKS,
  REPEATABLE_GROUPS_TIER,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_AT,
  DEMO_FORM,
  SECTION_NAV,
  SETUP_STEPS,
  TEMPLATE_ITEMS,
  TEMPLATE_MESSAGES,
  UI_LABELS,
  UPDATE_EXISTING_TIER,
} = pageData

const pageSource = readFileSync(resolve(clientRoot, 'pages/features/form-access-controls.vue'), 'utf8')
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

const stripTags = (html: string) => html.replace(/<[^>]*>/g, '').trim()

describe('form access controls page: facts pinned to the product', () => {
  it('gives the password, the closing date, the response limit and closing by hand no plan gate', () => {
    const validator = read('api/app/Service/Forms/FormDefinitionValidator.php')
    expect(validator).toContain("'password' => 'sometimes|nullable',")
    expect(validator).toContain("'closes_at' => 'date|nullable',")
    expect(validator).toContain(`'max_submissions_count' => 'integer|nullable|min:${LIMITS.minimumLimit}',`)
    // The public form strips plan features from what it serves; none of these is one.
    expect(read('api/app/Service/Forms/FormCleaner.php')).not.toMatch(/password|closes_at|max_submissions/)
    expect(read('api/config/plans.php')).not.toMatch(/password|closes_at|max_submissions/)
    for (const id of ['close-form', 'form-password', 'publish-form', 'ai-form-lifecycle']) {
      const entry = capabilities.find((candidate: { id: string }) => candidate.id === id)
      expect(entry?.gates ?? [], id).toEqual([])
      expect(CAPABILITY_ROWS.find((row: { id: string }) => row.id === id)?.gates, id).toEqual([])
    }
    for (const id of ['close-form', 'form-password', 'ai-form-lifecycle']) {
      expect(CAPABILITY_ROWS.find((row: { id: string }) => row.id === id)?.owners, id).toContain(FORM_ACCESS_CONTROLS_PATH)
    }
    for (const row of PLAN_ROWS) expect(row.controls, row.tier).toBe('כלול')
  })

  it('names the plans of the capabilities next to it as plans.php and the plan matrix gate them', () => {
    const tiers = FALLBACK_PLAN_MATRIX.tier_order
    const plans = read('api/config/plans.php')
    const lowest = (feature: string) => tiers.find((tier: string) => FALLBACK_PLAN_MATRIX.tiers[tier].features[feature])
    const fromPlans = (feature: string) => {
      const values = [...plans.matchAll(new RegExp(`'${feature}' => (true|false)`, 'g'))].map((match) => match[1] === 'true')
      expect(values, feature).toHaveLength(tiers.length)
      return tiers[values.indexOf(true)]
    }
    expect(UPDATE_EXISTING_TIER).toBe('lite')
    expect(BULK_SEND_TIER).toBe('lite')
    expect(PROTECTED_PRESET_TIER).toBe('basic')
    expect(EDITABLE_SUBMISSIONS_TIER).toBe('basic')
    expect(REPEATABLE_GROUPS_TIER).toBe('basic')
    for (const feature of Object.values(PLAN_FEATURES) as string[]) {
      expect(fromPlans(feature), feature).toBe(lowest(feature))
    }
    expect(read('api/app/Service/Plans/PlanPolicy.php')).toMatch(/TRIAL_WITHHELD_FEATURES = \[[^\]]*'bulk_send'/)
    expect(read('api/config/formy.php')).toContain(`env('FORMY_PLAN_TRIAL_DAYS', ${LIMITS.trialDays})`)
    for (const row of PLAN_ROWS) {
      const plan = FALLBACK_PLAN_MATRIX.tiers[row.tier]
      expect(row.updateExisting, row.tier).toBe(plan.features.database_fields_update ? 'כלול' : 'לא כלול')
      expect(row.bulkSend, row.tier).toBe(plan.features.bulk_send ? 'כלול' : 'לא כלול')
      expect(row.protectedPreset, row.tier).toBe(plan.features.protected_questionnaire ? 'כלול' : 'לא כלול')
      const quota = plan.limits.ai_generations_per_month
      expect(row.ai, row.tier).toBe(quota === null ? 'ללא מכסה חודשית' : new Intl.NumberFormat('he-IL').format(quota))
    }
    // Unsigned responses have no plan quota; signed documents do (Free: 5 a month).
    for (const tier of tiers) expect(FALLBACK_PLAN_MATRIX.tiers[tier].limits.submissions_per_month, tier).toBeNull()
    expect(PAGE.statement).toContain(`(${FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit} בחודש ב-Free)`)
    expect(FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_window).toBe('month')
  })

  it('decides who may send as the policy, the routes and the model do', () => {
    // One rule for every respondent's send: open, under the limit, published.
    expect(read('api/app/Policies/FormPolicy.php')).toMatch(/public function answer\(\?User \$user, Form \$form\)\s*\{\s*return !\$form->is_closed\s*&& !\$form->max_number_of_submissions_reached\s*&& \$form->visibility === 'public';/)
    const controller = read('api/app/Http/Controllers/Forms/PublicFormController.php')
    // A repeat of a send whose first try already stored a response is not a
    // new send: it skips the door, and the job lets it replace those answers
    // only while the same rule still lets the form take them.
    expect(controller).toMatch(/public function answer\(AnswerFormRequest \$request, Form \$form, FormSubmissionProcessor \$formSubmissionProcessor\)\s*\{[^}]*?\/\/ Check if user can answer this form\s*if \(\$landedSubmissionId === null\) \{\s*\$this->authorize\('answer', \$form\);\s*\}/)
    expect(read('api/app/Jobs/Form/StoreFormSubmissionJob.php')).toMatch(/private function landedTakesThisSend\(Form \$form, FormSubmission \$landed\): bool\s*\{[\s\S]*?if \(! Gate::forUser\(null\)->allows\('answer', \$form\)\) \{\s*return false;/)
    // A draft is not served at all; a closed form is served, with its message.
    expect(controller).toMatch(/if \(!in_array\(\$form->visibility, \['public', 'closed'\]\)\) \{\s*abort\(404/)
    // The check runs again inside the stored transaction, for respondents only.
    // A form that sells places drops its cached count first, so the check sees the last place taken.
    expect(read('api/app/Jobs/Form/StoreFormSubmissionJob.php')).toMatch(/if \(\$this->ownerActor === null\) \{\s*(?:if \(FormCapacity::countsPlaces\(\$form\)\) \{[^}]*FormCapacity::forget\(\$form\);\s*\}\s*)?Gate::forUser\(null\)->authorize\('answer', \$form\);/)
    const model = read('api/app/Models/Forms/Form.php')
    expect(model).toContain("return $this->visibility === 'closed' || ($this->closes_at && now()->gt($this->closes_at));")
    expect(model).toContain('return $this->max_submissions_count && $this->max_submissions_count <= $this->submissions_count;')
    // The limit counts completed responses, and a deleted response is gone for good.
    expect(model).toContain('return $this->submissions()->where(\'status\', FormSubmission::STATUS_COMPLETED)->count();')
    expect(read('api/app/Models/Forms/FormSubmission.php')).not.toContain('SoftDeletes')
    expect(read('api/app/Listeners/Forms/InvalidateFormSubmissionCache.php')).toContain("$event->form->forget('submissions_count');")
    expect(read('api/app/Service/Forms/DeleteFormSubmission.php')).toContain("$form->forget('submissions_count');")
    // No scheduled opening anywhere in the form's columns.
    expect(model).not.toMatch(/opens_at|open_at|publish_at|starts_at/)
  })

  it('protects the questions behind the password as the middleware and the resource do', () => {
    const middleware = read('api/app/Http/Middleware/Form/ProtectedForm.php')
    // A signed-in workspace member skips it; everyone else sends its hash.
    expect(middleware).toContain('$userIsFormOwner = Auth::check() && Auth::user()->ownsForm($form);')
    expect(middleware).toContain("$request->headers->get(self::PASSWORD_HEADER_NAME) == hash('sha256', $form->password)")
    // Answers, uploads and code requests sit behind it; the form itself is served truncated.
    const routes = read('api/routes/api.php')
    const guarded = routes.slice(routes.indexOf("Route::middleware('protected-form')->group(function () {"), routes.indexOf("Route::get('assets/{assetFileName}'"))
    for (const route of ["'{form}/answer'", "'{form}/upload-file'", "'{form}/signer-verification/request'"]) expect(guarded, route).toContain(route)
    const resource = read('api/app/Http/Resources/FormResource.php')
    const truncated = resource.slice(resource.indexOf('private function getProtectedForm()'), resource.indexOf('private function workspaceIsPro()'))
    expect(truncated).toContain("'properties' => [],")
    for (const key of ['title', 'description', 'logo_picture', 'cover_picture']) expect(truncated, key).toContain(`'${key}' => $this->${key},`)
    expect(resource).toMatch(/if \(\$this->userIsReadonly\(\)\) \{\s*unset\(\$ownerData\['password'\]\);/)
    // The browser keeps the hash for seven hours after the right password.
    const page = read('client/pages/forms/[slug]/index.vue')
    expect(page).toContain(`getCurrentFormPasswordCookieOptions(60 * 60 * ${LIMITS.passwordRememberedHours}),`)
    expect(page).toContain('cookie.value = sha256(password)')
  })

  it('shows each state to the respondent as the public form renders it', () => {
    const form = read('client/components/open/forms/OpenCompleteForm.vue')
    // Closed wins over full, and an empty closed message falls back to the default.
    expect(form).toMatch(/v-if="form\.is_closed \|\| form\.visibility=='closed'"[\s\S]*?v-else-if="form\.max_number_of_submissions_reached"[\s\S]*?plan_limits\.public_form_unavailable/)
    expect(form).toContain("return hasWords ? normalizeThemeableColors(authored) : t('forms.closed_default')")
    expect(form).toMatch(/<template #password v-if="isPublicFormPage && form\.is_password_protected" >[\s\S]*?t\('forms\.password_label'\)[\s\S]*?t\('forms\.password_protected'\)/)
    expect(read('client/pages/forms/[slug]/index.vue')).toContain("passwordError.value = t('forms.invalid_password')")
    // The last respondent in is thanked, not told the form is closed.
    const renderer = read('client/components/open/forms/OpenForm.vue')
    expect(renderer.indexOf('v-else-if="isSubmitted"')).toBeGreaterThan(0)
    expect(renderer.indexOf('v-else-if="isSubmitted"')).toBeLessThan(renderer.indexOf('v-else-if="$slots.alerts"'))
    // The signed-documents state is decided by SignedQuotaGate when the form loads.
    expect(read('api/app/Http/Resources/FormResource.php')).toContain("'temporarily_unavailable' => \\App\\Service\\Plans\\SignedQuotaGate::refusesEveryCompletion($this->resource)")
    // A form built in the editor starts with these messages.
    const init = read('client/composables/forms/initForm.js')
    expect(init).toContain(`"${DEFAULT_MESSAGES.closed}"`)
    expect(init).toContain(`"${DEFAULT_MESSAGES.limitReached}"`)
    expect(read('api/database/migrations/2026_07_22_000000_localize_legacy_form_copy_defaults.php')).toContain(`NEW_MAX_SUBMISSIONS_TEXT = '${DEFAULT_MESSAGES.limitReached}'`)
    // A refused send reads as the framework's authorization message, in Hebrew.
    expect(read('api/app/Exceptions/Handler.php')).toContain("'This action is unauthorized.' => 'messages.auth.forbidden',")
    expect(read('api/resources/lang/he/messages.php')).toMatch(new RegExp(`'auth' => \\[[\\s\\S]*?'forbidden' => '${REFUSED_SEND_MESSAGE}'`))
    // The messages are rich text, links allowed, and cleaned on save.
    expect(read('client/components/forms/heavy/RichTextAreaInput.client.vue')).toContain("['link'],")
    expect(read('api/config/purify.php')).toContain('a[href|title]')
    expect(read('api/app/Models/Forms/Form.php')).toContain("$this->attributes['max_submissions_reached_text'] = Purify::clean($value);")
  })

  it('reads the closing date in the browser\'s own zone and stores the instant', () => {
    const settings = read('client/components/open/forms/components/form-components/FormSecurityAccess.vue')
    expect(settings).toMatch(/<DateInput\s+:with-time="true"\s+name="closes_at"/)
    // No past-date guard: a date that has passed closes the form at once.
    expect(settings).not.toContain('disable-past-dates')
    expect(read('client/components/forms/heavy/DateInput.vue')).toContain("outputDateFormat: { type: String, default: 'yyyy-MM-dd\\'T\\'HH:mm:ssXXX' },")
    expect(read('api/app/Models/Forms/Form.php')).toContain("$this->attributes['closes_at'] = ($value) ? Carbon::parse($value)->setTimezone('UTC') : null;")
    // The settings reveal each message only with its own setting, and show the status.
    expect(settings).toMatch(/<SettingsReveal :show="isClosing">\s*<RichTextAreaInput\s+name="closed_text"/)
    expect(settings).toMatch(/<SettingsReveal :show="hasSubmissionLimit">\s*<RichTextAreaInput[\s\S]*?name="max_submissions_reached_text"/)
    const badges = read('client/components/open/forms/components/FormStatusBadges.vue')
    expect(badges).toContain('`ייסגר בתאריך ${closesDate}`')
    // Nothing tells the owner the form closed or filled.
    const notices = [...phpFiles('api/app/Notifications'), ...phpFiles('api/app/Mail')]
    expect(notices.length).toBeGreaterThan(0)
    expect(notices.filter((path) => /max_number_of_submissions_reached|closes_at|is_closed/.test(read(path)))).toEqual([])
  })

  it('describes repeat responses as the product handles them', () => {
    // ״טופס לשליחה חוזרת״ only offers a button on the thank-you page.
    expect(read('client/components/open/forms/FormSuccessPage.vue')).toContain('Boolean(props.form?.re_fillable || props.offerNewResponse)')
    expect(lookup('editor.form_settings.submission.re_fillable_help')).toContain('גם כשההגדרה כבויה')
    const job = read('api/app/Jobs/Form/StoreFormSubmissionJob.php')
    // Updating instead of adding: by the chosen fields, only when exactly one response matches, on a plan with it.
    expect(job).toContain("if (!$this->form->hasFeature('database_fields_update')) {")
    expect(job).toContain("trans('messages.form_submission.matching_ambiguous')")
    expect(lookup('editor.form_settings.submission.update_help_text')).toContain('כשרשומה אחת בדיוק תואמת')
    // A bulk invite is spent by its first response, and the form stays public.
    expect(job).toContain('reusable public form URL, so one seat yields one response.')
    expect(job).toContain("'invite_token_hash' => null,")
    // Duplicating copies the row, settings and all, and none of its responses.
    expect(read('api/app/Http/Controllers/Forms/FormController.php')).toContain('$copy = $form->replicate();')
  })

  it('describes the assistant as the code builds its cards', () => {
    const lifecycle = read('api/app/Service/AI/FormChat/FormChatLifecycle.php')
    expect(lifecycle).toContain("public const TIMEZONE = 'Asia/Jerusalem';")
    expect(lifecycle).toContain(`public const MAX_PASSWORD = ${LIMITS.aiPasswordMaxChars};`)
    expect(lifecycle).toContain(`public const MAX_CLOSED_TEXT = ${String(LIMITS.aiClosedTextMaxChars).replace(/(\d)(\d{3})$/, '$1_$2')};`)
    expect(lifecycle).toContain(`return $dateOnly ? $date->setTime(${LIMITS.aiDateOnlyClosesAt.replace(':', ', ')}) : $date;`)
    expect(lifecycle).toContain("if ($date->lessThanOrEqualTo($now)) {")
    expect(lifecycle).toContain('! FormChatOwnerWords::fromParams($params)->wrotePassword($password)')
    // The kept conversation masks the password.
    expect(read('client/lib/forms/ai-chat-requests.js')).toMatch(/secrets\.push\(\[request\.changes\.password, '[^']+', true\]\)/)
    // The response limit is an ordinary setting the assistant changes, not a card.
    expect(AI_CHAT_SETTING_KEYS).toContain('max_submissions_count')
    expect(lifecycle).toContain('Closes after this many responses (the `set_experience` setting max_submissions_count)')
    // The example is a phrasing the manifest records, and the card line is the interface's own.
    const manifest = capabilities.find((entry: { id: string }) => entry.id === 'ai-form-lifecycle')
    expect(manifest.asks.he).toContain(AI_EXAMPLE.prompt)
    expect(AI_EXAMPLE_CARD_LINE).toBe(lookup('editor.ai_chat.requests.closes_at').replace('{date}', AI_EXAMPLE.closesAtLocal))
    // A builder prompt that states a capacity may set the limit.
    expect(read('api/app/Service/AI/Prompts/Form/GenerateFormPrompt.php')).toContain('Set `max_submissions_count` only when the description states a capacity limit.')
  })

  it('names capabilities the manifest, the /features directory or the code records', () => {
    const known = new Set([
      ...capabilities.map((entry: { id: string }) => entry.id),
      ...CAPABILITY_ROWS.map((row: { id: string }) => row.id),
      ...CODE_CAPABILITIES.map((entry: { id: string }) => entry.id),
    ])
    for (const id of FORM_ACCESS_CONTROLS_CAPABILITIES) expect(known.has(id), id).toBe(true)
  })
})

describe('form access controls page: the interface and the templates it quotes', () => {
  it('quotes every interface label exactly as he.json renders it', () => {
    for (const [key, label] of Object.entries(UI_LABELS)) {
      expect(label, key).toBe(lookup(key))
    }
  })

  it('quotes labels written into components exactly as those components render them', () => {
    for (const [label, file] of Object.entries(COMPONENT_LABELS)) {
      expect(read(file as string), label).toContain(label)
    }
  })

  it('quotes nothing in ״…״ that is neither an interface label nor a marked example', () => {
    const known = new Set<string>([
      ...Object.values(UI_LABELS) as string[],
      ...Object.keys(COMPONENT_LABELS),
      ...Object.values(DEFAULT_MESSAGES) as string[],
      REFUSED_SEND_MESSAGE,
      AI_EXAMPLE_CARD_LINE,
      // The screenshots' demo form shows its template's own closing message.
      DEMO_FORM.closedMessage,
      // A phrase readers use, and the comparison's own wording for a fact the cited pages do not state.
      'הראשונים שנרשמים', 'לא מתואר',
      // Other tools' setting names, as their own help pages print them.
      'Set close date or response limit', 'Limit to 1 response', 'One response per person',
    ])
    const templateText = descriptor.template!.content
    const quoted = [...pageStrings, templateText]
      .flatMap((text) => [...text.matchAll(/״([^״]+)״/g)].map((match) => match[1]))

    expect(quoted.length).toBeGreaterThan(40)
    expect(quoted.filter((label) => !known.has(label))).toEqual([])
  })

  it('prints plain text, never escaped entities', () => {
    expect(pageStrings.filter((text) => /&(?:[a-z]+|#\d+);/i.test(text))).toEqual([])
  })

  it('quotes each template\'s own closing message, from templates that leave the date and the limit to the owner', () => {
    expect(TEMPLATE_ITEMS.map((item: { slug: string }) => item.slug)).toEqual(Object.keys(TEMPLATE_MESSAGES))
    for (const item of TEMPLATE_ITEMS) {
      const file = JSON.parse(read(`client/data/templates/content/${item.slug}.json`)).template
      const structure = file.structure
      const message = item.message === 'limit' ? structure.max_submissions_reached_text : structure.closed_text
      expect(stripTags(message), item.slug).toBe(TEMPLATE_MESSAGES[item.slug])
      expect(structure.max_submissions_count ?? null, item.slug).toBeNull()
      expect(structure.closes_at ?? null, item.slug).toBeNull()
      expect(file.publicly_listed, item.slug).toBe(true)
    }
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
    'quickFacts', 'sectionNav', 'whatIntro', 'controlRows', 'setupSteps', 'setupNotes', 'statesIntro', 'stateRows', 'stateNotes',
    'passwordFacts', 'passwordCaveats', 'presetNote', 'deadlinePoints', 'limitPoints', 'onceIntro', 'refillNote', 'onceOptions',
    'aiIntro', 'aiExample', 'aiPoints', 'useCases', 'templatesIntro', 'templateItems', 'templateMessages', 'planRows', 'trialNote',
    'limitRows', 'notSupported', 'comparisonNote', 'comparisonRows', 'faqItems', 'relatedLinks', 'screenshots', 'canonicalUrl',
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
  app.component('CaptureSources', CaptureSources)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

const decode = (value: string) => value
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const markup = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '')
const text = (html: string) => decode(markup(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))

describe('form access controls page: what it renders', () => {
  it('opens with one h1 and the answer, and says what it is, on which plan, as of when', async () => {
    const { html } = await renderPage()
    const visible = text(html)

    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(visible).toContain(PAGE.heading)
    expect(visible).toContain(PAGE.answer)
    expect(PAGE.answer.length).toBeGreaterThanOrEqual(120)
    expect(PAGE.answer.length).toBeLessThanOrEqual(700)
    expect(PAGE.answer).not.toMatch(/^(כן|לא|אפשר)\b/)
    expect(PAGE.statement).toContain('Formy (פורמי)')
    expect(PAGE.statement).toContain('כולל Free')
    expect(PAGE.statement).toContain('אין ב-Formy פתיחה מתוזמנת')
    expect(html).toContain(`datetime="${FORM_ACCESS_CONTROLS_VERIFIED_AT}"`)
    for (const item of SECTION_NAV) expect(html, item.id).toContain(`id="${item.id}"`)
  })

  it('keeps the title, description and canonical within budget and on one URL', async () => {
    const { page, metadata } = await renderPage()

    expect(Vue.unref(metadata.title)).toBe(`${PAGE.title} | Formy`)
    expect(Vue.unref(metadata.title).length).toBeLessThanOrEqual(65)
    expect(Vue.unref(metadata.title)).not.toMatch(/^[A-Za-z]/)
    expect(PAGE.description.length).toBeLessThanOrEqual(160)
    expect(PAGE.description).toContain('בכל המסלולים')
    expect(page.canonicalUrl.value).toBe(`https://formy.test${FORM_ACCESS_CONTROLS_PATH}`)
    expect(metadata.canonical.value).toBe(page.canonicalUrl.value)
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain(FORM_ACCESS_CONTROLS_PATH)
    // The sitemap dates the page by its data module as well as its SFC.
    expect(staticMarketingPageSources(FORM_ACCESS_CONTROLS_PATH)).toContain('client/data/seo/form-access-controls.js')
  })

  it('renders the setup steps as an ordered list that the HowTo mirrors', async () => {
    const { html, schema } = await renderPage()
    const visible = text(html)
    const howTo = schema('HowTo')

    expect(markup(html)).toMatch(/<ol[^>]*>\s*<li[^>]+id="howto-step-1"/)
    expect(howTo['@id']).toBe(`https://formy.test${FORM_ACCESS_CONTROLS_PATH}#howto`)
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

  it('puts its comparisons and limits in tables with captions and header cells', async () => {
    const { html } = await renderPage()
    const tables = markup(html).match(/<table[\s\S]*?<\/table>/g) ?? []

    expect(tables.length).toBe(5)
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

    expect(webPage.dateModified).toBe(FORM_ACCESS_CONTROLS_MODIFIED_AT)
    expect(webPage.datePublished).toBe(FORM_ACCESS_CONTROLS_PUBLISHED_AT)
    expect(webPage.dateModified >= webPage.datePublished).toBe(true)
    expect(webPage.dateModified >= FORM_ACCESS_CONTROLS_VERIFIED_AT).toBe(true)
    expect(webPage.inLanguage).toBe('he-IL')
    expect(webPage.author).toMatchObject({ '@type': 'Person', name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO' })
    expect(webPage.publisher).toEqual({ '@id': 'https://formy.test/#organization' })
    expect(Boolean(webPage.author.url)).toBe(authorLive)
    if (authorLive) expect(webPage.author).toEqual(authorPersonJsonLd(TOMER_GAL, 'https://formy.test', { image: 'avatar' }))
    expect(text(html)).toMatch(new RegExp(`מאת ${TOMER_GAL.name}\\s*,\\s*${TOMER_GAL.role}`))
    expect(text(html)).toContain(contentProvenanceNote({ lastVerified: FORM_ACCESS_CONTROLS_VERIFIED_AT })!.text)
    expect(JSON.stringify(jsonLd)).not.toMatch(/speakable|aggregateRating|"review"/)
  })

  it.each([
    [{}, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('sends the CTA into the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)

    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_form_access_controls' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_form_access_controls_final' } })
  })

  it('links only to pages that exist', async () => {
    const { html } = await renderPage()
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1])
    const resolves = (path: string) => {
      if (['/', '/editorial-policy', '/register', '/login', '/forms/create'].includes(path)) return true
      if (INDEXABLE_STATIC_MARKETING_PATHS.includes(path)) return true
      const integration = path.match(/^\/integrations\/([a-z0-9-]+)$/)
      if (integration) return PUBLISHED_INTEGRATION_SLUGS.includes(integration[1])
      const template = path.match(/^\/templates\/([a-z0-9-]+)$/)
      if (template) return Boolean(read(`client/data/templates/content/${template[1]}.json`))
      const solution = path.match(/^\/solutions\/([a-z0-9-]+)$/)
      if (solution) return SOLUTION_PAGES.some((entry: { slug: string }) => entry.slug === solution[1])
      return false
    }

    expect(internal.length).toBeGreaterThan(15)
    expect(internal.filter((path) => !resolves(path))).toEqual([])
    expect(internal.some((path) => path.includes('ref='))).toBe(false)
    for (const link of RELATED_LINKS) expect(html).toContain(`href="${link.to}"`)
    for (const item of TEMPLATE_ITEMS) expect(html).toContain(`href="/templates/${item.slug}"`)
  })

  it('cites every competitor fact to the competitor\'s own page, with the date it was read', async () => {
    const { html } = await renderPage()
    const hosts: Record<string, string[]> = {
      'Google Forms': ['support.google.com'],
      'Jotform': ['www.jotform.com'],
      'Tally': ['tally.so'],
    }

    expect(COMPARISON_READ_AT).toBe(FORM_ACCESS_CONTROLS_VERIFIED_AT)
    // The other tools' pages were read on 2026-10-16 (H1c decision log, section 4); a later Formy check must not move it.
    expect(COMPARISON_READ_AT).toBe('2026-10-16')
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

describe('form access controls page: real screenshots', () => {
  const shots = Object.entries(SCREENSHOTS) as Array<[string, Record<string, any>]>

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['settings', 'password', 'closed'])
    expect(SCREENSHOTS_CAPTURED_AT >= FORM_ACCESS_CONTROLS_VERIFIED_AT).toBe(true)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/form-access-controls-[a-z-]+-he\.webp$/)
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

  it('shows the demo form\'s own closing message, from the template it was made from', () => {
    const structure = JSON.parse(read(`client/data/templates/content/${DEMO_FORM.template}.json`)).template.structure
    expect(stripTags(structure.closed_text)).toBe(DEMO_FORM.closedMessage)
    expect(SCREENSHOTS.closed.alt).toContain(DEMO_FORM.closedMessage)
  })

  it('renders each one as a sized <picture> with its alt text and caption, the settings tab as the visible hero', async () => {
    const { html, schema } = await renderPage()
    const decoded = decode(markup(html))
    // How wide the page shows each capture: the settings tab across the hero's
    // max-w-2xl, the phone views at most 320 CSS pixels.
    const phoneSizes = '(min-width: 360px) 320px, calc(100vw - 2.5rem)'
    const sizes: Record<string, string> = {
      settings: '(min-width: 720px) 672px, calc(100vw - 2.5rem)',
      password: phoneSizes,
      closed: phoneSizes,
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
    for (const key of ['password', 'closed']) {
      expect(decoded.match(new RegExp(`<img[^>]+src="${SCREENSHOTS[key].jpg}"[^>]*>`))![0], key).toContain('loading="lazy"')
      // The phone views sit with the states they show.
      expect(decoded.indexOf(`src="${SCREENSHOTS[key].jpg}"`), key).toBeGreaterThan(decoded.indexOf('id="states"'))
      expect(decoded.indexOf(`src="${SCREENSHOTS[key].jpg}"`), key).toBeLessThan(decoded.indexOf('id="password"'))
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

describe('form access controls page: registered and linked from the site', () => {
  it('has an HTML sitemap label, an llms.txt line and a keyword-map owner', () => {
    expect(read('client/pages/sitemap.vue')).toContain(`'${FORM_ACCESS_CONTROLS_PATH}':`)
    expect(read('client/public/llms.txt')).toContain(`https://formy.co.il${FORM_ACCESS_CONTROLS_PATH}`)
    const cluster = JSON.parse(read('client/data/seo/keyword-map.json')).clusters.find((entry: { id: string }) => entry.id === 'form-access-controls')
    expect(cluster.primaryTarget).toBe(FORM_ACCESS_CONTROLS_PATH)
    expect(cluster).not.toHaveProperty('status')
    expect(cluster.keywords.every((keyword: { status: string, target: string }) => keyword.status === 'live' && keyword.target === FORM_ACCESS_CONTROLS_PATH)).toBe(true)
  })

  it('is linked in the body of related pages', () => {
    for (const page of ['anti-spam-captcha', 'unlimited-responses', 'prefilled-links']) {
      expect(read(`client/pages/features/${page}.vue`), page).toContain(`to="${FORM_ACCESS_CONTROLS_PATH}"`)
    }
    expect(read('client/pages/features/multi-step-forms.vue')).toContain(`to: '${FORM_ACCESS_CONTROLS_PATH}'`)
    for (const slug of ['event-registration', 'registration-form-builder']) {
      const solution = SOLUTION_PAGES.find((entry: { slug: string }) => entry.slug === slug)
      expect(solution.relatedFeatureLinks.map((link: { to: string }) => link.to), slug).toContain(FORM_ACCESS_CONTROLS_PATH)
    }
  })
})

describe('form access controls page: provenance', () => {
  it('records its capabilities, check date, author and approval with the page\'s own data', () => {
    expect(STATIC_PAGE_PROVENANCE[FORM_ACCESS_CONTROLS_PATH]).toEqual({
      capabilities: [...FORM_ACCESS_CONTROLS_CAPABILITIES],
      lastVerified: FORM_ACCESS_CONTROLS_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
  })
})
