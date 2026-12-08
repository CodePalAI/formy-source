<template>
  <!--
    Where a new form lands while it is still a draft, most often one made from
    a template the author has not changed yet. The author came to get a
    document filled or signed by someone else, so this offers that one act
    (publish, then send) and keeps editing a quiet second choice. Publishing
    always waits for the press; an unverified address is verified here by a
    short code, without leaving the page. A template whose [...] blanks are
    still in the form is not ready to send, so then editing leads.
  -->
  <section
    class="rounded-2xl border border-brand-200/80 bg-white px-4 pt-4 pb-5 shadow-sm sm:p-6"
    aria-labelledby="share-ready-title"
    data-testid="share-ready-to-send"
  >
    <ol
      class="flex flex-nowrap items-center gap-1.5 sm:gap-2"
      :aria-label="t('forms.share.ready.steps_label')"
      data-testid="share-ready-steps"
    >
      <li
        v-for="(step, index) in steps"
        :key="step.key"
        class="flex shrink-0 items-center gap-1 whitespace-nowrap sm:gap-1.5"
        :aria-current="step.state === 'current' ? 'step' : undefined"
        :data-state="step.state"
      >
        <span
          class="flex h-6 w-6 items-center justify-center rounded-full border"
          :class="markerClass[step.state]"
          aria-hidden="true"
        >
          <UIcon :name="step.icon" class="h-3.5 w-3.5" />
        </span>
        <span class="text-xs" :class="step.state === 'current' ? 'font-semibold text-ink-900' : 'text-ink-600'">
          {{ step.label }}
          <span class="sr-only">({{ t(`forms.share.ready.state_${step.state}`) }})</span>
        </span>
        <UIcon
          v-if="index < steps.length - 1"
          name="i-heroicons-chevron-left"
          class="h-3.5 w-3.5 text-ink-300 sm:ms-0.5 ltr:rotate-180"
          aria-hidden="true"
        />
      </li>
    </ol>

    <h2 id="share-ready-title" class="mt-3 text-xl font-semibold text-balance text-ink-900 sm:mt-4">
      {{ placeholder ? t('forms.share.ready.title_placeholders') : t('forms.share.ready.title') }}
    </h2>
    <p class="mt-1.5 max-w-prose text-sm leading-[1.375rem] text-pretty text-ink-600 sm:leading-6" data-testid="share-ready-body">
      {{ bodyText }}
    </p>

    <!-- The primary comes first in reading and focus order too. -->
    <div class="mt-4 flex flex-col gap-2 sm:mt-5 sm:flex-row sm:items-center">
      <UButton
        v-if="placeholder"
        v-bind="editButton"
        color="primary"
        @click="emit('edit')"
      />
      <UButton
        :color="placeholder ? 'neutral' : 'primary'"
        :variant="placeholder ? 'outline' : 'solid'"
        size="lg"
        icon="i-heroicons-paper-airplane"
        class="min-h-12 w-full justify-center sm:w-auto"
        :loading="publishing"
        :label="t('forms.share.ready.publish_cta')"
        data-testid="share-ready-publish"
        @click="emit('publish')"
      />
      <UButton
        v-if="!placeholder"
        v-bind="editButton"
        color="neutral"
        variant="ghost"
        @click="emit('edit')"
      />
    </div>

    <p
      v-if="hasSignature"
      class="mt-3 max-w-prose text-sm leading-6 text-pretty text-ink-600"
      data-testid="share-ready-own-part"
    >
      {{ t('forms.share.ready.own_part') }}
    </p>

    <p
      v-if="!verified"
      class="mt-3 flex items-start gap-1.5 text-xs leading-5 text-ink-600"
      data-testid="share-ready-verify-note"
    >
      <UIcon name="i-heroicons-envelope" class="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
      <span>{{ t('forms.share.ready.verify_note') }}</span>
    </p>
  </section>
</template>

<script setup>
import { placeholderExample } from "~/lib/forms/template-placeholders.js"

const props = defineProps({
  form: { type: Object, required: true },
  hasSignature: { type: Boolean, default: false },
  // The first [...] blank still in the form, as found by the page; null when none.
  placeholder: { type: String, default: null },
  verified: { type: Boolean, default: false },
  publishing: { type: Boolean, default: false },
})

const emit = defineEmits(['publish', 'edit'])
const { t } = useI18n()

const editButton = computed(() => ({
  size: 'lg',
  icon: 'i-heroicons-pencil-square',
  class: 'min-h-12 w-full justify-center sm:w-auto',
  to: { name: 'forms-slug-edit', params: { slug: props.form.slug } },
  label: t('forms.share.ready.edit_cta'),
  'data-testid': 'share-ready-edit',
}))

const bodyText = computed(() => {
  if (props.placeholder) return t('forms.share.ready.body_placeholders', { example: placeholderExample(props.placeholder) })
  return props.hasSignature ? t('forms.share.ready.body_signature') : t('forms.share.ready.body')
})

const steps = computed(() => [
  { key: 'saved', state: 'done', icon: 'i-heroicons-check', label: t('forms.share.ready.step_saved') },
  { key: 'publish', state: 'current', icon: 'i-heroicons-rocket-launch', label: t('forms.share.ready.step_publish') },
  { key: 'send', state: 'next', icon: 'i-heroicons-paper-airplane', label: t('forms.share.ready.step_send') },
])

// The same markers as the editor's publish verification step, so the path
// reads as one path wherever the author meets it.
const markerClass = {
  done: 'border-brand-200 bg-brand-50 text-brand-700',
  current: 'border-brand-600 bg-brand-600 text-white',
  next: 'border-ink-200 bg-white text-ink-400',
}
</script>
