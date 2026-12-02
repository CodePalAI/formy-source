<template>
  <aside ref="root" class="plan-dock" :aria-labelledby="sheet ? undefined : titleId" data-testid="studio-plan-dock">
    <!-- In a phone's sheet, the sheet carries the name and the way out. -->
    <div v-if="!sheet" class="dock-head">
      <h2 :id="titleId" ref="title" class="dock-title" tabindex="-1">
        <UIcon :name="staged ? 'i-heroicons-arrows-right-left' : 'i-heroicons-sparkles'" class="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
        <span class="dock-title-text" dir="auto" :title="staged ? requestText(run?.instruction ?? '') : undefined">{{ staged ? requestText(run?.instruction ?? '') : t('studio.dock.title') }}</span>
      </h2>
      <!-- The full review on the request's page, from the panel's head rather than a row of its own -->
      <NuxtLink
        v-if="inline && run && !staged"
        :to="{ name: 'studio-runs-id', params: { id: run.id } }"
        class="dock-link shrink-0"
        data-testid="studio-dock-full-review"
      >
        {{ t('studio.dock.full_review_short') }}
      </NuxtLink>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-heroicons-x-mark"
        :aria-label="!staged ? t('studio.dock.close') : (phase === 'running' ? t('studio.dock.close_running') : t('studio.dock.close_done'))"
        data-testid="studio-plan-dock-close"
        @click="close"
      />
    </div>

    <PlanCompiling v-if="compiling" compact />

    <p v-else-if="failed" class="flex items-start gap-2 text-sm text-red-800" role="alert">
      <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span dir="auto">{{ run?.planError || t('studio.answer.plan_failed') }}</span>
    </p>

    <!-- Once it runs, the same panel follows it: progress while the forms turn on the map, then the results -->
    <RunProgress
      v-else-if="staged && phase === 'running'"
      docked
      :counts="liveCounts ?? counts ?? run.counts ?? {}"
      :recent="progress?.recent ?? []"
      :started-at="progress?.startedAt ?? run.started_at ?? null"
      :eta-seconds="progress?.etaSeconds ?? run.etaSeconds"
      :notify-email="run.notifyEmail"
      :can-cancel="canWrite && runCan(run, 'cancel')"
      :on-cancel="cancel"
      @focus-grade="grade => emit('grade-focus', grade)"
    />
    <RunResults
      v-else-if="staged && phase === 'finished'"
      docked
      :run="run"
      :counts="counts ?? run.counts ?? {}"
      :workspace-id="workspaceId"
      :busy="pending"
      :read-only="!canWrite"
      :actions="{ decideItem, approveGreen, rollback, retryFailed, refetch }"
      @focus-grade="grade => emit('grade-focus', grade)"
    />

    <template v-else-if="run">
      <!-- What will change, of what is looked at: the forms the changes name,
           when every one names them, else only the forms looked at. -->
      <p v-if="!inline" class="dock-facts" data-testid="studio-plan-dock-facts">
        <span class="tabular-nums">{{ enabledCount ? t('studio.answer.plan_changes', { count: formatCount(enabledCount) }, enabledCount) : t('studio.answer.plan_changes_none') }}</span>
        <!-- A phone's sheet gives the reach its own line, so no dot is left hanging -->
        <span aria-hidden="true" class="text-ink-300" :class="{ hidden: sheet }">·</span>
        <span v-if="reach !== null && reach === run.documentCount" class="tabular-nums" :class="{ 'basis-full': sheet }">{{ t('studio.dock.reach_all', { count: formatCount(reach) }, reach) }}</span>
        <span v-else-if="reach !== null" class="tabular-nums" :class="{ 'basis-full': sheet }">{{ reach === 0 ? t('studio.dock.reach_none') : t('studio.dock.reach', { count: formatCount(reach), total: formatCount(run.documentCount) }, reach) }}</span>
        <span v-else class="tabular-nums" :class="{ 'basis-full': sheet }">{{ t('studio.answer.plan_documents', { count: formatCount(run.documentCount) }, run.documentCount) }}</span>
      </p>

      <!-- The way on, under the numbers: in view however many changes follow.
           A phone only looks, so its sheet says where the way on is. -->
      <p v-if="sheet" class="text-sm text-ink-600" data-testid="studio-plan-dock-sheet-desktop">{{ t('studio.dock.sheet_desktop') }}</p>
      <UButton
        v-if="!sheet && !inline"
        :to="{ name: 'studio-runs-id', params: { id: run.id } }"
        color="primary"
        block
        class="text-white"
        trailing-icon="i-heroicons-arrow-left"
        :ui="{ trailingIcon: 'ltr:-scale-x-100' }"
        :label="t('studio.dock.open')"
        data-testid="studio-plan-dock-open"
      />

      <!-- The one decision the plan cannot take leads it, as on the request's page;
           on a phone's sheet too, so the sheet opens tall enough to show its options -->
      <template v-if="inline || sheet">
        <PlanPolicyCard
          v-if="policy"
          ref="policyCard"
          compact
          :text="policy.text"
          :options="policy.options"
          :value="policy.value"
          :default-value="policy.defaultValue"
          :explicit="policy.explicit"
          :saving="policySaving"
          :disabled="locked"
          @change="setPolicy"
        />
        <PlanQuestions
          v-if="inline && otherQuestions.length"
          :questions="otherQuestions"
          :answers="answers"
          :disabled="locked"
          @answer="answerQuestion"
        />
      </template>

      <ul class="dock-rules">
        <li v-for="rule in rules" :key="rule.id" class="dock-rule-row" data-dock-part="change">
          <button
            type="button"
            class="dock-rule"
            :class="{ 'is-lit': litRule === rule.id, 'is-off': !rule.enabled, 'is-compact': inline }"
            :aria-pressed="pinned === rule.id"
            :disabled="!lightable(rule)"
            :data-testid="`studio-plan-dock-rule-${rule.id}`"
            @pointerenter="light(rule)"
            @pointerleave="unlight(rule)"
            @focus="light(rule)"
            @blur="unlight(rule)"
            @click="pin(rule)"
          >
            <UIcon v-if="!inline" :name="RULE_ICONS[ruleType(rule)]" class="dock-rule-icon" aria-hidden="true" />
            <span class="dock-rule-text">
              <span class="dock-rule-headline" dir="auto">{{ headline(rule) }}</span>
              <!-- Its Arabic name read off the forms by the lookup: a quiet mark; the note says what to check -->
              <span v-if="rule.lookedUp" class="dock-rule-mark" data-testid="studio-plan-dock-looked-up">{{ t('studio.plan.arabic.looked_up_mark') }}</span>
              <span v-if="totalsLine(rule) && !arabicLocked(rule) && !rule.locked" class="dock-rule-totals">{{ totalsLine(rule) }}</span>
              <!-- An Arabic row the engine cannot write yet says why, in its own words (its counts included) -->
              <span v-if="arabicLocked(rule) && rule.note" :id="`${titleId}-note-${rule.id}`" class="dock-rule-note" data-testid="studio-plan-dock-arabic-note">{{ rule.note }}</span>
              <!-- On a phone's sheet (no field to edit it in), the proposed wording's note still asks to check it -->
              <span v-else-if="!inline && rule.language === 'ar' && !rule.locked && rule.note" class="dock-rule-note" dir="auto" data-testid="studio-plan-dock-arabic-proposed-note">{{ rule.note }}</span>
              <!-- Beside the map a locked row's switch and note say it; a phone's sheet has neither, so it says «לא ייכלל» -->
              <span v-else-if="!rule.enabled && (!rule.locked || !inline)" class="dock-rule-off">{{ t('studio.dock.off') }}</span>
            </span>
          </button>
          <!-- Beside the map a change is turned on and off here, saved at once -->
          <USwitch
            v-if="inline"
            size="sm"
            class="dock-rule-switch"
            :model-value="rule.enabled"
            :disabled="locked || arabicLocked(rule) || rule.locked"
            :aria-label="t('studio.dock.toggle', { change: headline(rule) })"
            :aria-describedby="arabicLocked(rule) && rule.note ? `${titleId}-note-${rule.id}` : undefined"
            :data-testid="`studio-plan-dock-toggle-${rule.id}`"
            @update:model-value="value => toggleRule(rule, value)"
          />
          <!-- The Arabic replacement, the model's proposal, changed here before the run -->
          <div v-if="inline && rule.language === 'ar' && !arabicLocked(rule)" class="dock-arabic-edit">
            <!-- Its note, in its own words: to write the new wording here while it has none, or to check the one proposed -->
            <p v-if="rule.note" class="dock-rule-note w-full" dir="auto" :data-testid="rule.locked ? 'studio-plan-dock-arabic-write-note' : 'studio-plan-dock-arabic-proposed-note'">{{ rule.note }}</p>
            <form v-if="arabicEditing === rule.id" class="flex w-full flex-wrap items-center gap-1.5" @submit.prevent="commitArabic(rule)">
              <UInput
                v-model="arabicDraft"
                size="sm"
                dir="rtl"
                lang="ar"
                class="min-w-0 flex-1"
                :maxlength="fieldMaxLength('replace')"
                :aria-label="t('studio.plan.arabic.edit')"
                autofocus
                data-testid="studio-plan-dock-arabic-input"
                @keydown.esc.prevent.stop="closeArabic(rule)"
              />
              <UButton type="submit" color="primary" size="xs" :label="t('studio.plan.arabic.save')" :disabled="!arabicDraft.trim()" />
              <UButton color="neutral" variant="ghost" size="xs" :label="t('studio.plan.arabic.cancel')" @click="closeArabic(rule)" />
            </form>
            <UButton
              v-else
              color="neutral"
              variant="link"
              size="xs"
              class="px-0"
              icon="i-heroicons-pencil-square"
              :label="t('studio.plan.arabic.edit')"
              :disabled="locked"
              data-testid="studio-plan-dock-arabic-edit"
              :data-rule-id="rule.id"
              @click="startArabic(rule)"
            />
          </div>
        </li>
      </ul>

      <!-- No legal question asked: legal texts are renamed too, said once and quietly -->
      <p v-if="legalIncludedRuleId" class="dock-legal-included" data-testid="studio-plan-dock-legal-included">{{ t('studio.plan.legal.included') }}</p>

      <!-- What the change leaves as it was, said plainly; where the API names
           the forms, they light up like a change's (the request's honesty). -->
      <section v-if="notes.length" class="dock-notes" :aria-labelledby="`${titleId}-notes`" data-testid="studio-plan-dock-notes">
        <h3 :id="`${titleId}-notes`" class="dock-notes-title">{{ t('studio.dock.unchanged_title') }}</h3>
        <ul class="dock-rules">
          <li v-for="note in notes" :key="note.id" data-dock-part="note">
            <button
              v-if="lightable(note)"
              type="button"
              class="dock-rule is-note"
              :class="{ 'is-lit': litRule === note.id }"
              :aria-pressed="pinned === note.id"
              :data-testid="`studio-plan-dock-note-${note.index}`"
              @pointerenter="light(note)"
              @pointerleave="unlight(note)"
              @focus="light(note)"
              @blur="unlight(note)"
              @click="pin(note)"
            >
              <UIcon name="i-heroicons-information-circle" class="dock-rule-icon" aria-hidden="true" />
              <span class="dock-rule-text">
                <span class="dock-rule-headline" dir="auto">{{ isolateNumbers(note.text) }}</span>
                <span v-if="noteTotalsLine(note)" class="dock-rule-totals">{{ noteTotalsLine(note) }}</span>
              </span>
            </button>
            <p v-else class="dock-note-text" dir="auto">
              <UIcon name="i-heroicons-information-circle" class="dock-rule-icon" aria-hidden="true" />
              <span>{{ isolateNumbers(note.text) }}</span>
            </p>
          </li>
        </ul>
      </section>

      <!-- Beside the map, the whole way to running it: a preview on three forms, then the start -->
      <template v-if="inline">

        <!-- The way on stays in view at the dock's foot: one action and one line,
             and, when the plan runs past it, what is still below -->
        <div ref="foot" class="dock-launch">
          <button
            v-if="hiddenLabel"
            type="button"
            class="dock-more"
            data-testid="studio-dock-more"
            @click="revealHidden"
          >
            <span>{{ hiddenLabel }}</span>
            <UIcon name="i-heroicons-arrow-down" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>
          <section v-if="previewItems.length || previewError" class="dock-preview" :aria-label="t('studio.plan.preview.title', { count: Math.min(3, run.documentCount || 3) }, Math.min(3, run.documentCount || 3))" data-testid="studio-dock-preview">
            <div v-if="previewItems.length" class="dock-preview-row" :class="{ 'is-stale': previewStale }">
              <span class="dock-preview-label">{{ previewStale ? t('studio.dock.preview_stale_short') : t('studio.dock.preview_done', { count: formatCount(previewItems.length) }, previewItems.length) }}</span>
              <ul class="dock-preview-list">
                <li v-for="(item, index) in previewItems" :key="item.id ?? index">
                  <button
                    type="button"
                    class="dock-preview-item"
                    :aria-label="item.grade ? t('studio.dock.preview_open', { title: item.document?.title || t('studio.map.untitled'), grade: t(`studio.grades.${item.grade}.label`) }) : t('studio.plan.preview.open', { title: item.document?.title || t('studio.map.untitled') })"
                    :title="item.document?.title || t('studio.map.untitled')"
                    :data-testid="`studio-dock-preview-${index}`"
                    @click="openViewer(index)"
                  >
                    <UIcon :name="GRADE_META[item.grade]?.icon ?? 'i-heroicons-document'" class="h-5 w-5" :class="previewTone[item.grade] ?? 'text-ink-500'" aria-hidden="true" />
                  </button>
                </li>
              </ul>
              <button
                v-if="!previewStale"
                type="button"
                class="dock-link"
                :disabled="previewRunning || locked || !runCan(run, 'preview')"
                data-testid="studio-dock-preview-run"
                @click="runPreview"
              >
                {{ previewRunning ? t('studio.dock.preview_running') : t('studio.dock.preview_again') }}
              </button>
            </div>
            <p v-if="previewError" class="text-xs leading-5 text-red-700" role="alert">{{ previewError }}</p>
          </section>
          <PlanLaunchPanel
            v-model:notify-email="notifyEmail"
            docked
            :document-count="run.documentCount"
            :enabled-rules="enabledCount"
            :rules="rules"
            :blocker="blocker"
            :email="userEmail"
            :starting="starting"
            :preview-done="previewItems.length > 0 && !previewStale"
            :preview-running="previewRunning"
            :preview-count="Math.min(3, run.documentCount || 3)"
            :error="startError"
            :stale="stale"
            :replan-note="replanNote"
            :preview-disabled="locked || !enabledCount || !runCan(run, 'preview')"
            @start="startRun"
            @replan="replan"
            @preview="runPreview"
            @focus-blocker="focusLegal"
          >
            <!-- Below 1280 the dock sits above the map: under the run button, where its forms are lit -->
            <template v-if="mapCue" #run-note>
              <p class="text-center text-xs leading-5 text-ink-600 xl:hidden" data-testid="studio-dock-map-below">{{ t('studio.dock.map_below') }}</p>
            </template>
          </PlanLaunchPanel>
        </div>
      </template>

    </template>

    <BeforeAfterViewer v-if="inline" v-model:open="viewerOpen" v-model:index="viewerIndex" :items="previewItems" />
  </aside>
