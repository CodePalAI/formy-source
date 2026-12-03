<template>
  <section class="flex min-h-full flex-col" :aria-labelledby="`finding-title-${finding.id}`" data-testid="review-finding-detail">
    <header class="sticky top-0 z-10 flex items-center gap-1 border-b border-ink-100 bg-white/95 px-3 py-2 backdrop-blur">
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-arrow-right"
        class="min-h-11 ltr:[&_svg]:rotate-180"
        :label="t('review.lift.back')"
        @click="emit('close')"
      />
      <span class="ms-auto text-xs tabular-nums text-ink-600" data-testid="review-finding-position">{{ t('review.detail.position', { n: position, total }) }}</span>
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-chevron-up"
        class="min-h-11 min-w-11 justify-center"
        :aria-label="t('review.detail.prev')"
        :disabled="total < 2"
        @click="emit('step', -1)"
      />
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-chevron-down"
        class="min-h-11 min-w-11 justify-center"
        :aria-label="t('review.detail.next')"
        :disabled="total < 2"
        @click="emit('step', 1)"
      />
    </header>

    <div class="flex-1 space-y-5 px-5 pb-6 pt-4">
      <div>
        <h2 :id="`finding-title-${finding.id}`" class="flex items-start gap-2.5 text-lg font-bold leading-7 text-ink-900">
          <span class="finding-tag mt-0.5" :class="[tone.tag, { 'is-seen': finding.seen }]">{{ finding.number }}</span>
          <ReviewBidi :text="finding.title_he" :class="{ 'line-through decoration-ink-300': finding.status === 'dismissed' }" />
        </h2>
        <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span class="chip font-medium" :class="tone.text">{{ t(`review.severity.${finding.severity}`) }}</span>
          <span v-if="finding.page" class="chip">{{ t('review.table.page', { page: finding.page }) }}</span>
          <span v-if="finding.person_he" class="chip">
            <UIcon name="i-heroicons-user" class="h-3.5 w-3.5 text-ink-500" aria-hidden="true" />
            <ReviewBidi :text="finding.person_he" />
          </span>
          <span class="chip">{{ t('review.detail.owner', { owner: t(`review.owner.${finding.owner || 'agent'}`) }) }}</span>
          <span v-if="finding.section_he" class="chip text-ink-600">{{ finding.section_he }}</span>
        </div>
      </div>

      <figure v-if="finding.page && finding.bbox" class="m-0">
        <ReviewEvidence
          :page="finding.page"
          :bbox="finding.bbox"
          :page-meta="pageMeta"
          :severity="finding.severity"
          :pdf-ready="pdfReady"
          :render="render"
        />
        <figcaption class="mt-2 flex items-start gap-1.5 text-xs leading-5">
          <template v-if="finding.verified">
            <UIcon name="i-heroicons-magnifying-glass-plus" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>
              <span class="font-medium text-emerald-800">{{ t('review.detail.verified') }}</span>
              <span v-if="finding.observed_he" class="text-ink-600"> — <ReviewBidi :text="finding.observed_he" /></span>
            </span>
          </template>
          <template v-else>
            <UIcon name="i-heroicons-eye" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
            <span class="text-ink-600">{{ finding.source === 'rule' ? t('review.detail.from_rule') : t('review.detail.from_reading') }}</span>
          </template>
        </figcaption>
      </figure>

      <div v-if="finding.detail_he" class="space-y-1">
        <h3 class="text-xs font-semibold text-ink-500">{{ t('review.detail.what') }}</h3>
        <p class="text-sm leading-6 text-ink-800"><ReviewBidi :text="finding.detail_he" /></p>
      </div>

      <div v-if="finding.fix_he" class="space-y-1">
        <h3 class="text-xs font-semibold text-ink-500">{{ t('review.detail.fix') }}</h3>
        <p class="text-sm leading-6 text-ink-800"><ReviewBidi :text="finding.fix_he" /></p>
      </div>

      <div v-if="places.length > 1" class="space-y-1.5" data-testid="review-finding-places">
        <h3 class="text-xs font-semibold text-ink-500">{{ t('review.detail.places', { count: places.length }) }}</h3>
        <ul class="space-y-1">
          <li v-for="(place, i) in places" :key="`${place.page}-${i}`">
            <button
              type="button"
              class="flex min-h-11 w-full items-start gap-2 rounded-md px-2 py-2 text-start text-sm text-ink-700 t-fast hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
              @click="emit('goto', place)"
            >
              <span class="finding-tag finding-tag--small shrink-0" :class="tone.tag">{{ finding.number }}</span>
              <span class="shrink-0 text-xs tabular-nums text-ink-600">{{ t('review.table.page', { page: place.page }) }}</span>
              <span class="line-clamp-2"><ReviewBidi :text="place.label_he" /></span>
            </button>
          </li>
        </ul>
      </div>

      <div v-if="(finding.related || []).length" class="space-y-1.5">
        <h3 class="text-xs font-semibold text-ink-500">{{ t('review.detail.related') }}</h3>
        <ul class="space-y-1">
          <li v-for="(place, i) in finding.related" :key="i">
            <button
              type="button"
              class="flex min-h-11 w-full items-start gap-2 rounded-md px-2 py-2 text-start text-sm text-ink-700 t-fast hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
              @click="emit('goto', place)"
            >
              <span class="shrink-0 text-xs tabular-nums text-ink-600">{{ t('review.table.page', { page: place.page }) }}</span>
              <span class="line-clamp-2"><ReviewBidi :text="place.label_he" /></span>
            </button>
          </li>
        </ul>
      </div>

      <!-- Staff's say on the finding -->
      <div v-if="finding.status === 'dismissed'" class="rounded-lg bg-ink-50 px-3 py-2.5 text-sm text-ink-700">
        <p class="font-medium">{{ t('review.detail.dismissed') }}</p>
        <p v-if="finding.dismissed_reason" class="mt-0.5 text-ink-600"><ReviewBidi :text="finding.dismissed_reason" /></p>
        <UButton
          v-if="canWrite"
          class="mt-2 min-h-11"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-uturn-left"
          :loading="busy"
          :label="t('review.detail.restore')"
          @click="emit('restore', finding)"
        />
      </div>

      <form v-else-if="dismissing" class="space-y-3 rounded-lg border border-ink-200 p-3" @submit.prevent="submitDismiss">
        <p class="text-sm font-medium text-ink-800">{{ t('review.detail.dismiss_why') }}</p>
        <div ref="radios" class="flex flex-wrap gap-1.5" role="radiogroup" :aria-label="t('review.detail.dismiss_why')" @keydown="onRadioKey">
          <button
            v-for="(preset, i) in presets"
            :key="preset"
            type="button"
            role="radio"
            :aria-checked="reason === preset"
            :tabindex="reason === preset || (!reason && i === 0) ? 0 : -1"
            class="preset"
            :class="{ 'is-on': reason === preset }"
            @click="reason = preset"
          >
            {{ preset }}
          </button>
        </div>
        <UTextarea
          v-model="note"
          :dir="fieldDir(note)"
          :rows="2"
          autoresize
          class="w-full"
          :placeholder="t('review.detail.dismiss_note')"
          :aria-label="t('review.detail.dismiss_note')"
        />
        <div class="flex items-center gap-2">
          <UButton type="submit" size="sm" color="neutral" class="min-h-11" :loading="busy" :disabled="!dismissReason" :label="t('review.detail.dismiss_confirm')" />
          <UButton size="sm" color="neutral" variant="ghost" class="min-h-11" :label="t('common.cancel')" @click="dismissing = false" />
        </div>
      </form>

      <div v-else-if="canWrite" class="flex flex-wrap items-center gap-2">
        <UButton
          size="sm"
          class="min-h-11"
          :color="finding.seen ? 'neutral' : 'primary'"
          variant="soft"
          :icon="finding.seen ? 'i-heroicons-check-circle-solid' : 'i-heroicons-check'"
          :loading="busy"
          :label="finding.seen ? t('review.detail.seen_on') : t('review.detail.seen')"
          @click="emit('seen', finding)"
        />
        <UButton size="sm" color="neutral" variant="ghost" class="min-h-11" :label="t('review.detail.dismiss')" @click="startDismiss" />
      </div>
    </div>

    <footer v-if="!mobile" class="border-t border-ink-100 px-5 py-2.5 text-xs text-ink-500">
      {{ t('review.lift.keys') }}
    </footer>
  </section>
