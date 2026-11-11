<template>
  <USlideover
    :open="open"
    :title="rule ? t('admin.backoffice.whatsapp.drawer.edit_title') : t('admin.backoffice.whatsapp.drawer.new_title')"
    :description="t('admin.backoffice.whatsapp.drawer.description')"
    :side="isRtl ? 'left' : 'right'"
    :ui="{ content: 'w-full sm:max-w-3xl', body: 'p-4 sm:p-5' }"
    @update:open="$emit('update:open', $event)"
  >
    <template #body>
      <form
        :id="formId"
        class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]"
        novalidate
        @submit.prevent="submit"
      >
        <div class="flex min-w-0 flex-col gap-4">
          <UFormField
            :label="t('admin.backoffice.whatsapp.drawer.intent')"
            :error="fieldError('intent')"
            required
          >
            <USelect
              v-model="draft.intent"
              class="w-full"
              :items="intentOptions"
              :disabled="isDefault"
              data-testid="whatsapp-rule-intent"
            />
          </UFormField>

          <UFormField
            v-if="draft.intent === 'template'"
            :label="t('admin.backoffice.whatsapp.drawer.template_slug')"
            :description="t('admin.backoffice.whatsapp.drawer.template_slug_hint')"
            :error="fieldError('template_slug')"
          >
            <UInput
              v-model="draft.template_slug"
              class="w-full"
              dir="ltr"
              autocomplete="off"
              placeholder="health-declaration-form-template"
              data-testid="whatsapp-rule-slug"
            />
          </UFormField>

          <UFormField
            :label="t('admin.backoffice.whatsapp.drawer.topic')"
            :description="t('admin.backoffice.whatsapp.drawer.topic_hint')"
            :error="fieldError('topic') || topicMessage || undefined"
            :hint="`${draft.topic.length}/${TOPIC_MAX}`"
            required
          >
            <UInput
              v-model="draft.topic"
              :dir="fieldDir(draft.topic)"
              class="w-full"
              :maxlength="TOPIC_MAX"
              data-testid="whatsapp-rule-topic"
            />
          </UFormField>

          <UFormField
            :label="t('admin.backoffice.whatsapp.drawer.video')"
            :description="t('admin.backoffice.whatsapp.drawer.video_hint')"
            :error="fieldError('video_url')"
            required
          >
            <div class="flex gap-2">
              <UInput
                v-model="draft.video_url"
                class="min-w-0 flex-1"
                dir="ltr"
                autocomplete="off"
                placeholder="/video/how-to/clip.mp4"
                data-testid="whatsapp-rule-video"
              />
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                icon="i-heroicons-signal"
                :loading="checking"
                :disabled="!draft.video_url"
                data-testid="whatsapp-rule-video-check"
                @click="$emit('check-video', draft.video_url)"
              >
                {{ t('admin.backoffice.whatsapp.drawer.check') }}
              </UButton>
            </div>
          </UFormField>

          <div
            v-if="videoCheck || duration"
            class="rounded-lg border p-3 text-sm"
            :class="videoCheck && !videoCheck.ok
              ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              : 'border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800/60 dark:text-neutral-200'"
            role="status"
            data-testid="whatsapp-rule-video-result"
          >
            <p v-if="videoCheck && !videoCheck.ok">
              {{ t(`admin.backoffice.whatsapp.drawer.video_problem.${videoProblemKey}`) }}
            </p>
            <p
              v-else
              class="tabular-nums"
            >
              {{ t('admin.backoffice.whatsapp.drawer.video_ok') }}
              <span v-if="videoCheck?.bytes"> · {{ formatBytes(videoCheck.bytes) }}</span>
              <span v-if="duration"> · {{ formatDuration(duration) }}</span>
            </p>
            <p
              v-if="duration > VIDEO_LONG_SECONDS"
              class="mt-1 text-amber-800 dark:text-amber-200"
            >
              {{ t('admin.backoffice.whatsapp.drawer.video_long', { seconds: VIDEO_LONG_SECONDS }) }}
            </p>
          </div>

          <UFormField
            :label="t('admin.backoffice.whatsapp.drawer.poster')"
            :error="fieldError('poster_url')"
          >
            <UInput
              v-model="draft.poster_url"
              class="w-full"
              dir="ltr"
              autocomplete="off"
              placeholder="/video/how-to/clip.jpg"
            />
          </UFormField>

          <UFormField
            :label="t('admin.backoffice.whatsapp.drawer.continue')"
            :description="t('admin.backoffice.whatsapp.drawer.continue_hint')"
            :error="fieldError('continue_path')"
            required
          >
            <UInput
              v-model="draft.continue_path"
              class="w-full"
              dir="ltr"
              autocomplete="off"
              placeholder="forms/create?template={template}"
              data-testid="whatsapp-rule-continue"
            />
          </UFormField>

          <USwitch
            v-model="draft.enabled"
            :disabled="isDefault"
            :label="isDefault ? t('admin.backoffice.whatsapp.rules.always_on') : t('admin.backoffice.whatsapp.rules.enabled')"
          />

          <p
            v-if="formError"
            class="text-sm text-rose-700 dark:text-rose-300"
            role="alert"
          >
            {{ formError }}
          </p>
        </div>

        <div class="min-w-0">
          <WhatsappMessagePreview
            :first-name="t('admin.backoffice.whatsapp.drawer.sample_name')"
            :topic="draft.topic"
            :video-url="absolute(draft.video_url)"
            :poster-url="absolute(draft.poster_url)"
            :continue-url="continuePreview(draft.continue_path, draft.template_slug || null)"
          />
          <video
            v-if="absolute(draft.video_url)"
            :key="absolute(draft.video_url)"
            class="hidden"
            :src="absolute(draft.video_url)"
            preload="metadata"
            muted
            aria-hidden="true"
            @loadedmetadata="duration = $event.target.duration"
          />
        </div>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <UButton
          v-if="rule && !isDefault"
          color="error"
          variant="ghost"
          size="sm"
          icon="i-heroicons-trash"
          :loading="removing"
          data-testid="whatsapp-rule-delete"
          @click="$emit('remove', rule)"
        >
          {{ t('admin.backoffice.whatsapp.drawer.delete') }}
        </UButton>
        <span v-else />
        <div class="flex gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="$emit('update:open', false)"
          >
            {{ t('admin.backoffice.whatsapp.cancel') }}
          </UButton>
          <UButton
            type="submit"
            :form="formId"
            color="primary"
            :loading="saving"
            :disabled="!!topicMessage || !draft.video_url || !draft.continue_path"
            data-testid="whatsapp-rule-save"
          >
            {{ t('admin.backoffice.whatsapp.drawer.save') }}
          </UButton>
        </div>
      </div>
    </template>
  </USlideover>