</template>

<script setup>
/**
 * A change's מתווה, docked beside the library map in the checks column's
 * place: what it will do, change by change, and which forms each change
 * reaches, lit on the map on hover, on focus, or pinned with a click (for a
 * touch screen). The full review and the run itself stay on the request's
 * page; nothing changes from here.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import BeforeAfterViewer from '~/components/studio/BeforeAfterViewer.vue'
import PlanCompiling from '~/components/studio/plan/PlanCompiling.vue'
import PlanLaunchPanel from '~/components/studio/plan/PlanLaunchPanel.vue'
import PlanPolicyCard from '~/components/studio/plan/PlanPolicyCard.vue'
import PlanQuestions from '~/components/studio/plan/PlanQuestions.vue'
import RunProgress from '~/components/studio/run/RunProgress.vue'
import RunResults from '~/components/studio/run/RunResults.vue'
import { studioApi } from '~/api/studio'
import { usePlanReview } from '~/composables/studio/usePlanReview'
import { useStudioRun } from '~/composables/studio/useStudioRun'
import { useStudioInlineRun } from '~/composables/studio/useStudioInlineRun'
import { runCan } from '~/lib/studio/normalize'
import { GRADE_META } from '~/lib/studio/run'
import { scopeBody } from '~/lib/studio/chat'
import { fieldMaxLength, planReach, RULE_ICONS, ruleHeadline, ruleLightSource, ruleTotals, ruleType } from '~/lib/studio/plan'
import { count as formatNumberLocal, isolate, keepTogether, isolateNumbers, requestText } from '~/lib/studio/format'

const props = defineProps({
  workspaceId: { type: [String, Number], default: null },
  runId: { type: String, required: true },
  /** The request's scope (`{ documentIds }`, `{ filter }`), or null for the whole library. */
  scope: { type: Object, default: null },
  /** The library index, to light changes a check already marks. */
  rows: { type: Array, default: () => [] },
  /** In a phone's sheet over the map: choosing a change closes it, its forms lit. */
  sheet: { type: Boolean, default: false },
  /** A read-only member sees the plan and the run, and changes nothing. */
  canWrite: { type: Boolean, default: true },
  /**
   * The run's counts from the same poll that turns its forms on the map, so
   * the panel and the map never disagree; null when the map shows another run.
   */
  liveCounts: { type: Object, default: null },
})

