import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const editPageSource = readFileSync(
  resolve(__dirname, '../../pages/forms/[slug]/edit.vue'),
  'utf8',
)
const createPageSource = readFileSync(
  resolve(__dirname, '../../pages/forms/create/index.vue'),
  'utf8',
)
const guestCreatePageSource = readFileSync(
  resolve(__dirname, '../../pages/forms/create/guest.vue'),
  'utf8',
)
const nuxtConfigSource = readFileSync(
  resolve(__dirname, '../../nuxt.config.ts'),
  'utf8',
)
const formsQuerySource = readFileSync(
  resolve(__dirname, '../../composables/query/forms/useForms.js'),
  'utf8',
)
const formDetailQuerySource = readFileSync(
  resolve(__dirname, '../../composables/query/forms/useFormDetail.js'),
  'utf8',
)
const templatesQuerySource = readFileSync(
  resolve(__dirname, '../../composables/query/useTemplates.js'),
  'utf8',
)
const formEditorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8',
)
const definitionRevisionSource = readFileSync(
  resolve(__dirname, '../../lib/forms/definition-revision.js'),
  'utf8',
)
const publicFormSource = readFileSync(
  resolve(__dirname, '../../pages/forms/[slug]/index.vue'),
  'utf8',
)
const formShowSource = readFileSync(
  resolve(__dirname, '../../pages/forms/[slug]/show.vue'),
  'utf8',
)
const sentryClientSource = readFileSync(
  resolve(__dirname, '../../sentry.client.config.ts'),
  'utf8',
)

