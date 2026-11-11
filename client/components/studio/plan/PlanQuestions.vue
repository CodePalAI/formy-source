<template>
  <section
    v-if="questions.length"
    class="rounded-2xl border border-ink-200/80 bg-white p-4 sm:p-5"
    aria-labelledby="studio-questions-title"
    data-testid="studio-questions"
  >
    <h2 id="studio-questions-title" class="text-base font-semibold text-ink-900">{{ t('studio.plan.questions.title') }}</h2>

    <ul class="mt-3 flex flex-col gap-4">
      <li v-for="question in questions" :key="question.id" class="flex flex-col gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <!-- A choice is named by its group; a label here would pick its first option. -->
          <p
            v-if="isChoice(question)"
            :id="`studio-question-label-${question.id}`"
            class="text-sm font-medium text-ink-900"
            dir="auto"
          >
            {{ question.text }}
          </p>
          <label v-else :for="`studio-question-${question.id}`" class="text-sm font-medium text-ink-900" dir="auto">{{ question.text }}</label>
          <UBadge v-if="question.blocking" color="warning" variant="subtle" size="md">{{ t('studio.plan.questions.required') }}</UBadge>
        </div>

        <div
          v-if="isChoice(question)"
          class="flex flex-wrap gap-2"
          role="radiogroup"
          :aria-labelledby="`studio-question-label-${question.id}`"
        >
          <label
            v-for="option in question.options"
            :key="option.value"
            class="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm t-fast has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500"
            :class="answerOf(question) === option.value ? 'border-brand-500 bg-brand-50/60 text-brand-900' : 'border-ink-200 text-ink-800 hover:border-ink-300'"
          >
            <input
              type="radio"
              :name="`studio-question-${question.id}`"
              :value="option.value"
              :checked="answerOf(question) === option.value"
              :disabled="disabled"
              class="accent-brand-600"
              @change="emit('answer', question, option.value)"
            >
            {{ option.label }}
          </label>
        </div>

        <UInput
          v-else
          :id="`studio-question-${question.id}`"
          :model-value="drafts[question.id] ?? answerOf(question) ?? ''"
          :placeholder="question.default || t('studio.plan.questions.placeholder')"
          :disabled="disabled"
          class="max-w-md"
          :dir="fieldDir(drafts[question.id] ?? answerOf(question))"
          @update:model-value="draft(question, $event)"
          @blur="commit(question)"
          @keydown.enter.prevent="commit(question)"
        />

        <p v-if="question.default && !answers[question.id] && question.kind !== 'choice'" class="text-xs text-ink-500">
          {{ t('studio.plan.questions.default_hint', { value: question.default }) }}
        </p>
      </li>
    </ul>
  </section>
</template>

<script setup>
/**
 * What the plan could not answer from the request alone ("which WhatsApp
 * number?"). Free answers are saved when the field is left, not per keystroke.
 */
import { ref } from 'vue'
import { fieldDir } from '~/lib/studio/format'
import { questionAnswer } from '~/lib/studio/plan'

const props = defineProps({
  questions: { type: Array, default: () => [] },
  answers: { type: Object, default: () => ({}) },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['answer'])

const { t } = useI18n()

const drafts = ref({})

function isChoice(question) {
  return question.kind === 'choice' && question.options.length > 0
}

function answerOf(question) {
  return questionAnswer(question, props.answers)
}

function draft(question, value) {
  drafts.value = { ...drafts.value, [question.id]: value }
}

function commit(question) {
  const value = drafts.value[question.id]
  if (value === undefined) return
  const trimmed = String(value).trim()
  const next = { ...drafts.value }
  delete next[question.id]
  drafts.value = next
  if (trimmed !== String(answerOf(question) ?? '')) emit('answer', question, trimmed)
}
</script>