const emit = defineEmits(['preview', 'close', 'grade-focus', 'replan'])

const { t, locale } = useI18n()
const titleId = `studio-plan-dock-${useId()}`
const {
  run, phase, progress, counts, pending, refetch,
  updatePlan, requestPreview, start, cancel, retryFailed, approveGreen, rollback, decideItem,
} = useStudioRun(() => props.workspaceId, () => props.runId)

/**
 * Beside the map the change goes all the way here (`useStudioInlineRun`): its
 * plan, a preview, the run and its results. Off, or on a phone, the dock is
 * the plan alone and its button opens the request's page.
 */
const inlineRun = useStudioInlineRun()
const inline = computed(() => inlineRun && !props.sheet)
const staged = computed(() => inline.value && Boolean(run.value) && ['running', 'finished'].includes(phase.value))

const compiling = computed(() => !run.value || phase.value === 'planning')
const failed = computed(() => phase.value === 'plan_failed')

// The review the request's page does, shared: edits saved as made, the legal
// decision, the preview, and the start pinned to the plan as saved.
const {
  plan: reviewPlan, locked, toggleRule, editRule, policy, policySaving, setPolicy, legalIncludedRuleId, otherQuestions, answers, answerQuestion,
  previewItems, previewRunning, previewError, previewStale, runPreview, notifyEmail, starting, startError, stale,
  blocker, start: startReview, replan, replanNote, userEmail,
} = usePlanReview(run, { updatePlan, requestPreview, start, refetch }, {
  readOnly: () => !props.canWrite,
  // «הכנת מתווה מחדש» beside the map: the page asks the same request again, about this request's own forms
  scope: () => props.scope,
  replan: request => emit('replan', request),
})