describe('create to edit handoff', () => {
  it('uses one page component and Nuxt key for both route records', () => {
    expect(editPageSource).toContain("export { default } from '../create/index.vue'")
    expect(nuxtConfigSource).toContain("page.name === 'forms-create' || page.name === 'forms-slug-edit'")
    expect(nuxtConfigSource).toContain("key: 'form-editor-session'")
    expect(nuxtConfigSource).toMatch(
      /page\.name === 'forms-slug-edit'[\s\S]*?\['auth', 'readonly-block'\][\s\S]*?: \['auth'\]/,
    )
  })

  it('keeps the editor workspace within the dynamic viewport', () => {
    expect(createPageSource).toContain("'h-[100dvh] overflow-hidden'")
    expect(createPageSource).toContain('class="min-h-0 w-full flex-1"')
  })

  it('promotes a matching create session without replacing the editor instance', () => {
    const promotionIndex = createPageSource.indexOf('const promotedCreateSession')
    const changedFormIndex = createPageSource.indexOf('const changedSavedForm', promotionIndex)

    expect(createPageSource).toContain(':key="editorInstanceKey"')
    expect(createPageSource).toContain(':is-edit="isEditRoute"')
    expect(promotionIndex).toBeGreaterThan(-1)
    expect(changedFormIndex).toBeGreaterThan(promotionIndex)
    expect(createPageSource.slice(promotionIndex, changedFormIndex)).toMatch(/hasResolvedInitialState\.value = true[\s\S]*?return/)
    expect(createPageSource.slice(promotionIndex, changedFormIndex)).not.toContain('editorInstanceKey.value += 1')
  })

  it('keeps a persisted baseline after promotion so later edits remain protected', () => {
    const navigationGuard = createPageSource.slice(
      createPageSource.indexOf('function guardUnsavedNavigation'),
      createPageSource.indexOf('onBeforeRouteLeave'),
    )

    expect(createPageSource).toContain('@on-save="setSavedFormBaseline"')
    expect(createPageSource).not.toContain('@on-save="formInitialHash = null"')
    expect(createPageSource).toContain('if (!formInitialHash.value) setSavedFormBaseline()')
    expect(formEditorSource).toContain('savedFormData = clonedeep(currentData)')
    expect(formEditorSource).toContain('emit("on-save", savedFormData)')
    expect(formEditorSource).toContain("emit('on-save', persistedFormData)")
    expect(createPageSource).toContain("to.name === 'forms-slug-edit'")
    expect(createPageSource).toContain('onBeforeRouteUpdate((to, from, next) => guardUnsavedNavigation(to, next))')
    expect(navigationGuard).not.toContain('window.onbeforeunload = null')
  })

  it('registers normalized defaults in the live form before creating its save snapshot', () => {
    const start = formEditorSource.indexOf('const defaultedData = setFormDefaults(requestForm.data())')
    const preparation = formEditorSource.slice(start, formEditorSource.indexOf('const aiCompletionIds', start))
    expect(preparation).toMatch(
      /requestForm\.update\(defaultedData\)[\s\S]*?const createPayload = clonedeep\(defaultedData\)/,
    )
    expect(formEditorSource).toContain('form.value.update(defaultedData)')
  })

  it('keeps the edit detail query reactive to the promoted slug', () => {
    expect(formsQuerySource).toContain('const detail = (slug, options = {}) => useFormDetail(slug, options)')
    expect(formDetailQuerySource).toContain('const resolvedSlug = computed(() => toValue(slug))')
    expect(formDetailQuerySource).toContain('queryKey: computed(() => formDetailKey(scope, resolvedSlug.value))')
    expect(formDetailQuerySource).toContain('formsApi.get(resolvedSlug.value, requestOptions)')
    expect(createPageSource).toContain('editForm.value.slug !== editSlug.value')
  })

  it('registers creation defaults in the live form before snapshotting the payload', () => {
    expect(formEditorSource).toMatch(
      /requestForm\.update\(defaultedData\)\s+const createPayload = clonedeep\(defaultedData\)/,
    )
    expect(formEditorSource).toContain('form.value.update(defaultedData)')
    expect(formEditorSource).not.toMatch(/(?:requestForm|form\.value)\.fill\(defaultedData\)/)
  })

  it('rehydrates share-page forms before reusing them in the editor', () => {
    expect(formShowSource).toContain('workingFormStore.set(useForm(newForm))')
    expect(createPageSource).toContain("typeof form.value?.data === 'function'")
  })

  it('ignores stale save completions from replaced editor sessions', () => {
    expect(formEditorSource).toContain('const requestSessionId = currentEditorSessionId()')
    expect(formEditorSource).toContain('if (!isCurrentEditorSession(requestSessionId)) return null')
    expect(formEditorSource).toContain('if (!isCurrentEditorSession(requestSessionId)) return')
    expect(formEditorSource).toContain('editorSessionActive = false')
    expect(formEditorSource).toContain('if (!editorSessionActive) return')
    expect(formEditorSource).toContain('{ preserveHistory: true }')
  })

  it('reconciles canonical update responses before acknowledging persistence', () => {
    const updateSave = formEditorSource.slice(
      formEditorSource.indexOf('const runSilentSave ='),
      formEditorSource.indexOf('const runSilentSaveOrCreate ='),
    )
    // The rejection moved into `lib/forms/definition-revision.js`, which the
    // editor calls before reconciling. It still refuses a response whose form
    // is missing, mismatched, or behind the revision this save was built on.
    expect(updateSave).toContain('savedFormFromResponse(response, requestForm.id, savedFormData.definition_revision)')
    expect(definitionRevisionSource).toContain("throw new Error('invalid_save_response')")
    expect(updateSave).toMatch(
      /isCurrentEditorSession\(requestSessionId\)[\s\S]*?reconcileSavedFormData\([\s\S]*?requestForm\.update\(reconciled\.updates\)[\s\S]*?savedFormData = reconciled\.persistedFormData[\s\S]*?markSaveSucceeded\(\)[\s\S]*?emit\("on-save", savedFormData\)/,
    )
    expect(updateSave).toMatch(
      /flushHistory\?\.\(\)[\s\S]*?requestForm\.update\(reconciled\.updates\)[\s\S]*?syncHistory\?\.\(\)/,
    )
    expect(updateSave).toMatch(
      /if \(reconciled\.hasConcurrentEdits\) \{\s+scheduleAutosave\(\)[\s\S]*?else \{[\s\S]*?satisfyPendingAutosave\(\)/,
    )
  })

  it('keeps delayed workspace hydration bound to its originating editor session', () => {
    const hydrationBranch = formEditorSource.slice(
      formEditorSource.indexOf('const hydrationForm = form.value'),
      formEditorSource.indexOf('form.value.workspace_id = resolvedWorkspaceId'),
    )

    expect(hydrationBranch).toContain('const hydrationSessionId = currentEditorSessionId()')
    expect(hydrationBranch).toContain('!isCurrentEditorSession(hydrationSessionId)')
    expect(hydrationBranch).toContain('form.value !== hydrationForm')
    expect(hydrationBranch).not.toMatch(/onTimeout:[\s\S]*?pendingCreateHydrationCleanup = null/)
  })

  it('does not erase a fast first edit with delayed history resets', () => {
    expect(createPageSource).not.toContain('resetCreateHistoryBaseline')
    expect(createPageSource).not.toContain('createHistoryResetTimer')
    expect(guestCreatePageSource).not.toContain('resetCreateHistoryBaseline')
    expect(guestCreatePageSource).not.toContain('createHistoryResetTimer')
  })

  it('recovers edit queries and template starts across preserved route changes', () => {
    const errorBranch = createPageSource.slice(
      createPageSource.indexOf('if (editFormError.value)'),
      createPageSource.indexOf('if (hasMatchingEditForm.value)'),
    )
    expect(errorBranch).not.toContain('hasResolvedInitialState.value = true')
    expect(createPageSource).toContain('useTemplates().detail(templateSlug')

    // A template that will not load is a property of one row of the method
    // screen, not a verdict on the page, so it is a reactive state rather than
    // a branch that halts resolution. That is also what makes a transient
    // failure self-heal: when the query succeeds the row fills itself in,
    // without needing a route change to re-run resolution.
    const templateOffer = createPageSource.slice(
      createPageSource.indexOf('const templateOffer = computed('),
      createPageSource.indexOf('const offeredTemplate = computed('),
    )
    expect(templateOffer).toContain("if (templateError.value) return 'unavailable'")
    expect(templateOffer).toContain('templateData.value?.slug === templateSlug.value')
    expect(templateOffer).not.toContain('hasResolvedInitialState')
    expect(templateOffer).not.toContain('showError')
    expect(templatesQuerySource).toContain('const resolvedSlug = computed(() => toValue(slug))')
    expect(templatesQuerySource).toContain("queryKey: computed(() => ['templates', 'slug', resolvedSlug.value])")
    expect(createPageSource).toContain('const changedCreateIntent')
  })

  it('loads only the chosen template\'s localized content on the shared edit route', () => {
    // Each template's content is its own file, which useTemplates().detail
    // imports lazily for the template being opened; neither create route may
    // import the content, its registry or the card index itself.
    for (const source of [createPageSource, guestCreatePageSource]) {
      expect(source).not.toMatch(/data\/templates\/content|template-content-registry|template-card-index/)
      expect(source).toContain('transform: (template, { localize }) => localize(template)')
    }
    expect(templatesQuerySource).toContain("import('~/lib/templates/template-content-registry.js')")
    expect(templatesQuerySource).not.toMatch(/^import .*template-content-registry/m)
  })

  it('filters only the injected in-app browser native bridge failures', () => {
    // The detection itself lives in a testable module; behaviour is pinned by
    // test/unit/sentry-injected-browser-bridge.test.ts against the real Sentry
    // payloads. Here we only assert the config actually calls it.
    expect(sentryClientSource).toContain('from "./lib/sentry/injectedBrowserBridge"')
    expect(sentryClientSource).toContain('if (isInjectedInAppBrowserEvent(event)) {')
  })

  it('mounts configured analytics and tracks successful public submissions', () => {
    expect(publicFormSource).toContain('<FormAnalyticsScript')
    expect(publicFormSource).toContain('form.analytics?.provider && form.analytics?.tracking_id')
    expect(publicFormSource).toContain('@submitted="trackFormSubmit"')
    expect(publicFormSource).toContain('analyticsScriptRef.value?.trackFormSubmit()')
  })
})