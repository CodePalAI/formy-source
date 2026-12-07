<template>
  <div
    :dir="direction"
    class="auth-shell min-h-screen px-4 py-8 sm:py-12 ph-no-capture sentry-block"
    data-journey-private
  >
    <div class="mx-auto max-w-3xl">
      <header class="mb-6">
        <p class="text-sm font-medium text-brand-700">{{ t('mcp.first_party') }}</p>
        <h1 ref="heading" tabindex="-1" class="mt-2 text-2xl font-semibold tracking-tight text-ink-950 focus:outline-none">
          {{ t('mcp.consent_title') }}
        </h1>
        <p class="mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.consent_intro') }}</p>
      </header>

      <McpErrorNotice v-if="flow.error.value" :error="flow.error.value" />
      <p v-else-if="flow.continuing.value" role="status" class="auth-card p-6 text-sm leading-relaxed text-ink-700">{{ t('mcp.returning_to_client') }}</p>
      <div v-else-if="!flow.ready.value" class="auth-card p-6" role="status">{{ t('mcp.loading') }}</div>
      <section v-else-if="!flow.consent.value" class="auth-card p-5 sm:p-7">
        <h2 class="text-base font-semibold text-ink-950">{{ t('mcp.confirm_account') }}</h2>
        <p class="mt-3 text-sm text-ink-700">
          {{ t('mcp.acting_as') }} <bdi class="font-medium">{{ flow.session.actor.user.value?.name }}</bdi>
          <span class="text-ink-500">(#{{ flow.session.actor.user.value?.id }})</span>
        </p>
        <p class="mt-3 text-sm leading-relaxed text-ink-600">{{ t('mcp.account_confirmation_help') }}</p>
        <UButton
          class="mt-5 min-h-11"
          :loading="flow.pending.value"
          :disabled="flow.pending.value || !flow.session.available.value"
          :label="t('mcp.review_request')"
          @click="flow.bind"
        />
      </section>

      <template v-else>
        <div class="auth-card space-y-6 p-5 sm:p-7">
          <section class="flex flex-wrap items-start gap-3" :aria-label="t('mcp.client_identity')">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700" aria-hidden="true">
              <Icon name="i-heroicons-puzzle-piece" class="size-6" />
            </span>
            <div class="min-w-0 flex-1">
              <h2 class="break-words text-lg font-semibold text-ink-950"><bdi>{{ flow.consent.value.client.name }}</bdi></h2>
              <p class="mt-1 text-sm leading-relaxed text-ink-700">{{ t('mcp.simple.lead', { name: clientName }) }}</p>
              <p class="mt-1 text-xs text-ink-500">{{ t('mcp.unverified_client') }}</p>
              <p class="mt-2 text-sm text-ink-700">
                {{ t('mcp.acting_as') }}: <bdi class="font-medium text-ink-950">{{ flow.consent.value.actor.name }}</bdi>
              </p>
            </div>
          </section>

          <McpSimpleConsent
            v-if="simpleAvailable"
            v-show="mode === 'simple'"
            v-model="simpleAuthority"
            :grants="flow.consent.value.requested_grants"
            :session="flow.session"
            :client-name="flow.consent.value.client.name"
            :disabled="flow.pending.value"
          />

          <section v-if="simpleAvailable" class="border-t border-ink-100 pt-4">
            <UButton
              color="neutral"
              variant="ghost"
              class="min-h-11"
              :trailing-icon="mode === 'advanced' ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
              :aria-expanded="mode === 'advanced' ? 'true' : 'false'"
              :aria-controls="mode === 'advanced' ? advancedId : undefined"
              :disabled="flow.pending.value"
              data-testid="mcp-consent-advanced-toggle"
              @click="toggleAdvanced"
            >
              {{ t('mcp.simple.advanced') }}
            </UButton>
            <p v-if="mode !== 'advanced'" class="mt-1 text-sm text-ink-600">{{ t('mcp.simple.advanced_help') }}</p>
          </section>

          <div v-if="mode === 'advanced'" :id="advancedId" class="space-y-6" data-testid="mcp-consent-advanced">
            <div class="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-950">
              <p class="font-semibold">{{ t('mcp.not_operation_approval') }}</p>
              <p class="mt-1">{{ t('mcp.not_operation_approval_help') }}</p>
            </div>
            <template v-if="!reviewing">
              <McpAuthorityEditor
                v-model="authority"
                :grants="flow.consent.value.requested_grants"
                :session="flow.session"
                :disabled="flow.pending.value"
              />
              <section class="border-t border-ink-100 pt-5">
                <h2 class="text-sm font-semibold text-ink-950">{{ t('mcp.connection_choice') }}</h2>
                <p class="mt-1 text-sm text-ink-600">{{ t('mcp.new_connection_help') }}</p>
                <UButton
                  v-if="!showReplacement"
                  class="mt-2 min-h-11"
                  color="neutral"
                  variant="link"
                  :label="t('mcp.choose_replacement')"
                  :disabled="flow.pending.value"
                  @click="showReplacement = true"
                />
                <div v-else class="mt-3">
                  <p v-if="replacementQuery.isPending.value" role="status" class="text-sm text-ink-600">{{ t('mcp.loading') }}</p>
                  <McpErrorNotice
                    v-else-if="replacementQuery.isError.value"
                    :error="replacementQuery.error.value"
                    retry
                    @retry="replacementQuery.refetch()"
                  />
                  <template v-else>
                    <URadioGroup
                      :model-value="replacement?.id || 'new'"
                      :items="replacementOptions"
                      :disabled="flow.pending.value"
                      :aria-label="t('mcp.connection_choice')"
                      @update:model-value="chooseReplacement"
                    />
                    <p v-if="!eligibleReplacements.length" class="mt-2 text-sm text-ink-600">{{ t('mcp.no_matching_connections') }}</p>
                    <div v-if="replacementPage > 1 || replacementQuery.data.value?.has_more" class="mt-3 flex gap-3">
                      <UButton color="neutral" variant="outline" class="min-h-11" :disabled="replacementPage === 1 || flow.pending.value" :label="t('mcp.previous')" @click="replacementPage--" />
                      <UButton color="neutral" variant="outline" class="min-h-11" :disabled="!replacementQuery.data.value?.has_more || flow.pending.value" :label="t('mcp.next')" @click="replacementPage++" />
                    </div>
                  </template>
                </div>
                <p v-if="replacement" class="mt-3 text-sm text-amber-900">{{ t('mcp.replacement_warning') }} <bdi dir="ltr">{{ replacement.id }}</bdi></p>
              </section>
            </template>

            <section v-else :aria-label="t('mcp.review_access')">
              <h2 class="mb-4 text-lg font-semibold text-ink-950">{{ t('mcp.review_access') }}</h2>
              <McpAuthoritySummary :authority="authority" />
              <p v-if="replacement" class="mt-4 text-sm text-amber-900">{{ t('mcp.replacement_warning') }} <bdi dir="ltr">{{ replacement.id }}</bdi></p>
              <p class="mt-4 text-sm leading-relaxed text-ink-600">{{ t('mcp.disconnect_effect') }}</p>
              <CheckboxInput
                v-model="confirmed"
                name="mcp-consent-confirmation"
                :label="t('mcp.confirm_exact_access')"
                :disabled="flow.pending.value"
                wrapper-class="mb-0 mt-4 min-h-11"
              />
            </section>
          </div>

          <footer class="flex flex-col gap-3 border-t border-ink-100 pt-5 sm:flex-row sm:flex-wrap">
            <UButton
              v-if="mode === 'simple'"
              class="min-h-11 justify-center"
              :loading="flow.pending.value && deciding === 'approve'"
              :disabled="!simpleAuthority || flow.pending.value"
              :label="t('mcp.approve_connection')"
              data-testid="mcp-consent-approve"
              @click="decide('approve')"
            />
            <template v-else>
              <UButton
                v-if="!reviewing"
                class="min-h-11 justify-center"
                :disabled="flow.pending.value"
                :label="t('mcp.review_access')"
                @click="review"
              />
              <UButton
                v-else
                class="min-h-11 justify-center"
                :loading="flow.pending.value && deciding === 'approve'"
                :disabled="!confirmed || flow.pending.value"
                :label="t('mcp.approve_connection')"
                data-testid="mcp-consent-approve"
                @click="decide('approve')"
              />
              <UButton
                v-if="reviewing"
                class="min-h-11 justify-center"
                color="neutral"
                variant="outline"
                :disabled="flow.pending.value"
                :label="t('mcp.edit_selection')"
                @click="reviewing = false; confirmed = false"
              />
            </template>
            <UButton
              class="min-h-11 justify-center sm:ms-auto"
              color="neutral"
              variant="outline"
              :disabled="flow.pending.value"
              :loading="flow.pending.value && deciding === 'deny'"
              :label="t('mcp.deny')"
              @click="decide('deny')"
            />
          </footer>

          <details class="group border-t border-ink-100 pt-2 text-sm">
            <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 font-medium text-ink-700 hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
              <Icon name="i-heroicons-chevron-down" class="size-4 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              {{ t('mcp.simple.details') }}
            </summary>
            <div class="space-y-5 pb-2 pt-2">
              <McpClientIdentity
                :client="flow.consent.value.client"
                :actor="flow.consent.value.actor"
                :resource="flow.consent.value.resource"
                :callback="flow.consent.value.redirect_uri"
              />
              <p class="text-ink-600">
                {{ t('mcp.request_expires') }}
                <time :datetime="flow.consent.value.expires_at"><bdi>{{ formatTime(flow.consent.value.expires_at) }}</bdi></time>
              </p>
              <section v-if="mode === 'simple' && simpleAuthority">
                <h3 class="mb-3 font-semibold text-ink-950">{{ t('mcp.simple.exact_access') }}</h3>
                <McpAuthoritySummary :authority="simpleAuthority" />
              </section>
            </div>
          </details>
        </div>
      </template>
      <div class="mt-5 flex flex-wrap gap-5 text-sm">
        <a href="/settings/mcp" class="inline-flex min-h-11 items-center font-medium text-brand-700 underline underline-offset-4">{{ t('mcp.manage_connections') }}</a>
        <a href="/home" class="inline-flex min-h-11 items-center text-ink-600 underline underline-offset-4">{{ t('mcp.back_home') }}</a>
      </div>
      <p class="mt-2 text-xs leading-relaxed text-ink-500">{{ t('mcp.simple.keep_tab') }}</p>
    </div>
  </div>
</template>

<script setup>
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import { useMcpConsent } from '~/composables/mcp/useMcpConsent'
import { useMcpConnections } from '~/composables/query/useMcpConnections'
import { copyMcpAuthority, emptyMcpAuthority } from '~/lib/mcp/authority.js'
import { isolateMcpText, simpleMcpLevels } from '~/lib/mcp/simple-consent.js'

definePageMeta({ layout: 'empty', middleware: ['auth'], pageTransition: false, layoutTransition: false })
const { t, locale } = useI18n()
const { direction } = useAppDirection()
const route = useRoute()
const requestId = computed(() => typeof route.query.request_id === 'string' ? route.query.request_id : null)
const flow = useMcpConsent(requestId)
const authority = ref(emptyMcpAuthority())
// The one-screen choice by default; the full editor when the request offers no
// simple level or the owner opens the advanced settings. The simple choice
// stays mounted while the editor is open, so going back finds it as it was.
const simpleAuthority = ref(null)
const advancedId = useId()
const simpleAvailable = computed(() => simpleMcpLevels(flow.consent.value?.requested_grants).length > 0)
const mode = ref('simple')
watch(() => flow.consent.value, consent => {
  if (consent) mode.value = simpleMcpLevels(consent.requested_grants).length ? 'simple' : 'advanced'
}, { immediate: true })
const clientName = computed(() => isolateMcpText(flow.consent.value?.client.name))
const reviewing = ref(false)
const confirmed = ref(false)
const deciding = ref(null)
const heading = ref(null)
const showReplacement = ref(false)
const replacement = ref(null)
const replacementPage = ref(1)
const replacementQuery = useMcpConnections(flow.session).list(replacementPage, {
  enabled: computed(() => !!flow.consent.value && showReplacement.value),
})
const eligibleReplacements = computed(() => (replacementQuery.data.value?.connections || []).filter(connection => (
  connection.client.id === flow.consent.value?.client.id && !connection.revoked_at && !connection.client.revoked
)))
const replacementOptions = computed(() => [
  { value: 'new', label: t('mcp.new_connection') },
  ...eligibleReplacements.value.map(connection => ({ value: connection.id, label: `${connection.client.name} · ${connection.id}` })),
])

function formatTime(value) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}
function chooseReplacement(id) {
  replacement.value = id === 'new' ? null : eligibleReplacements.value.find(connection => connection.id === id) || null
}
function toggleAdvanced() {
  if (flow.pending.value) return
  reviewing.value = false
  confirmed.value = false
  if (mode.value === 'simple') {
    // Start from what the owner already chose, never from more.
    authority.value = simpleAuthority.value ? copyMcpAuthority(simpleAuthority.value) : emptyMcpAuthority()
    mode.value = 'advanced'
  } else {
    authority.value = emptyMcpAuthority()
    replacement.value = null
    showReplacement.value = false
    mode.value = 'simple'
  }
}
function review() {
  reviewing.value = true
  confirmed.value = false
  nextTick(() => heading.value?.focus())
}
function decide(decision) {
  if (decision === 'approve' && mode.value === 'simple' && !simpleAuthority.value) return
  deciding.value = decision
  if (mode.value === 'simple') return flow.decide(decision, simpleAuthority.value || emptyMcpAuthority(), null)
  return flow.decide(decision, authority.value, replacement.value)
}
watch(flow.error, value => {
  if (!value) return
  authority.value = emptyMcpAuthority()
  replacement.value = null
  confirmed.value = false
  nextTick(() => heading.value?.focus())
})

useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })
useOpnSeoMeta({ title: t('mcp.consent_title'), robots: 'noindex, nofollow' })
</script>