const rules = computed(() => reviewPlan.value.rules)

function startRun() {
  startReview()
}

const previewTone = { green: 'text-emerald-600', yellow: 'text-amber-600', red: 'text-red-600' }

// --- What the dock holds below its foot -------------------------------------------

const root = ref(null)
const foot = ref(null)
const policyCard = ref(null)

/** "קודם: מה עושים בשם המשפטי": the legal choice, into view and focused. */
function focusLegal() {
  policyCard.value?.focus?.()
}

/** The changes and notes the foot hides, counted, when the plan runs past it. */
const hidden = ref({ changes: 0, notes: 0 })

function hiddenParts() {
  const box = root.value
  const limit = foot.value?.getBoundingClientRect().top
  if (!box || limit === undefined || box.scrollHeight <= box.clientHeight + 1) return []
  return [...box.querySelectorAll('[data-dock-part]')].filter(el => el.getBoundingClientRect().bottom > limit + 1)
}

function measureHidden() {
  const parts = inline.value ? hiddenParts() : []
  hidden.value = {
    changes: parts.filter(el => el.dataset.dockPart === 'change').length,
    notes: parts.filter(el => el.dataset.dockPart === 'note').length,
  }
}

const hiddenLabel = computed(() => {
  const parts = []
  if (hidden.value.changes) parts.push(t('studio.dock.more_changes', { count: formatCount(hidden.value.changes) }, hidden.value.changes))
  if (hidden.value.notes) parts.push(t('studio.dock.more_notes', { count: formatCount(hidden.value.notes) }, hidden.value.notes))
  return parts.length ? t('studio.dock.more_below', { list: parts.join(' · ') }) : ''
})