</template>

<script setup>
/**
 * The card docked beside a lifted page: one finding in full — what is wrong
 * and where, how to fix it and who should, the zoomed evidence and whether
 * it was confirmed in a zoomed second look; then staff's say: handled, or
 * not a problem (a reason is required, and kept).
 */
import { computed, nextTick, ref, watch } from 'vue'
import ReviewBidi from '~/components/review/ReviewBidi.vue'
import { fieldDir } from '~/lib/bidi.js'
import ReviewEvidence from '~/components/review/ReviewEvidence.vue'
import { placesOf } from '~/lib/review/format'

const props = defineProps({
  finding: { type: Object, required: true },
  position: { type: Number, default: 1 },
  total: { type: Number, default: 1 },
  pageMeta: { type: Object, default: () => ({ width: 595, height: 842 }) },
  pdfReady: { type: Boolean, default: false },
  render: { type: Function, default: null },
  canWrite: { type: Boolean, default: true },
  busy: { type: Boolean, default: false },
  mobile: { type: Boolean, default: false },
})

const emit = defineEmits(['close', 'step', 'seen', 'dismiss', 'restore', 'goto'])
const { t, tm, rt } = useI18n()

const dismissing = ref(false)
const radios = ref(null)
const reason = ref('')
const note = ref('')

