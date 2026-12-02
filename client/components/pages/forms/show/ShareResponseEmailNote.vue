<template>
  <p
    v-if="state"
    class="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-emerald-900/90"
    data-testid="share-response-email-note"
    :data-state="state"
  >
    <UIcon
      :name="state === 'on' ? 'i-heroicons-envelope' : 'i-heroicons-bell-slash'"
      class="size-4 shrink-0 text-emerald-700"
      aria-hidden="true"
    />
    <span v-if="state === 'on'">
      {{ t('forms.share.response_email.on') }}
      <bdi dir="ltr">{{ userEmail }}</bdi>
    </span>
    <span v-else>{{ t('forms.share.response_email.off') }}</span>
    <NuxtLink
      :to="{ name: 'forms-slug-show-integrations', params: { slug: form.slug } }"
      class="inline-flex min-h-11 items-center font-medium text-emerald-800 underline underline-offset-2 hover:text-emerald-950 sm:min-h-0"
      data-testid="share-response-email-link"
    >
      {{ t(state === 'on' ? 'forms.share.response_email.change' : 'forms.share.response_email.turn_on') }}
    </NuxtLink>
  </p>
</template>

<script setup>
/**
 * One line under "the form is live": whether its owner hears about each new
 * response by email. New forms start with that email on (see the API's
 * DefaultOwnerNotification), so the line usually confirms it and says where
 * to change it; a form without one says how to turn it on.
 *
 * Silent until the integrations load, and for a member who cannot read them.
 */
import { useFormIntegrations } from '~/composables/query/forms/useFormIntegrations.js'

const props = defineProps({
  form: { type: Object, required: true },
})

const { t } = useI18n()
const { data: user } = useAuth().user()
const { data: integrations, isSuccess } = useFormIntegrations().list(
  computed(() => props.form?.id),
  { retry: false },
)

const userEmail = computed(() => String(user.value?.email || ''))

const recipients = value => String(value || '')
  .split(/[\s,;]+/)
  .map(token => token.trim().toLowerCase())
  .filter(Boolean)

const state = computed(() => {
  if (!isSuccess.value || !Array.isArray(integrations.value) || !userEmail.value) return null
  const email = userEmail.value.toLowerCase()
  const notifies = integrations.value.some(integration => integration?.integration_id === 'email'
    && integration?.status === 'active'
    && recipients(integration?.data?.send_to).includes(email))
  return notifies ? 'on' : 'off'
})
</script>
