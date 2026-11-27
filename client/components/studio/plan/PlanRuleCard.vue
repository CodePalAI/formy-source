<template>
  <article
    class="rounded-2xl border bg-white t-default"
    :class="rule.enabled ? 'border-ink-200/80' : 'border-dashed border-ink-300 bg-ink-50/50'"
    :aria-labelledby="`studio-rule-${rule.id}`"
    :data-testid="`studio-rule-${rule.id}`"
    :data-enabled="rule.enabled"
  >
    <div class="flex items-start gap-3 p-4 sm:p-5">
      <span
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset t-default"
        :class="rule.enabled ? 'bg-brand-50 text-brand-700 ring-brand-100' : 'bg-white text-ink-400 ring-ink-200'"
        aria-hidden="true"
      >
        <UIcon :name="icon" class="h-5 w-5" />
      </span>

      <div class="min-w-0 flex-1">
        <h3 :id="`studio-rule-${rule.id}`" class="text-base font-semibold leading-snug" :class="rule.enabled ? 'text-ink-900' : 'text-ink-500'">
          {{ typeLabel }}
          <span v-if="rule.lookedUp" class="ms-1.5 inline-flex rounded-md bg-ink-50 px-1.5 align-middle text-xs font-medium leading-5 text-ink-600 ring-1 ring-inset ring-ink-200" data-testid="studio-rule-looked-up">{{ t('studio.plan.arabic.looked_up_mark') }}</span>
        </h3>
        <p class="mt-0.5 text-sm leading-6" :class="rule.enabled ? 'text-ink-800' : 'text-ink-500'" dir="auto">
          {{ headline }}
        </p>
        <p v-if="totalsLine && !toggleLocked" class="mt-0.5 text-xs text-ink-500">{{ totalsLine }}</p>
        <!-- A fact, not a warning: an Arabic row the engine cannot write yet says so in the page's quiet ink -->
        <p v-if="rule.note && toggleLocked" class="mt-1 text-sm leading-6 text-ink-600" dir="auto" data-testid="studio-rule-locked-note">{{ rule.note }}</p>
        <p
          v-else-if="rule.note && type !== 'unknown'"
          class="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs leading-5 text-amber-900 ring-1 ring-inset ring-amber-200"
          dir="auto"
        >
          <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
          {{ rule.note }}
        </p>
      </div>

      <USwitch
        :model-value="rule.enabled"
        :aria-label="t('studio.plan.toggle', { name: typeLabel })"
        :disabled="disabled || toggleLocked || rule.type === 'unsupported'"
        :data-testid="`studio-rule-toggle-${rule.id}`"
        @update:model-value="emit('toggle', $event)"
      />
    </div>

    <!-- Off by the person (an Arabic row the engine cannot write yet says why in its note) -->
    <p v-if="!rule.enabled && !toggleLocked" class="border-t border-dashed border-ink-200 px-5 py-2.5 text-xs text-ink-500">
      {{ t('studio.plan.off_note') }}
    </p>

    <!-- An Arabic row waiting for its new wording keeps the field to write it in, though it cannot be on yet -->
    <div v-else-if="rule.enabled || editableWhileOff" class="flex flex-col gap-4 border-t border-ink-100 px-4 py-4 sm:px-5">
      <!-- The one editable field of the rule -->
      <div v-if="field" class="flex flex-col gap-1.5">
        <span :id="`studio-rule-${rule.id}-field`" class="text-xs font-medium text-ink-600">{{ t(`studio.plan.fields.${field}`) }}</span>
        <form v-if="editing" class="flex flex-wrap items-center gap-2" @submit.prevent="commitEdit">
          <UInput
            ref="editInput"
            v-model="draft"
            class="min-w-0 flex-1"
            :aria-labelledby="`studio-rule-${rule.id}-field`"
            :dir="rule.language === 'ar' ? 'rtl' : fieldDir(draft)"
            :lang="rule.language === 'ar' ? 'ar' : undefined"
            :maxlength="fieldMaxLength(field)"
            @keydown.esc.prevent="cancelEdit"
          />
          <UButton type="submit" color="primary" size="sm" :label="t('studio.plan.fields.save')" :disabled="!draft.trim()" />
          <UButton color="neutral" variant="ghost" size="sm" :label="t('studio.plan.fields.cancel')" @click="cancelEdit" />
        </form>
        <div v-else class="flex flex-wrap items-center gap-2">
          <!-- No wording yet (an Arabic row to write): no empty pill, only the way to write it -->
          <span v-if="String(fieldValue).trim()" class="rounded-lg bg-brand-50 px-2.5 py-1 text-sm font-semibold text-brand-900 ring-1 ring-inset ring-brand-100" dir="auto">{{ fieldValue }}</span>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-pencil-square"
            :label="t('studio.plan.fields.edit')"
            :disabled="disabled"
            :data-testid="`studio-rule-edit-${rule.id}`"
            @click="startEdit"
          />
        </div>
      </div>

      <!-- Rename: every form found, and what each becomes. None listed though some were counted, or no new
           wording yet (an Arabic row to write): no table, and never "not found" -->
      <div v-if="rule.type === 'rename_entity' && !(rule.locked && !String(rule.replace ?? '').trim()) && (rule.variants.length || !(rule.counts?.occurrences > 0))" class="flex flex-col gap-2">
        <h4 class="text-xs font-medium text-ink-600">{{ t(oneForm ? 'studio.plan.variants.title_one' : 'studio.plan.variants.title') }}</h4>
        <div v-if="rule.variants.length" class="overflow-hidden rounded-xl border border-ink-200/80">
          <table class="w-full text-sm">
            <thead>
              <tr class="bg-ink-50/80 text-xs text-ink-500">
                <th scope="col" class="py-2 ps-3 text-start font-medium">{{ t('studio.plan.variants.occurrence') }}</th>
                <th scope="col" class="w-8 py-2"><span class="sr-only">→</span></th>
                <th scope="col" class="py-2 text-start font-medium">{{ t('studio.plan.variants.replace_with') }}</th>
                <th scope="col" class="py-2 pe-3 text-end font-medium">{{ t('studio.plan.variants.count') }}</th>
                <th v-if="!oneForm" scope="col" class="hidden py-2 pe-3 text-end font-medium sm:table-cell">{{ t('studio.plan.variants.documents') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="variant in visibleVariants" :key="variant.text" class="border-t border-ink-100">
                <td class="py-2 ps-3 text-ink-800" dir="auto"><span class="rounded bg-amber-50 px-1 py-0.5 ring-1 ring-inset ring-amber-200/70">{{ variant.text }}</span></td>
                <td class="py-2 text-center text-ink-400"><UIcon :name="forwardIcon" class="h-4 w-4" aria-hidden="true" /></td>
                <td class="py-2 font-medium text-brand-800" dir="auto">{{ variant.replace }}</td>
                <td class="py-2 pe-3 text-end tabular-nums text-ink-700">{{ formatCount(variant.count) }}</td>
                <td v-if="!oneForm" class="hidden py-2 pe-3 text-end tabular-nums text-ink-500 sm:table-cell">{{ formatCount(variant.documents) }}</td>
              </tr>
            </tbody>
          </table>
          <button
            v-if="rule.variants.length > VARIANT_PREVIEW"
            type="button"
            class="flex w-full items-center justify-center gap-1 border-t border-ink-100 py-2 text-xs font-medium text-brand-700 t-fast hover:bg-ink-50"
            :aria-expanded="showAllVariants"
            @click="showAllVariants = !showAllVariants"
          >
            <UIcon :name="showAllVariants ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'" class="h-4 w-4" aria-hidden="true" />
            {{ showAllVariants ? t('common.close') : `+${rule.variants.length - VARIANT_PREVIEW}` }}
          </button>
        </div>
        <p v-else class="text-sm text-ink-500">{{ t(oneForm ? 'studio.plan.variants.empty_one' : 'studio.plan.variants.empty') }}</p>
      </div>

      <!-- Text replacements: each pair, how often it was found, and every way it is written -->
      <div v-if="rule.type === 'replace_text'" class="flex flex-col gap-2" data-testid="studio-rule-pairs">
        <ul v-if="replaceBadges.length" class="flex flex-wrap gap-1.5" :aria-label="t('studio.plan.badges.aria')">
          <li
            v-for="badge in replaceBadges"
            :key="badge.key"
            class="inline-flex items-center gap-1 rounded-md bg-ink-50 px-2 py-1 text-xs font-medium text-ink-700 ring-1 ring-inset ring-ink-200"
          >
            <UIcon :name="badge.icon" class="h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
            {{ badge.label }}<span v-if="badge.hint" class="font-normal text-ink-600">· {{ badge.hint }}</span>
          </li>
        </ul>
        <div v-if="rule.pairs.length" class="overflow-hidden rounded-xl border border-ink-200/80">
          <table class="w-full text-sm">
            <thead>
              <tr class="bg-ink-50/80 text-xs text-ink-500">
                <th scope="col" class="py-2 ps-3 text-start font-medium">{{ t('studio.plan.variants.occurrence') }}</th>
                <th scope="col" class="w-8 py-2"><span class="sr-only">→</span></th>
                <th scope="col" class="py-2 text-start font-medium">{{ t('studio.plan.variants.replace_with') }}</th>
                <th scope="col" class="py-2 pe-3 text-end font-medium">{{ t('studio.plan.variants.count') }}</th>
                <th v-if="!oneForm" scope="col" class="hidden py-2 pe-3 text-end font-medium sm:table-cell">{{ t('studio.plan.variants.documents') }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="(pair, index) in rule.pairs" :key="`${pair.find}-${index}`">
                <tr class="border-t border-ink-100">
                  <td class="py-2 ps-3 text-ink-800">
                    <span class="rounded bg-amber-50 px-1 py-0.5 ring-1 ring-inset ring-amber-200/70" dir="auto">{{ pair.find }}</span>
                    <button
                      v-if="pair.variants.length > 1"
                      type="button"
                      class="ms-2 inline-flex items-center gap-0.5 rounded text-xs font-medium text-brand-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      :aria-expanded="openPairs.has(index)"
                      :data-testid="`studio-pair-forms-${rule.id}-${index}`"
                      @click="togglePair(index)"
                    >
                      {{ openPairs.has(index) ? t('studio.plan.pairs.hide_forms') : t('studio.plan.pairs.forms', { count: formatCount(pair.variants.length) }, pair.variants.length) }}
                    </button>
                  </td>
                  <td class="py-2 text-center text-ink-400"><UIcon :name="forwardIcon" class="h-4 w-4" aria-hidden="true" /></td>
                  <td class="py-2 font-medium text-brand-800" dir="auto">{{ pair.replace }}</td>
                  <td class="py-2 pe-3 text-end tabular-nums text-ink-700">{{ formatCount(pair.occurrences) }}</td>
                  <td v-if="!oneForm" class="hidden py-2 pe-3 text-end tabular-nums text-ink-500 sm:table-cell">{{ formatCount(pair.documents) }}</td>
                </tr>
                <template v-if="openPairs.has(index)">
                  <tr v-for="variant in pair.variants" :key="`${index}-${variant.text}`" class="border-t border-ink-100/70 bg-ink-50/40 text-xs">
                    <td class="py-1.5 ps-7 text-ink-700" dir="auto">{{ variant.text }}</td>
                    <td class="py-1.5 text-center text-ink-300"><UIcon :name="forwardIcon" class="h-3.5 w-3.5" aria-hidden="true" /></td>
                    <td class="py-1.5 text-ink-700" dir="auto">{{ variant.replace }}</td>
                    <td class="py-1.5 pe-3 text-end tabular-nums text-ink-600">{{ formatCount(variant.count) }}</td>
                    <td v-if="!oneForm" class="hidden py-1.5 pe-3 text-end tabular-nums text-ink-500 sm:table-cell">{{ formatCount(variant.documents) }}</td>
                  </tr>
                </template>
              </template>
            </tbody>
          </table>
        </div>
        <p v-else class="text-sm text-ink-500">{{ t(oneForm ? 'studio.plan.variants.empty_one' : 'studio.plan.variants.empty') }}</p>
      </div>

      <!-- Removal: what goes, on a real line -->
      <div v-if="rule.type === 'delete_text'" class="flex flex-col gap-2" data-testid="studio-rule-delete">
        <p class="flex items-center gap-1.5 text-sm text-ink-700">
          <UIcon name="i-heroicons-scissors" class="h-4 w-4 text-ink-400" aria-hidden="true" />
          {{ t(`studio.plan.delete.${rule.scope}`) }}
        </p>
        <dl v-if="rule.sample" class="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 rounded-xl border border-ink-200/80 bg-ink-50/40 px-3 py-2.5 text-sm">
          <dt class="text-xs font-medium text-ink-500">{{ t('studio.plan.delete.before') }}</dt>
          <dd class="min-w-0 break-words text-ink-800" dir="auto">
            <span>{{ deletion.head }}</span><del class="rounded bg-red-50 px-0.5 text-red-800 decoration-red-400 ring-1 ring-inset ring-red-200/70"><span class="sr-only">{{ t('studio.plan.delete.removed') }} </span>{{ deletion.removed }}</del><span>{{ deletion.tail }}</span>
          </dd>
          <dt class="text-xs font-medium text-ink-500">{{ t('studio.plan.delete.after') }}</dt>
          <dd class="min-w-0 break-words font-medium text-ink-900" dir="auto">{{ rule.sample.after || '—' }}</dd>
        </dl>
      </div>

      <!-- Logo: what is swapped for what -->
      <div v-if="rule.type === 'replace_logo' || rule.type === 'replace_image'" class="flex flex-col gap-2">
        <div class="flex items-center gap-3">
          <figure class="flex flex-col items-center gap-1.5">
            <span class="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-ink-200">
              <img v-if="logoBefore && !brokenImages.has(logoBefore)" :src="logoBefore" alt="" class="h-full w-full object-contain p-1.5" @error="brokenImages.add(logoBefore)">
              <UIcon v-else name="i-heroicons-photo" class="h-6 w-6 text-ink-300" aria-hidden="true" />
            </span>
            <figcaption class="text-xs text-ink-600">{{ t('studio.plan.logo.before') }}</figcaption>
          </figure>
          <UIcon :name="forwardIcon" class="h-5 w-5 text-ink-400" aria-hidden="true" />
          <figure class="flex flex-col items-center gap-1.5">
            <span class="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl bg-white ring-2 ring-brand-200">
              <img v-if="logoAfter && !brokenImages.has(logoAfter)" :src="logoAfter" alt="" class="h-full w-full object-contain p-1.5" @error="brokenImages.add(logoAfter)">
              <UIcon v-else name="i-heroicons-sparkles" class="h-6 w-6 text-brand-400" aria-hidden="true" />
            </span>
            <figcaption class="text-xs font-medium text-brand-800">{{ t('studio.plan.logo.after') }}</figcaption>
          </figure>
        </div>
        <p class="text-xs leading-5 text-ink-600">{{ t('studio.plan.logo.match') }}</p>
      </div>

      <p v-if="rule.type === 'insert_line' || rule.type === 'insert_text'" class="flex items-center gap-1.5 text-sm text-ink-700" dir="auto">
        <UIcon name="i-heroicons-map-pin" class="h-4 w-4 text-ink-400" aria-hidden="true" />
        {{ placementLabel }}
      </p>

      <p v-if="rule.type === 'bump_version_label' && rule.only_if_changed" class="flex items-center gap-1.5 text-sm text-ink-700">
        <UIcon name="i-heroicons-funnel" class="h-4 w-4 text-ink-400" aria-hidden="true" />
        {{ t('studio.plan.version_note') }}
      </p>

      <!-- Exceptions: phrases kept as they are, with a lock; one another change rewrites says so instead -->
      <div v-if="keptExceptions.length" class="flex flex-col gap-1.5">
        <h4 class="text-xs font-medium text-ink-600">{{ t('studio.plan.exceptions.title') }}</h4>
        <ul class="flex flex-wrap gap-1.5">
          <li
            v-for="exception in keptExceptions"
            :key="exception"
            class="inline-flex items-center gap-1 rounded-md bg-ink-50 px-2 py-1 text-sm text-ink-800 ring-1 ring-inset ring-ink-200"
            dir="auto"
          >
            <UIcon name="i-heroicons-lock-closed" class="h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
            {{ exception }}
            <span v-if="rule.exceptionCounts?.[exception]?.count" class="text-xs tabular-nums text-ink-500">×{{ formatCount(rule.exceptionCounts[exception].count) }}</span>
          </li>
        </ul>
        <p class="text-xs text-ink-500">{{ t('studio.plan.exceptions.hint') }}</p>
      </div>
      <p
        v-for="moved in movedExceptions"
        :key="moved.find"
        class="flex items-start gap-1.5 text-xs text-ink-600"
        data-testid="studio-rule-exception-handled"
      >
        <UIcon name="i-heroicons-link" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
        <span>{{ moved.replace
          ? t('studio.plan.exceptions.handled', { find: isolate(moved.find), replace: isolate(moved.replace) })
          : t('studio.plan.exceptions.handled_delete', { find: isolate(moved.find) }) }}</span>
      </p>

      <p v-if="legalSummary" class="flex items-center gap-1.5 text-sm text-ink-700">
        <UIcon name="i-heroicons-scale" class="h-4 w-4 text-amber-600" aria-hidden="true" />
        <span>{{ t('studio.plan.legal.label') }}: <strong class="font-semibold">{{ legalSummary }}</strong></span>
      </p>
      <!-- No legal question asked: legal texts are renamed too, said once and quietly -->
      <p v-else-if="legalIncluded" class="text-sm leading-6 text-ink-600" data-testid="studio-rule-legal-included">
        {{ t('studio.plan.legal.included') }}
      </p>
    </div>
  </article>
</template>

<script setup>
/**
 * One rule of the plan, as a sentence a person can check: what changes into
 * what, everywhere it was found, and what is deliberately left alone. The
 * rule can be switched off or its wording corrected; nothing else is editable
 * here, because the engine only applies what the rule and the grammar derive.
 */
import { computed, nextTick, reactive, ref } from 'vue'
import { editableField, fieldMaxLength, removedPart, RULE_ICONS, ruleHeadline, ruleTotals, ruleType } from '~/lib/studio/plan'
import { count as formatNumberLocal, isolate, keepTogether } from '~/lib/studio/format'
import { fieldDir } from '~/lib/bidi.js'

const VARIANT_PREVIEW = 6

const props = defineProps({
  /** The forms in the request's scope: «בטופס הזה» for one. */
  documentCount: { type: Number, default: null },
  rule: { type: Object, required: true },
  disabled: { type: Boolean, default: false },
  legalSummary: { type: String, default: null },
  /** No legal question was asked, and legal texts are renamed with the rest. */
  legalIncluded: { type: Boolean, default: false },
  /** The switch cannot turn this change on (an Arabic row before the engine writes Arabic, or with no new wording yet). */
  toggleLocked: { type: Boolean, default: false },
  /** Its field can be written while it is off: an Arabic row the engine writes, waiting for its new wording. */
  editableWhileOff: { type: Boolean, default: false },
  /** exception → the pair of another included rule that rewrites it (`exceptionsHandledElsewhere`). */
  handledExceptions: { type: Object, default: null },
})

const keptExceptions = computed(() => props.rule.exceptions.filter(exception => !props.handledExceptions?.[exception]))
const movedExceptions = computed(() => props.rule.exceptions
  .filter(exception => props.handledExceptions?.[exception])
  .map(exception => props.handledExceptions[exception]))

const emit = defineEmits(['toggle', 'edit'])

const { t, locale } = useI18n()

/** A request on one form: its tables and lines speak of the form, and a forms column of 1s is left out. */
const oneForm = computed(() => props.documentCount === 1)
const { forwardIcon } = useAppDirection()

const type = computed(() => ruleType(props.rule))
const icon = computed(() => RULE_ICONS[type.value])
const typeLabel = computed(() => t(`studio.plan.rule_types.${type.value}`))

// The two logos; one that does not load falls back to its drawn mark, never a broken image.
const logoBefore = computed(() => props.rule.before_url || props.rule.old_asset_url || null)
const logoAfter = computed(() => props.rule.asset_url || props.rule.after_url || null)
const brokenImages = reactive(new Set())

const headline = computed(() => {
  const { key, params } = ruleHeadline(props.rule)
  const isolated = Object.fromEntries(Object.entries(params).map(([name, value]) => [name, isolate(keepTogether(value))]))
  // An Arabic row (R4) says its language first. One the engine cannot write yet promises nothing:
  // the wording and the proposal side by side; an empty proposal on a live row says what is still to be written.
  if (props.rule.language === 'ar') {
    const find = isolate(keepTogether(`"${props.rule.find ?? ''}"`))
    const replace = String(props.rule.replace ?? '').trim()
    let sentence
    // Not «יוחלף»: this row will not be written, so its proposal is named as one
    if (props.toggleLocked) sentence = replace ? `${find} · ${t('studio.plan.arabic.proposed', { replace: isolate(keepTogether(`"${replace}"`)) })}` : find
    else if (key === 'rename' && !replace) sentence = `${find} · ${t('studio.plan.arabic.empty')}`
    else sentence = t(`studio.plan.headline.${key}`, isolated, typeof params.count === 'number' ? params.count : undefined)
    return `${t('studio.plan.arabic.prefix')} ${sentence}`
  }
  return t(`studio.plan.headline.${key}`, isolated, typeof params.count === 'number' ? params.count : undefined)
})

const totals = computed(() => ruleTotals(props.rule))
const totalsLine = computed(() => {
  if (type.value === 'rename_entity' || type.value === 'replace_text') {
    if (!totals.value.occurrences) return ''
    const occurrences = t('studio.plan.variants.total_occurrences', { count: formatCount(totals.value.occurrences) }, totals.value.occurrences)
    const documents = t('studio.plan.variants.total_documents', { count: formatCount(totals.value.documents) }, totals.value.documents)
    return `${occurrences} ${documents}`
  }
  const reach = props.rule.documentCount
  if (reach === null || reach === undefined) return ''
  return t('studio.plan.rule_reach', { count: formatCount(reach) }, reach)
})

const field = computed(() => editableField(props.rule))
const fieldValue = computed(() => (field.value ? props.rule[field.value] ?? '' : ''))

const placementLabel = computed(() => {
  const placement = props.rule.placement ?? {}
  if (placement.kind === 'after_text' || placement.kind === 'before_text') {
    return t(`studio.plan.placement.${placement.kind}`, { anchor: placement.anchor ?? '' })
  }
  const key = ['above_footer_code', 'below_header', 'end_of_document', 'footer', 'header'].includes(placement.kind) ? placement.kind : 'auto'
  return t(`studio.plan.placement.${key}`)
})

const replaceBadges = computed(() => {
  if (props.rule.type !== 'replace_text') return []
  const badges = []
  if (props.rule.morphology === 'he_prefixes') badges.push({ key: 'prefixes', icon: 'i-heroicons-language', label: t('studio.plan.badges.he_prefixes') })
  if (props.rule.morphology === 'he_definite_np') badges.push({ key: 'grammar', icon: 'i-heroicons-language', label: t('studio.plan.badges.he_definite_np') })
  if (props.rule.wholeWord) badges.push({ key: 'whole', icon: 'i-heroicons-bars-2', label: t('studio.plan.badges.whole_word') })
  if (props.rule.digitsFlexible) badges.push({ key: 'digits', icon: 'i-heroicons-phone', label: t('studio.plan.badges.digits_flexible'), hint: t('studio.plan.badges.digits_flexible_hint') })
  return badges
})

const openPairs = ref(new Set())

function togglePair(index) {
  const next = new Set(openPairs.value)
  if (next.has(index)) next.delete(index)
  else next.add(index)
  openPairs.value = next
}

const deletion = computed(() => removedPart(props.rule.sample?.before ?? '', props.rule.sample?.after ?? ''))

const showAllVariants = ref(false)
const visibleVariants = computed(() => (showAllVariants.value ? props.rule.variants : props.rule.variants.slice(0, VARIANT_PREVIEW)))

const editing = ref(false)
const draft = ref('')
const editInput = ref(null)

function startEdit() {
  draft.value = String(fieldValue.value)
  editing.value = true
  nextTick(() => editInput.value?.inputRef?.focus?.())
}

function cancelEdit() {
  editing.value = false
}

function commitEdit() {
  const value = draft.value.trim()
  if (!value) return
  editing.value = false
  if (value !== String(fieldValue.value)) emit('edit', field.value, value)
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
</script>