/** "עוד למטה": the next hidden change or note, brought up above the foot. */
function revealHidden() {
  const first = hiddenParts()[0]
  if (!first || !root.value || !foot.value) return
  const delta = first.getBoundingClientRect().bottom - foot.value.getBoundingClientRect().top + 8
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  root.value.scrollBy({ top: delta, behavior: still ? 'auto' : 'smooth' })
}

let measureFrame = 0
function scheduleMeasure() {
  cancelAnimationFrame(measureFrame)
  measureFrame = requestAnimationFrame(measureHidden)
}

let resizeObserver = null
onMounted(() => {
  root.value?.addEventListener('scroll', scheduleMeasure, { passive: true })
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(scheduleMeasure)
    if (root.value) resizeObserver.observe(root.value)
  }
  nextTick(scheduleMeasure)
})

onBeforeUnmount(() => {
  root.value?.removeEventListener('scroll', scheduleMeasure)
  resizeObserver?.disconnect()
  cancelAnimationFrame(measureFrame)
})

// The preview's forms open over the page, before and after side by side.
const viewerOpen = ref(false)
const viewerIndex = ref(0)

function openViewer(index) {
  viewerIndex.value = index
  viewerOpen.value = true
}

/**
 * What the change leaves as it was (`plan.unsupported`), each with the forms
 * it concerns when the API names them; they light up the way a change does.
 */