</template>

<script setup>
import { computed, reactive, ref, useId, watch } from 'vue'
import WhatsappMessagePreview from '~/components/messaging/WhatsappMessagePreview.vue'
import { fieldDir } from '~/lib/bidi.js'
import {
  RULE_INTENTS,
  TOPIC_MAX,
  VIDEO_LONG_SECONDS,
  continuePreview,
  formatBytes,
  formatDuration,
  topicProblem,
} from '~/lib/backoffice/whatsapp-welcome.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  rule: { type: Object, default: null },
  saving: { type: Boolean, default: false },
  removing: { type: Boolean, default: false },
  checking: { type: Boolean, default: false },
  videoCheck: { type: Object, default: null },
  errors: { type: Object, default: () => ({}) },
  formError: { type: String, default: '' },
})

const emit = defineEmits(['update:open', 'save', 'remove', 'check-video'])

const { t } = useI18n()
const { isRtl } = useAppDirection()
const formId = useId()
const duration = ref(0)
// An empty sentence is only called out once saving is tried, not on open.
const attempted = ref(false)

const draft = reactive({
  intent: 'signing',
  template_slug: '',
  topic: '',
  video_url: '',
  poster_url: '',
  continue_path: 'forms/create',
  enabled: true,
})

const isDefault = computed(() => props.rule?.is_default === true)

watch(() => [props.open, props.rule], ([open, rule]) => {
  if (!open) return
  duration.value = 0
  attempted.value = false
  Object.assign(draft, {
    intent: rule?.intent ?? 'signing',
    template_slug: rule?.template_slug ?? '',
    topic: rule?.topic ?? '',
    video_url: rule?.video_url ?? '',
    poster_url: rule?.poster_url ?? '',
    continue_path: rule?.continue_path ?? 'forms/create',
    enabled: rule?.enabled ?? true,
  })
}, { immediate: true })

watch(() => draft.video_url, () => { duration.value = 0 })

const intentOptions = computed(() => (isDefault.value ? ['default'] : RULE_INTENTS).map((value) => ({
  value,
  label: t(`admin.backoffice.whatsapp.intent.${value}`),
})))

const topicMessage = computed(() => {
  const problem = topicProblem(draft.topic)
  return problem && (draft.topic.length || attempted.value) ? t(`admin.backoffice.whatsapp.drawer.topic_problem.${problem}`) : ''
})

const videoProblemKey = computed(() => {
  const reason = props.videoCheck?.reason || 'unreachable'
  return reason.startsWith('http_') ? 'http' : reason
})

function absolute(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (text.startsWith('/') && !text.startsWith('//') && import.meta.client) {
    return `${window.location.origin}${text}`
  }
  return text
}

function fieldError(field) {
  const messages = props.errors?.[field]
  return Array.isArray(messages) ? messages[0] : messages || undefined
}

function submit() {
  attempted.value = true
  if (topicProblem(draft.topic)) return
  const payload = {
    topic: draft.topic.trim(),
    video_url: draft.video_url.trim(),
    poster_url: draft.poster_url.trim() || null,
    continue_path: draft.continue_path.trim(),
    enabled: draft.enabled,
  }
  if (!isDefault.value) {
    payload.intent = draft.intent
    payload.template_slug = draft.intent === 'template' && draft.template_slug.trim() ? draft.template_slug.trim() : null
  }
  emit('save', payload)
}
</script>
