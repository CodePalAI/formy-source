<template>
  <section
    class="my-templates-ai-cta rounded-xl border border-ink-200 bg-white p-4 sm:p-5"
    :aria-labelledby="headingId"
    data-testid="my-templates-ai-cta"
  >
    <div class="flex items-start gap-3">
      <span
        class="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center text-brand-700"
        aria-hidden="true"
      >
        <UIcon name="i-heroicons-sparkles" class="h-4 w-4" />
      </span>

      <div class="min-w-0 flex-1">
        <h2 :id="headingId" class="text-base font-semibold leading-6 text-ink-900">
          {{ title || t('templates_page.my_templates.ai.title') }}
        </h2>
        <p class="mt-0.5 max-w-2xl text-sm leading-6 text-ink-500">
          {{ t('templates_page.my_templates.ai.body') }}
        </p>

        <form class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center" @submit.prevent="submit">
          <label :for="fieldId" class="sr-only">
            {{ t('templates_page.my_templates.ai.title') }}
          </label>
          <input
            :id="fieldId"
            ref="promptInput"
            v-model="prompt"
            type="text"
            :dir="fieldDir(prompt)"
            :maxlength="maxLength"
            :placeholder="t('templates_page.my_templates.ai.placeholder')"
            class="min-h-11 w-full min-w-0 flex-1 rounded-lg border border-ink-200 bg-white px-3 text-[1rem] leading-6 text-ink-900 t-fast placeholder:text-ink-500 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 sm:text-sm"
            data-testid="my-templates-ai-prompt"
          >
          <UButton
            type="submit"
            color="primary"
            icon="i-heroicons-sparkles"
            :label="t('templates_page.my_templates.ai.submit')"
            class="min-h-11 justify-center sm:flex-shrink-0"
            data-testid="my-templates-ai-submit"
          />
        </form>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, useId, watch } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  // Text the reader already typed into the page search box. Carried in so the
  // dead end they just hit becomes the first line of the prompt.
  seed: { type: String, default: '' },
  title: { type: String, default: '' },
})

// Mirrors `CreateFormAiComposer`'s typed-prompt ceiling; anything longer would
// be clipped on arrival, which is worse than refusing the extra characters here.
const maxLength = 2000

const { t } = useI18n()
const router = useRouter()
const uid = useId()
const fieldId = `my-templates-ai-prompt-${uid}`
const headingId = `my-templates-ai-heading-${uid}`

const prompt = ref(props.seed || '')
const promptInput = ref(null)
// Once the reader edits the box it is theirs; the page search box stops
// overwriting it mid-sentence.
const isDirty = ref(false)

watch(() => props.seed, (next) => {
  if (isDirty.value) return
  prompt.value = next || ''
})

watch(prompt, (next) => {
  isDirty.value = Boolean(next.trim()) && next !== (props.seed || '')
})

function submit() {
  const value = prompt.value.trim().slice(0, maxLength)
  const query = { base: 'ai' }
  if (value) query.prompt = value

  router.push({ name: 'forms-create', query })
}

function focusPrompt() {
  promptInput.value?.focus()
}

defineExpose({ focusPrompt })
</script>
