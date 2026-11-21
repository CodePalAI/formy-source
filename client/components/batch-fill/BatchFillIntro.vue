<template>
  <section
    class="rounded-2xl border border-ink-100 bg-white px-5 py-6 sm:px-8 sm:py-8"
    aria-labelledby="batch-fill-intro-title"
    data-testid="batch-fill-intro"
  >
    <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-10">
      <div class="min-w-0">
        <h2
          id="batch-fill-intro-title"
          class="text-xl font-semibold text-balance text-ink-900"
        >
          {{ $t('batch_fill.intro.title') }}
        </h2>
        <p class="mt-2 max-w-prose text-[0.9375rem] leading-relaxed text-pretty text-ink-600">
          {{ $t('batch_fill.intro.lede') }}
        </p>

        <ol class="mt-6 flex flex-col gap-4">
          <li
            v-for="(step, index) in steps"
            :key="step.title"
            class="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3"
          >
            <span
              class="flex size-8 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold tabular-nums text-brand-700 ring-1 ring-inset ring-brand-100"
              aria-hidden="true"
            >{{ index + 1 }}</span>
            <div>
              <p class="text-sm font-semibold text-ink-900">
                {{ step.title }}
              </p>
              <p class="mt-0.5 text-sm text-ink-600">
                {{ step.body }}
              </p>
            </div>
          </li>
        </ol>
      </div>

      <div class="min-w-0">
        <label
          for="batch-fill-intro-paste"
          class="mb-1.5 block text-sm font-semibold text-ink-900"
        >{{ $t('batch_fill.intro.paste_label') }}</label>
        <textarea
          id="batch-fill-intro-paste"
          v-model="text"
          rows="7"
          :dir="fieldDir(text)"
          class="batch-fill-intro-paste w-full rounded-xl border border-ink-200 bg-white p-3 text-sm text-ink-900 placeholder:text-ink-400"
          :placeholder="placeholder"
          :disabled="locked"
          data-testid="batch-fill-intro-paste"
          @paste="onPaste"
        />
        <p class="mt-1.5 text-xs text-ink-500">
          {{ $t('batch_fill.intro.columns_hint', { columns: columnNames }) }}
        </p>

        <div class="mt-4 flex flex-wrap items-center gap-2">
          <UButton
            color="primary"
            size="lg"
            class="batch-fill-press"
            :disabled="locked || !text.trim()"
            :label="$t('batch_fill.intro.continue')"
            data-testid="batch-fill-intro-continue"
            @click="$emit('paste', text)"
          />
          <UButton
            color="neutral"
            variant="outline"
            size="lg"
            class="batch-fill-press"
            icon="i-heroicons-document-text"
            :disabled="locked"
            :label="$t('batch_fill.intro.csv')"
            @click="$emit('import', 'csv')"
          />
          <UButton
            color="neutral"
            variant="outline"
            size="lg"
            class="batch-fill-press"
            icon="i-heroicons-user-group"
            :disabled="locked"
            :label="$t('batch_fill.intro.contacts')"
            @click="$emit('import', 'contacts')"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="lg"
            class="batch-fill-press"
            icon="i-heroicons-pencil-square"
            :disabled="locked"
            :label="$t('batch_fill.intro.manual')"
            @click="$emit('manual')"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

/**
 * The tab before there is a list: what batch fill does, in the three steps it
 * takes, beside a paste box that is ready for the roster. Pasting is the main
 * path, so it is the one thing on the page that needs no click to find.
 */
const props = defineProps({
  columns: { type: Array, default: () => [] },
  locked: { type: Boolean, default: false },
})

const emit = defineEmits(['paste', 'import', 'manual'])

const { t } = useI18n()
const text = ref('')

const steps = computed(() => [
  { title: t('batch_fill.intro.step1_title'), body: t('batch_fill.intro.step1_body') },
  { title: t('batch_fill.intro.step2_title'), body: t('batch_fill.intro.step2_body') },
  { title: t('batch_fill.intro.step3_title'), body: t('batch_fill.intro.step3_body') },
])

const columnNames = computed(() => props.columns.slice(0, 4).map(field => field.name).join(' · '))

/**
 * An example shaped like this form's own columns, tab-separated like a paste
 * from a spreadsheet, with made-up values of each column's kind.
 */
const SAMPLES = {
  text: [t('batch_fill.intro.sample_name_1'), t('batch_fill.intro.sample_name_2')],
  number: ['350', '1,450'],
  email: ['dana@example.com', 'yossi@example.com'],
  phone_number: ['050-1234567', '052-7654321'],
}

const placeholder = computed(() => {
  const columns = props.columns.slice(0, 4)
  if (!columns.length) return t('batch_fill.intro.placeholder_empty')
  const header = columns.map(field => field.name).join('\t')
  // Names go in the first text column only; a second text column (an
  // apartment, a class) reads more naturally as a short number.
  const firstText = columns.findIndex(field => field.type === 'text')
  const rows = [0, 1].map(index => columns
    .map((field, position) => {
      if (field.type === 'text' && position !== firstText) return String(index === 0 ? 7 : 12)
      return (SAMPLES[field.type] ?? ['7', '12'])[index]
    })
    .join('\t'))
  return [header, ...rows].join('\n')
})

function onPaste() {
  // Straight to the preview: a paste is the whole of the owner's intent.
  setTimeout(() => {
    if (text.value.trim()) emit('paste', text.value)
  }, 0)
}
</script>