const presets = computed(() => (tm('review.detail.presets') || []).map((preset) => (typeof preset === 'string' ? preset : rt(preset))))
const dismissReason = computed(() => [reason.value, note.value.trim()].filter(Boolean).join(' — ').trim())
const places = computed(() => placesOf(props.finding))
const tone = computed(() => ({
  blocking: { text: 'text-red-700', tag: 'finding-tag--blocking' },
  note: { text: 'text-ink-600', tag: 'finding-tag--note' },
}[props.finding.severity] || { text: 'text-amber-800', tag: 'finding-tag--review' }))

function startDismiss() {
  reason.value = ''
  note.value = ''
  dismissing.value = true
}

/** A radio group moves with the arrow keys (and only there: they do not step findings). */
function onRadioKey(event) {
  const keys = { ArrowDown: 1, ArrowRight: -1, ArrowUp: -1, ArrowLeft: 1 }
  if (!(event.key in keys)) return
  event.preventDefault()
  event.stopPropagation()
  const list = presets.value
  const rtl = getComputedStyle(radios.value).direction === 'rtl'
  let delta = keys[event.key]
  if (!rtl && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) delta = -delta
  const at = Math.max(0, list.indexOf(reason.value))
  reason.value = list[(at + delta + list.length) % list.length]
  nextTick(() => radios.value?.querySelector('[aria-checked="true"]')?.focus())
}

function submitDismiss() {
  if (dismissReason.value.length < 2) return
  emit('dismiss', { finding: props.finding, reason: dismissReason.value })
}

watch(() => props.finding.id, () => { dismissing.value = false })
watch(() => props.finding.status, (status) => { if (status === 'dismissed') dismissing.value = false })
</script>

<style scoped>
.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: var(--radius-full);
  background: var(--color-ink-50);
  padding: 2px 10px;
  font-size: 0.75rem;
  line-height: 20px;
  color: var(--color-ink-700);
  box-shadow: inset 0 0 0 1px rgb(198 212 229 / 0.7);
}

.finding-tag {
  display: inline-flex;
  min-width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  border: 1.5px solid currentColor;
  border-radius: var(--radius-full);
  font-size: 0.75rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.finding-tag--blocking { color: var(--color-red-600); }
.finding-tag--note { color: var(--color-ink-600); }
.finding-tag--note.is-seen { background: var(--color-ink-500); border-color: var(--color-ink-500); }
.finding-tag--small { min-width: 18px; height: 18px; font-size: 0.75rem; }
.finding-tag--review { color: var(--color-amber-700); }

.finding-tag.is-seen {
  color: #fff;
}

.finding-tag--blocking.is-seen { background: var(--color-red-600); border-color: var(--color-red-600); }
.finding-tag--review.is-seen { background: var(--color-amber-700); border-color: var(--color-amber-700); }

.preset {
  min-height: 44px;
  border-radius: var(--radius-full);
  padding: 4px 12px;
  font-size: 0.8125rem;
  color: var(--color-ink-700);
  box-shadow: inset 0 0 0 1px rgb(198 212 229 / 0.9);
  transition: background-color 120ms ease-out, box-shadow 120ms ease-out, transform 120ms ease-out;
}

.preset:active {
  transform: scale(0.97);
}

.preset.is-on {
  background: var(--color-brand-50);
  color: var(--color-brand-700);
  box-shadow: inset 0 0 0 1.5px var(--color-brand-500);
}

.preset:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}
</style>