const notes = computed(() => (run.value?.plan?.unsupported ?? []).map((part, index) => ({
  id: `unsupported-${index}`,
  index,
  type: 'unsupported',
  enabled: true,
  text: part.text || part.reason,
  documentIds: part.documentIds?.length ? part.documentIds : null,
})))
const enabledCount = computed(() => rules.value.filter(rule => rule.enabled).length)

/**
 * How many forms the מתווה will change (see `planReach`): only when every
 * included change names its forms.
 */
const reach = computed(() => planReach(rules.value))

/**
 * Below 1280 the dock sits above the map, and the run button says where the
 * forms it changes are lit: only where the map shows them, the library's map
 * (not its table) lit with the forms the included changes name (a request
 * about chosen forms lights those instead).
 */
const route = useRoute()
const mapCue = computed(() => route.query.view !== 'table' && reach.value !== null && !props.scope?.documentIds?.length)

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

function headline(rule) {
  const { key, params } = ruleHeadline(rule)
  const isolated = Object.fromEntries(Object.entries(params).map(([name, value]) => [name, isolate(keepTogether(value))]))
  // An Arabic row (R4): its language first. One the engine cannot write yet promises nothing:
  // the wording and the proposal side by side, an arrow between them; an empty proposal says what is still to be written.
  if (rule.language === 'ar') return arabicHeadline(rule, key, isolated, params, arabicLocked(rule) || rule.locked)
  return t(`studio.plan.headline.${key}`, isolated, typeof params.count === 'number' ? params.count : undefined)
}

function arabicHeadline(rule, key, isolated, params, locked) {
  const find = isolate(keepTogether(`"${rule.find ?? ''}"`))
  const replace = String(rule.replace ?? '').trim()
  let sentence
  // Not «יוחלף»: this row will not be written, so its proposal is named as one
  if (locked) sentence = replace ? `${find} · ${t('studio.plan.arabic.proposed', { replace: isolate(keepTogether(`"${replace}"`)) })}` : find
  else if (key === 'rename' && !replace) sentence = `${find} · ${t('studio.plan.arabic.empty')}`
  else sentence = t(`studio.plan.headline.${key}`, isolated, typeof params.count === 'number' ? params.count : undefined)
  return `${t('studio.plan.arabic.prefix')} ${sentence}`
}

/** An Arabic row the engine cannot write yet: counted and said, and left off. */
function arabicLocked(rule) {
  return rule.language === 'ar' && !reviewPlan.value.arabicWrite
}

const arabicEditing = ref(null)
const arabicDraft = ref('')

function startArabic(rule) {
  arabicDraft.value = rule.replace ?? ''
  arabicEditing.value = rule.id
}

function commitArabic(rule) {
  const value = arabicDraft.value.trim()
  if (!value) return
  editRule(rule, 'replace', value)
  closeArabic(rule)
}

/** Saved, cancelled or Esc: the field goes, and the keyboard is back on «עריכת הנוסח בערבית». */
function closeArabic(rule) {
  arabicEditing.value = null
  nextTick(() => {
    const buttons = document.querySelectorAll('[data-testid="studio-plan-dock-arabic-edit"]')
    ;[...buttons].find(button => button.getAttribute('data-rule-id') === String(rule.id))?.focus()
  })
}

/** A change's own count, in forms, as the rest of the panel says it. */
function totalsLine(rule) {
  const type = ruleType(rule)
  if (type === 'rename_entity' || type === 'replace_text') {
    const totals = ruleTotals(rule)
    if (!totals.occurrences) return ''
    return `${t('studio.plan.variants.total_occurrences', { count: formatCount(totals.occurrences) }, totals.occurrences)} ${t('studio.dock.rule_forms', { count: formatCount(totals.documents) }, totals.documents)}`
  }
  const forms = rule.documentCount
  if (forms === null || forms === undefined) return ''
  return t('studio.dock.rule_forms', { count: formatCount(forms) }, forms)
}

/** How many forms a note concerns, unless its own words say so already ("בעוד 2 טפסים…"). */
function noteTotalsLine(note) {
  const count = note.documentIds.length
  const text = String(note.text ?? '')
  if (text.includes(t('studio.dock.unchanged_title')) || new RegExp(`(^|[^\\d])${count}([^\\d]|$)`).test(text)) return ''
  return t('studio.dock.rule_forms', { count: formatCount(count) }, count)
}

// --- Lighting a change's forms ---------------------------------------------------

const scopeIds = computed(() => (props.scope?.documentIds?.length ? new Set(props.scope.documentIds) : null))

function lightable(rule) {
  return ruleLightSource(rule) !== null
}

const found = new Map()
const hovered = ref(null)
const pinned = ref(null)
const litRule = computed(() => hovered.value ?? pinned.value)


