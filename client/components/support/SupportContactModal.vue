<template>
  <ModalDialog
    v-model:open="state.open"
    class="ph-no-capture"
    :content="{ 'data-clarity-mask': true, 'data-sentry-mask': true }"
    :title="t('support.title')"
    :description="t('support.description')"
    :close="{ 'aria-label': t('support.close') }"
    :ui="{ content: 'w-[calc(100vw-2rem)] max-w-lg max-h-[calc(100dvh-2rem)]', body: 'p-5 sm:p-6' }"
    @after:enter="focusInput"
    @after:leave="restoreFocus"
  >
    <template #body>
      <div
        v-if="state.receipt"
        ref="receiptElement"
        role="status"
        tabindex="-1"
        class="space-y-4 text-center focus:outline-none"
        data-testid="support-success"
      >
        <Icon name="i-heroicons-check-circle" class="mx-auto size-10 text-green-700" aria-hidden="true" />
        <h3 class="text-lg font-semibold text-ink-900">{{ t('support.success_title') }}</h3>
        <p class="text-sm leading-6 text-ink-600">
          {{ t('support.success_body') }}
          <bdi class="font-medium text-ink-900">{{ state.sentEmail }}</bdi>
        </p>
        <p class="text-xs leading-6 text-ink-500">
          {{ t('support.reference') }}
          <bdi class="block select-all font-mono">{{ state.receipt }}</bdi>
        </p>
        <UButton block class="min-h-11" @click="state.open = false">{{ t('support.done') }}</UButton>
        <UButton color="neutral" variant="ghost" class="min-h-11" @click="startAnother">
          {{ t('support.send_another') }}
        </UButton>
      </div>

      <VForm
        v-else
        ref="formElement"
        :form="form"
        size="md"
        method="post"
        novalidate
        :aria-busy="state.busy"
        data-testid="support-form"
        @submit.prevent="submit"
      >
        <fieldset :disabled="locked" class="min-w-0 space-y-4">
          <AccessibleField
            id="support-email"
            name="email"
            :label="t('support.email')"
            :help="t('support.email_hint')"
            native-type="email"
            autocomplete="email"
            inputmode="email"
            dir="ltr"
            :spellcheck="false"
            :max-char-limit="190"
            :disabled="locked"
            :required="true"
          />
          <SelectInput
            id="support-topic"
            name="topic"
            :label="t('support.topic')"
            :options="topicOptions"
            :clearable="false"
            :searchable="false"
            :disabled="locked"
          />
          <TextAreaInput
            id="support-message"
            name="message"
            :label="t('support.message')"
            :placeholder="t('support.message_placeholder')"
            :help="t('support.message_hint')"
            :max-char-limit="5000"
            :show-char-limit="true"
            :disabled="locked"
            :required="true"
            :ui="{ slots: { input: 'min-h-28 resize-y' } }"
            @input-filled="submit"
          />
          <CheckboxInput
            v-if="form.page"
            id="support-context"
            name="includeContext"
            :label="t('support.context')"
            :help="t('support.context_hint')"
            :disabled="locked"
          />
          <div hidden aria-hidden="true">
            <label for="support-website">Website</label>
            <input id="support-website" v-model="form.website" name="website" tabindex="-1" autocomplete="off">
          </div>
        </fieldset>

        <p v-if="state.error" role="alert" class="mt-4 text-sm leading-6 text-red-700">
          {{ state.error }}
        </p>
        <p v-if="state.pending && !state.busy" class="mt-2 text-xs leading-5 text-ink-600">
          {{ t('support.retry_hint') }}
        </p>

        <UButton type="submit" block class="mt-5 min-h-11" :loading="state.busy">
          {{ t(state.pending && !state.busy ? 'support.retry' : 'support.send') }}
        </UButton>
        <p class="mt-3 text-xs leading-5 text-ink-500">
          {{ t('support.draft_hint') }}
          <NuxtLink to="/privacy-policy" target="_blank" class="underline underline-offset-2">
            {{ t('support.privacy') }}
          </NuxtLink>
        </p>
      </VForm>

      <div class="mt-6 border-t border-ink-100 pt-4">
        <p class="text-xs font-medium text-ink-600">{{ t('support.alternatives') }}</p>
        <div class="mt-2 flex flex-wrap items-center gap-2">
          <a
            :href="emailHref"
            class="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            <Icon name="i-heroicons-envelope" class="size-4" aria-hidden="true" />
            <bdi>{{ emailAddress }}</bdi>
          </a>
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-heroicons-clipboard-document"
            class="min-h-11"
            :aria-label="t('support.copy_email')"
            @click="copyEmail"
          />
          <a
            :href="opnformConfig.links.whatsapp"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            <Icon name="i-lucide-message-circle" class="size-4" aria-hidden="true" />
            WhatsApp
          </a>
        </div>
        <p v-if="copyStatus" role="status" class="mt-1 text-xs text-ink-600">{{ copyStatus }}</p>
      </div>
    </template>
  </ModalDialog>
</template>

