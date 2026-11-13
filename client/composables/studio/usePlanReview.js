import { computed, ref, toValue, watch } from 'vue'
import { blockingAnswers, exceptionsHandledElsewhere, explicitAnswer, isPolicyQuestion, isRenameLike, LEGAL_CONTEXT_POLICIES, reviewsOccurrences, ruleTotals, startBlocker } from '~/lib/studio/plan'
import { count as formatNumberLocal } from '~/lib/studio/format'
import { normalizeItem, runCan } from '~/lib/studio/normalize'
import { readableServerMessage } from '~/lib/server-message'
import { scopeFromRun } from '~/lib/studio/chat'
import { useStudioPendingAsk } from '~/composables/studio/useStudioPendingAsk'

/**
 * A plan, for a person to check before anything changes, as the request's
 * page and the library's dock both review it: rules turned on and off, the
 * legal-name decision, the other questions, a preview on three real
 * documents, and the start, pinned to the plan as saved.
 *
 * Every edit is saved as it is made; the start waits for the last save to
 * land. `actions` are `useStudioRun`'s `{ updatePlan, requestPreview, start,
 * refetch }`.
 */
export function usePlanReview(runSource, actions, { readOnly = () => false, scope = null, replan: replanHere = null, workspaceId = null } = {}) {
  const run = computed(() => toValue(runSource))
  const isReadOnly = () => Boolean(toValue(readOnly))

  const { t, locale } = useI18n()
  const alert = useAlert()
  const { user: userQuery } = useAuth()
  const { data: user } = userQuery()

  const userEmail = computed(() => user.value?.email ?? null)

  function formatCount(value) {
    return formatNumberLocal(value, locale.value)
  }

  // --- Local edits layered over the saved plan ---------------------------------

  const ruleOverrides = ref({})
  const answers = ref({})
  const savingCount = ref(0)
  const savedOnce = ref(false)
  const policySaving = ref(false)
  const edits = ref(0)
  const starting = ref(false)

  const plan = computed(() => {
    const saved = run.value?.plan ?? { summary: '', rules: [], questions: [] }
    return {
      ...saved,
      rules: (saved.rules ?? []).map(rule => ({ ...rule, ...(ruleOverrides.value[rule.id] ?? {}) })),
      questions: saved.questions ?? [],
    }
  })

  const locked = computed(() => starting.value || isReadOnly() || !runCan(run.value, 'edit_plan'))

  // An exception another included rule rewrites is that rule's, not a phrase kept as it is.
  const handledExceptions = computed(() => exceptionsHandledElsewhere(plan.value.rules))

  /**
   * The plan's reach in numbers, first: "3,062 מופעים ב-327 מסמכים · 449
   * לוגואים · 148 טפסים יקבלו שורת וואטסאפ". The prose summary follows it.
   */
  const summaryFacts = computed(() => plan.value.rules
    .filter(rule => rule.enabled)
    .map((rule) => {
      if (rule.type === 'rename_entity' || rule.type === 'replace_text') {
        const { occurrences, documents } = ruleTotals(rule)
        if (!occurrences) return null
        return {
          key: rule.id,
          text: `${t('studio.plan.facts.occurrences', { count: formatCount(occurrences) }, occurrences)} ${t('studio.plan.facts.in_documents', { count: formatCount(documents) }, documents)}`,
        }
      }
      if (rule.type === 'delete_text') {
        const removed = Number(rule.counts?.occurrences ?? rule.documentCount) || 0
        if (!removed) return null
        const key = rule.scope === 'line' ? 'deleted_lines' : 'deleted_spans'
        return { key: rule.id, text: t(`studio.plan.facts.${key}`, { count: formatCount(removed) }, removed) }
      }
      const reach = rule.documentCount
      if (!reach) return null
        const key = {
        replace_logo: 'logos',
        replace_image: 'logos',
        insert_line: 'lines',
        insert_text: 'lines',
        bump_version_label: 'version_dates',
      }[rule.type]
      return key ? { key: rule.id, text: t(`studio.plan.facts.${key}`, { count: formatCount(reach) }, reach) } : null
    })
    .filter(Boolean))

  const enabledCount = computed(() => plan.value.rules.filter(rule => rule.enabled).length)
  const hasRename = computed(() => plan.value.rules.some(rule => rule.enabled && reviewsOccurrences(rule)))

  function markEdited() {
    edits.value++
  }

  /**
   * Every change to the plan is saved through here, decisions on occurrences
   * included: the answer carries the new plan hash the launch button sends
   * back, and the launch button waits while any save is in flight.
   */
  function savePlan(changes) {
    savingCount.value++
    return actions.updatePlan(changes)
      .then((next) => {
        savedOnce.value = true
        markEdited()
        return next
      })
      .finally(() => {
        savingCount.value--
      })
  }

  function patch(changes, revert) {
    return savePlan(changes)
      .catch((cause) => {
        revert?.()
        alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.plan.save_error'))
      })
  }

  function override(ruleId, values) {
    ruleOverrides.value = { ...ruleOverrides.value, [ruleId]: { ...(ruleOverrides.value[ruleId] ?? {}), ...values } }
  }

  function clearOverride(ruleId) {
    const next = { ...ruleOverrides.value }
    delete next[ruleId]
    ruleOverrides.value = next
  }

  function toggleRule(rule, enabled) {
    override(rule.id, { enabled })
    patch({ rules: [{ id: rule.id, enabled }] }, () => clearOverride(rule.id))
      .then(() => clearOverride(rule.id))
  }

  function editRule(rule, field, value) {
    override(rule.id, { [field]: value })
    patch({ rules: [{ id: rule.id, [field]: value }] }, () => clearOverride(rule.id))
      .then(() => clearOverride(rule.id))
  }

  // --- Questions, and the legal-name decision that leads the plan --------------

  const policyQuestion = computed(() => plan.value.questions.find(isPolicyQuestion) ?? null)
  const otherQuestions = computed(() => plan.value.questions.filter(question => question !== policyQuestion.value))
  // The legal decision is the Hebrew name's: an Arabic row (R4) has its own wording and no legal question
  const renameRules = computed(() => plan.value.rules.filter(rule => isRenameLike(rule) && rule.language !== 'ar'))

  /**
   * With no legal question asked (the workspace's default), legal texts are
   * renamed like any other: one quiet line says so, under the first rename
   * that includes them. Nothing to decide, nothing that waits.
   */
  const legalIncludedRuleId = computed(() => {
    if (policyQuestion.value) return null
    return renameRules.value.find(rule => rule.enabled && rule.legalContexts === 'replace')?.id ?? null
  })

  const policyOptions = computed(() => LEGAL_CONTEXT_POLICIES.map(value => ({ value, label: t(`studio.plan.legal.${value}`) })))

  // The decision card exists only while the plan asks the question (the workspace turned it on).
  const policy = computed(() => {
    const question = policyQuestion.value
    if (!question) return null
    const options = question.options.length ? question.options : policyOptions.value
    // Nothing is chosen for the person: the run waits for their own answer.
    const value = explicitAnswer(question, answers.value)
    return {
      text: question.text,
      options,
      value,
      defaultValue: question.default,
      explicit: value !== null,
    }
  })

  const legalSummary = computed(() => {
    const value = policy.value?.value
    if (!value) return null
    return policy.value.options.find(option => option.value === value)?.label ?? null
  })

  function setPolicy(value) {
    const question = policyQuestion.value
    const previous = question ? answers.value[question.id] : undefined
    if (question) answers.value = { ...answers.value, [question.id]: value }
    renameRules.value.forEach(rule => override(rule.id, { legalContexts: value, legal_contexts: value }))

    const changes = { rules: renameRules.value.map(rule => ({ id: rule.id, legal_contexts: value })) }
    if (question) changes.answers = { [question.id]: value }

    policySaving.value = true
    patch(changes, () => {
      if (question) {
        const next = { ...answers.value }
        if (previous === undefined) delete next[question.id]
        else next[question.id] = previous
        answers.value = next
      }
    }).finally(() => {
      policySaving.value = false
      renameRules.value.forEach(rule => clearOverride(rule.id))
    })
  }

  function answerQuestion(question, value) {
    const previous = answers.value[question.id]
    answers.value = { ...answers.value, [question.id]: value }
    patch({ answers: { [question.id]: value } }, () => {
      const next = { ...answers.value }
      if (previous === undefined) delete next[question.id]
      else next[question.id] = previous
      answers.value = next
    })
  }

  // --- Preview ---------------------------------------------------------------

  const previewItems = ref((run.value?.preview?.items ?? []).filter(Boolean))
  const previewRunning = ref(run.value?.preview?.status === 'running')
  const previewError = ref(null)
  const editsAtPreview = ref(previewItems.value.length ? 0 : null)

  const previewStale = computed(() => run.value?.preview?.status === 'stale'
    || (editsAtPreview.value !== null && edits.value > editsAtPreview.value))

  watch(() => run.value?.preview, (preview) => {
    if (!preview) return
    if (['ready', 'stale'].includes(preview.status) && preview.items?.length) {
      previewItems.value = preview.items
      previewRunning.value = false
    } else if (preview.status === 'running') {
      previewRunning.value = true
    } else if (preview.status === 'failed') {
      previewRunning.value = false
      previewError.value = t('studio.plan.preview.error')
    }
  }, { immediate: true })

  function runPreview() {
    if (previewRunning.value) return
    previewRunning.value = true
    previewError.value = null
    const startedAt = edits.value

    actions.requestPreview()
      .then((items) => {
        editsAtPreview.value = startedAt
        if (Array.isArray(items) && items.length) {
          previewItems.value = items.map(item => normalizeItem(item) ?? item)
          previewRunning.value = false
        }
        // Otherwise the preview is being built in the background and arrives
        // through the run record, which polls while it is running.
      })
      .catch((cause) => {
        previewRunning.value = false
        previewError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.plan.preview.error')
      })
  }

  // --- Launch ------------------------------------------------------------------

  /**
   * The forms a fresh מתווה is asked about: the request's own (`scope`, the
   * dock's turn), else the forms the run says it was asked about. With neither,
   * it covers the whole library, and the panel says so before the click.
   */
  const replanScope = computed(() => toValue(scope) ?? scopeFromRun(run.value))
  const replanNote = computed(() => (replanScope.value ? '' : t('studio.plan.stale.replan_library')))
  const pendingAsk = useStudioPendingAsk()

  /**
   * The same request again, about the same forms: a fresh מתווה over today's
   * versions. Beside the map the page asks it (`replan`); elsewhere the
   * library's request bar does, handed the request in memory.
   */
  function replan() {
    const instruction = (run.value?.instruction ?? '').trim()
    if (!instruction) return
    const request = { instruction, scope: replanScope.value }
    if (replanHere) {
      replanHere(request)
      return
    }
    pendingAsk.value = { text: instruction, scope: request.scope, workspaceId: toValue(workspaceId) ?? null }
    navigateTo({ name: 'studio' })
  }

  // The person's choice for this run; taken from the run once it has loaded.
  const notifyEmail = ref(run.value?.notifyEmail ?? false)
  watch(() => run.value?.id, (id, previous) => {
    if (id && !previous) notifyEmail.value = run.value?.notifyEmail ?? false
  })
  const startError = ref(null)
  const stale = ref(false)

  const blocker = computed(() => (isReadOnly() ? 'read_only' : startBlocker({
    plan: plan.value,
    answers: answers.value,
    documentCount: run.value?.documentCount ?? 0,
    busy: savingCount.value > 0,
    needsChoice: Boolean(policyQuestion.value) && explicitAnswer(policyQuestion.value, answers.value) === null,
  })))

  function start() {
    if (blocker.value || starting.value) return Promise.resolve(null)
    starting.value = true
    startError.value = null
    stale.value = false

    return actions.start({
      notifyEmail: notifyEmail.value,
      answers: blockingAnswers(plan.value.questions, answers.value),
      planHash: run.value?.planHash,
    })
      .catch((cause) => {
        // The library changed after the approval: this plan will not run again.
        if ((cause?.data?.code ?? cause?.response?._data?.code) === 'plan_stale') {
          stale.value = true
          return null
        }
        startError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.plan.launch.error')
        // A conflict means the plan moved under the page (a late classification,
        // another tab): read it again so the next press starts the plan on screen.
        if (Number(cause?.status ?? cause?.statusCode) === 409) actions.refetch?.()
        return null
      })
      .finally(() => {
        starting.value = false
      })
  }

  return {
    userEmail,
    plan,
    locked,
    handledExceptions,
    summaryFacts,
    enabledCount,
    hasRename,
    savingCount,
    savedOnce,
    policySaving,
    savePlan,
    toggleRule,
    editRule,
    otherQuestions,
    policy,
    legalSummary,
    legalIncludedRuleId,
    setPolicy,
    answers,
    answerQuestion,
    previewItems,
    previewRunning,
    previewError,
    previewStale,
    runPreview,
    notifyEmail,
    starting,
    startError,
    stale,
    blocker,
    start,
    replan,
    replanScope,
    replanNote,
    isRenameLike,
  }
}