/** The ids a change reaches, at once when they are known here, else from a literal query. */
function idsFor(rule) {
  if (found.has(rule.id)) return found.get(rule.id)
  const source = ruleLightSource(rule)
  let result = null
  if (source?.ids) result = Promise.resolve(source.ids)
  else if (source?.scope) result = Promise.resolve(scopeIds.value ? [...scopeIds.value] : props.rows.map(row => row.id))
  else if (source?.query) {
    const body = { query: source.query }
    const scope = scopeBody(props.scope)
    if (scope) body.scope = scope
    result = studioApi.query(props.workspaceId, body)
      .then(response => (Array.isArray(response?.document_ids) ? response.document_ids : []))
      .then(ids => ids.map(String))
      .catch(() => {
        // Not kept, so pointing at it again asks again.
        found.delete(rule.id)
        return []
      })
  }
  found.set(rule.id, result)
  return result
}

function show(ruleId) {
  const rule = rules.value.find(entry => entry.id === ruleId) ?? notes.value.find(entry => entry.id === ruleId)
  const pending = rule ? idsFor(rule) : null
  if (!pending) {
    emit('preview', null)
    return
  }
  pending.then((ids) => {
    // Only the change still being pointed at (or pinned) lights the map.
    if (litRule.value === ruleId) emit('preview', ids)
  })
}

function light(rule) {
  hovered.value = rule.id
  show(rule.id)
}

function unlight(rule) {
  if (hovered.value !== rule.id) return
  hovered.value = null
  if (pinned.value) show(pinned.value)
  else emit('preview', null)
}

function pin(rule) {
  pinned.value = pinned.value === rule.id ? null : rule.id
  if (pinned.value) {
    const id = pinned.value
    show(id)
    // The sheet covers the map: once the change's forms are lit, it gives way to them.
    if (props.sheet) idsFor(rule)?.then(() => { if (pinned.value === id) emit('close', { lit: true }) })
  } else if (!hovered.value) {
    emit('preview', null)
  }
}

function close() {
  hovered.value = null
  pinned.value = null
  emit('preview', null)
  emit('close')
}

// A new מתווה starts unlit; the map is never left lit by a closed dock.
watch(() => props.runId, () => {
  found.clear()
  hovered.value = null
  pinned.value = null
  emit('preview', null)
})

// A sheet that closed on a chosen change leaves its forms lit on the map.
onBeforeUnmount(() => {
  if (!(props.sheet && pinned.value)) emit('preview', null)
})

const title = ref(null)

/** Takes focus to the panel's name, as it opens on request. */
function focusTitle() {
  title.value?.focus()
}

defineExpose({ focusTitle })

// Measured again whenever what the dock holds changes (declared last: it reads all of it).
watch(() => [rules.value.length, notes.value.length, Boolean(policy.value), previewItems.value.length, phase.value, Boolean(foot.value)], () => nextTick(() => {
  if (foot.value && resizeObserver) resizeObserver.observe(foot.value)
  scheduleMeasure()
}))
</script>

<style scoped>
.plan-dock {
  /* Positioned, so nothing inside (a checkbox's hidden input) escapes its scroll and stretches the page. */
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.dock-launch {
  position: sticky;
  /* Over the scroll box's own bottom padding too, so no line of the plan shows under the start. */
  bottom: -0.25rem;
  z-index: 1;
  display: flex;
  flex-direction: column;
  margin-inline: -0.25rem;
  border-top: 1px solid var(--color-ink-100);
  background: var(--color-white, #fff);
  padding: 0.5rem 0.25rem 0.5rem;
  box-shadow: 0 -12px 16px -14px rgb(15 23 42 / 0.28);
}

.dock-head {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

/* Shrinks with the column, so a request's long name wraps, never pushes the ✕ away. */
.dock-title {
  display: inline-flex;
  min-width: 0;
  flex: 1 1 auto;
  align-items: flex-start;
  gap: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-ink-900);
}

.dock-facts {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.25rem 0.5rem;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--color-ink-900);
}

.dock-rules {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.dock-rule {
  display: flex;
  width: 100%;
  align-items: flex-start;
  gap: 0.5rem;
  border: 1px solid var(--color-ink-200);
  border-radius: var(--radius-lg, 12px);
  background: var(--color-white, #fff);
  padding: 0.5rem 0.75rem;
  text-align: start;
  transition: border-color 150ms ease-out, background-color 150ms ease-out;
}

.dock-rule:hover:not(:disabled),
.dock-rule.is-lit {
  border-color: var(--color-brand-300);
  background: var(--color-brand-50);
}

/* Pinned by a click: its forms stay lit on the map, and the row says so with a clear ring */
.dock-rule[aria-pressed='true'] {
  border-color: var(--color-brand-500);
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-500);
}

.dock-rule:disabled {
  cursor: default;
}

/* A change left out keeps its text readable; the dashed edge and its words say so. */
.dock-rule.is-off {
  border-style: dashed;
  border-color: var(--color-ink-300);
}

.dock-rule-icon {
  margin-block-start: 0.125rem;
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
  color: var(--color-brand-600);
}

.dock-rule.is-off .dock-rule-icon {
  color: var(--color-ink-500);
}

.dock-rule-text {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.125rem;
}

.dock-rule-mark {
  align-self: flex-start;
  border-radius: 0.375rem;
  background: var(--color-ink-50);
  padding: 0 0.375rem;
  font-size: 0.6875rem;
  line-height: 1.125rem;
  font-weight: 500;
  color: var(--color-ink-600);
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
}

.dock-rule-headline {
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1.25rem;
  color: var(--color-ink-900);
  overflow-wrap: anywhere;
}

.dock-rule-totals {
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-600);
}

.dock-rule-off {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--color-ink-700);
}