<script setup>
import { useClipboard } from '@vueuse/core'
import AccessibleField from '~/components/accessibility/AccessibleField.vue'
import ModalDialog from '~/components/accessibility/ModalDialog.vue'
import { useSupportContact } from '~/composables/query/useSupportContact.js'
import { initialSupportState, supportMailto, SUPPORT_RETRY_WINDOW_MS, SUPPORT_TOPICS } from '~/lib/support.js'
import opnformConfig from '~/opnform.config.js'

const { t } = useI18n()
const { state, restoreFocus } = useSupport()
const { create } = useSupportContact()
const mutation = create()
const form = useForm(state.value.draft)
const formElement = ref(null)
const receiptElement = ref(null)
const copyStatus = ref('')
const { copy } = useClipboard({ legacy: true })
const locked = computed(() => state.value.busy || !!state.value.pending)
const topicOptions = computed(() => SUPPORT_TOPICS.map(value => ({ name: t(`support.topics.${value}`), value })))
const emailMailbox = computed(() => form.topic === 'sales' ? opnformConfig.links.sales_email : opnformConfig.links.support_email)
const emailAddress = computed(() => emailMailbox.value.replace(/^mailto:/, ''))
const emailHref = computed(() => supportMailto(emailMailbox.value, t(`support.topics.${form.topic}`), form.message))

// Plain shared snapshots survive modal/route unmounts without storing messages on disk.
watch(() => state.value.draft, draft => form.fill({ ...draft }))
watch(() => form.data(), draft => Object.assign(state.value.draft, draft), { deep: true, flush: 'sync' })
watch(() => state.value.errors, errors => form.errors.set(errors), { immediate: true })

function focusInput() {
  const selector = state.value.receipt ? '[data-testid="support-success"]' : (form.email ? '#support-message' : '#support-email')
  if (state.value.receipt) receiptElement.value?.focus()
  else formElement.value?.$el?.querySelector(selector)?.focus()
}

function focusInvalid() {
  nextTick(() => formElement.value?.$el?.querySelector('[aria-invalid="true"]')?.focus())
}

function copyEmail() {
  copy(emailAddress.value)
    .then(() => { copyStatus.value = t('support.email_copied') })
    .catch(() => { copyStatus.value = t('support.copy_failed') })
}

function validate() {
  const errors = {}
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) || form.email.trim().length > 190) {
    errors.email = [t('support.invalid_email')]
  }
  if (form.message.trim().length < 5 || form.message.trim().length > 5000) {
    errors.message = [t('support.invalid_message')]
  }
  if (!SUPPORT_TOPICS.includes(form.topic)) errors.topic = [t('support.invalid_topic')]
  state.value.errors = errors
  if (Object.keys(errors).length === 0) return true
  state.value.error = t('support.validation_error')
  focusInvalid()
  return false
}

function submit() {
  const current = state.value
  if (current.busy || current.receipt) return
  current.error = ''
  if (current.pending && Date.now() - current.pending.startedAt >= SUPPORT_RETRY_WINDOW_MS) {
    current.error = t('support.retry_expired')
    return
  }
  if (!current.pending && !validate()) return
  const draft = { ...form.data() }
  current.busy = true

  return Promise.resolve().then(() => {
    if (state.value !== current) return
    if (!current.pending) {
      current.pending = {
        startedAt: Date.now(),
        uncertain: false,
        body: {
          request_id: crypto.randomUUID(),
          email: draft.email.trim(),
          name: draft.name.trim(),
          topic: draft.topic,
          message: draft.message.trim(),
          page: draft.includeContext ? draft.page : '',
          website: draft.website,
        },
      }
    }
    return mutation.mutateAsync(current.pending.body)
  }).then((response) => {
    if (state.value !== current) return
    if (typeof response?.reference !== 'string' || !/^[0-9a-f-]{36}$/i.test(response.reference)) {
      throw new Error('Support acceptance was not confirmed.')
    }
    current.receipt = response.reference
    current.sentEmail = current.pending.body.email
    current.pending = null
    current.draft = { ...current.draft, message: '', website: '' }
    nextTick(() => receiptElement.value?.focus())
  }).catch((error) => {
    if (state.value !== current) return
    const status = error?.response?.status || error?.statusCode
    const data = error?.response?._data || error?.data || {}
    const uncertain = current.pending?.uncertain
    if (status === 422 && !uncertain && data.errors && typeof data.errors === 'object') {
      current.pending = null
      current.errors = data.errors
      current.error = t('support.validation_error')
      focusInvalid()
    } else if (status === 429) {
      if (!uncertain) current.pending = null
      current.error = t('support.rate_limited')
    } else if (data.code === 'support_unavailable' && !uncertain) {
      current.pending = null
      current.error = t('support.unavailable')
    } else {
      current.error = t('support.uncertain')
      if (current.pending) current.pending.uncertain = true
    }
  }).finally(() => {
    current.busy = false
  })
}

function startAnother() {
  const draft = { ...initialSupportState().draft, email: state.value.sentEmail, name: form.name, page: form.page }
  state.value = { ...initialSupportState(), open: true, draft }
  nextTick(focusInput)
}
</script>