/* One quiet sentence under the changes, not a decision */
.dock-legal-included {
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.dock-notes {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.dock-notes-title {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-ink-600);
}

.dock-rule.is-note .dock-rule-icon,
.dock-note-text .dock-rule-icon {
  color: var(--color-ink-500);
}

.dock-note-text {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  padding: 0.25rem 0.75rem;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-700);
  overflow-wrap: anywhere;
}

/* Beside the map a change is one tight row: its words, whole however long, and its count. */
.dock-rule.is-compact {
  padding: 0.375rem 0.625rem;
}

/* "עוד למטה": what the foot hides, one click from view. */
.dock-more {
  display: inline-flex;
  align-self: center;
  align-items: center;
  gap: 0.25rem;
  margin-block-end: 0.375rem;
  border-radius: var(--ui-radius);
  padding: 0.125rem 0.375rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--color-brand-700);
  transition: background-color 150ms ease-out, transform 120ms ease-out;
}

.dock-more:hover {
  background: var(--color-brand-50);
}

.dock-more:active {
  transform: scale(0.97);
}

.dock-more:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.dock-preview-row.is-stale .dock-preview-label {
  color: var(--color-amber-800, #92400e);
}

.dock-preview-row.is-stale .dock-preview-list {
  opacity: 0.6;
}

/* A change and its switch, side by side: the row lights its forms, the switch turns it on or off. */
.dock-rule-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0.375rem;
}

/* An Arabic row's note: why it waits, quietly */
.dock-rule-note {
  display: block;
  margin-block-start: 0.125rem;
  font-size: 0.75rem;
  line-height: 1.125rem;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.dock-arabic-edit {
  display: flex;
  flex-basis: 100%;
  flex-wrap: wrap;
  gap: 0.25rem;
  padding-inline-start: 0.5rem;
}

/* The change and its switch share a line; only an Arabic row's edit takes one of its own */
.dock-rule-row > .dock-rule {
  min-width: 0;
  flex: 1 1 0%;
}

.dock-rule-switch {
  margin-block-start: 0.625rem;
  flex-shrink: 0;
}

/* Once it runs, the panel is named for the request itself: up to two lines. */
.dock-title-text {
  display: -webkit-box;
  min-width: 0;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  line-height: 1.25rem;
  overflow-wrap: anywhere;
}

.dock-preview {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  margin-block-end: 0.375rem;
}

/* After the preview: its forms as grades in a row, each opening before and after. */
.dock-preview-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem 0.625rem;
}

.dock-preview-label {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-ink-700);
}

.dock-preview-list {
  display: flex;
  gap: 0.25rem;
}

.dock-preview-item {
  display: inline-flex;
  border-radius: 9999px;
  padding: 0.25rem;
  transition: background-color 150ms ease-out, transform 120ms ease-out;
}

.dock-preview-item:hover {
  background: var(--color-ink-100);
}

.dock-preview-item:active {
  transform: scale(0.97);
}

.dock-preview-item:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.dock-link {
  align-self: flex-start;
  border-radius: var(--ui-radius);
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-brand-700);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
  transition: text-decoration-color 150ms ease-out;
}

.dock-link:hover {
  text-decoration-color: currentColor;
}

.dock-link:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}


@media (prefers-reduced-motion: reduce) {
  .dock-more,
  .dock-preview-item,
  .dock-link,
  .dock-rule {
    transition: none;
  }
}
</style>
