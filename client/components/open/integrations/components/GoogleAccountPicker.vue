<template>
  <div>
    <!--
      An account connected by signing in with Google carries only
      `openid profile email` — Google never asked the owner for anything more,
      so it genuinely cannot write to their Drive. Showing it greyed out with
      the reason hidden in a tooltip is what made this look broken: the account
      is right there, it is the only one, and nothing on screen says why it
      cannot be chosen or what to do about it.

      So the reason is stated in full, and the fix is one button — reconnecting
      re-asks Google for the file permission and updates the same account in
      place, keeping every integration already pointed at it.
    -->
    <UAlert
      v-if="isBlocked"
      icon="i-heroicons-shield-exclamation"
      color="warning"
      variant="subtle"
      class="mb-4"
      :title="$t('integrations.google_account.reconnect_title')"
      :description="$t('integrations.google_account.reconnect_body', { emails: reconnectEmails })"
    >
      <template #actions>
        <UButton
          color="warning"
          size="xs"
          :loading="connecting"
          :label="$t('integrations.google_account.reconnect_action')"
          @click.prevent="reconnect"
        />
      </template>
    </UAlert>

    <div v-if="singleSelectedAccount" class="mb-4">
      <p class="mb-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
        {{ $t('integrations.google_account.connected_label') }}
      </p>
      <div class="flex min-w-0 items-center gap-2">
        <Icon name="i-heroicons-check-circle" class="shrink-0 text-success" aria-hidden="true" />
        <span class="min-w-0 break-all text-sm text-neutral-900 dark:text-neutral-100" dir="ltr">
          {{ singleSelectedAccount.email }}
        </span>
      </div>
      <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
        {{ $t('integrations.google_account.auto_selected') }}
      </p>
      <p v-if="needsReconnect.length" class="mt-2 text-sm text-neutral-600 dark:text-neutral-300">
        {{ $t('integrations.google_account.reconnect_inline', { emails: reconnectEmails }) }}
      </p>
      <UButton
        type="button"
        color="neutral"
        variant="link"
        class="mt-1 min-h-11 max-w-full px-0 text-start"
        :ui="{ label: 'whitespace-normal' }"
        :loading="connecting"
        :label="$t(needsReconnect.length ? 'integrations.google_account.reconnect_action' : 'integrations.google_account.connect_another')"
        @click="reconnect"
      />
    </div>

    <FlatSelectInput
      v-else-if="usable.length > 0"
      :key="canConfigure ? 'available' : 'locked'"
      name="oauth_id"
      :form="integrationData"
      :options="usable"
      display-key="email"
      option-key="id"
      emit-key="id"
      :required="true"
      :label="label"
    >
      <template #help>
        <InputHelp>
          <span>
            <!--
              An account missing from a list the author knows they connected is
              its own small mystery, so it is named — but quietly, underneath,
              because they already have a working account and are not stuck.
            -->
            <span
              v-if="needsReconnect.length > 0"
              class="block mb-1"
            >
              {{ $t('integrations.google_account.reconnect_inline', { emails: reconnectEmails }) }}
            </span>
            <!--
              A button, not a bare anchor: with no href this was outside the tab
              order and deaf to Enter, and once one usable account exists it is
              the only way to add or repair another.
            -->
            <button
              type="button"
              class="inline rounded-sm text-brand-600 underline underline-offset-2 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              :disabled="connecting"
              @click="reconnect"
            >{{ needsReconnect.length > 0 ? $t('integrations.google_account.reconnect_action') : $t('integrations.google_account.connect_another') }}</button>
          </span>
        </InputHelp>
      </template>
    </FlatSelectInput>

    <!--
      Still asking which accounts exist. Rendering the "connect an account"
      button here would tell an author who has one that they have none.
    -->
    <USkeleton
      v-else-if="!settled"
      class="h-9 w-full"
    />

    <!--
      The list could not be fetched. Falling through to "connect an account"
      would tell an author with three of them that they have none, and offer an
      OAuth popup that cannot fix a failed GET.
    -->
    <UAlert
      v-else-if="isError"
      icon="i-heroicons-exclamation-triangle"
      color="warning"
      variant="subtle"
      :title="$t('integrations.google_account.load_failed')"
    >
      <template #actions>
        <UButton
          color="warning"
          size="xs"
          :loading="isFetching"
          :label="$t('integrations.google_account.retry')"
          @click.prevent="refreshProviders"
        />
      </template>
    </UAlert>

    <!--
      Nothing usable to choose from. A disabled picker listing accounts that
      cannot be picked is worse than no picker: the button says what to do.
    -->
    <UButton
      v-else-if="!isBlocked"
      color="neutral"
      variant="outline"
      :loading="isLoading || connecting"
      :label="$t('integrations.google_account.connect')"
      @click.prevent="reconnect"
    />
  </div>
</template>

<script setup>
const props = defineProps({
  integrationData: { type: Object, required: true },
  label: { type: String, required: true },
  feature: { type: String, default: null },
  workspace: { type: Object, default: undefined },
})

const { isAllowed, guard } = usePlanFeatureGate(() => props.feature, {
  workspace: () => props.workspace,
})
const canConfigure = computed(() => !props.feature || isAllowed.value)
const oAuth = useOAuth()
const { data: providersData, isLoading, isError, isFetching, refetch } = oAuth.providers({
  enabled: canConfigure,
})
const { canUseGoogleFiles } = oAuth
const connecting = ref(false)

// Until the query settles there is no list, only the absence of one — and the
// two must not be confused, or opening a saved integration would clear the
// account it was already using. A failed query has settled: it leaves `data`
// undefined, and waiting on it forever would strand the panel on a skeleton
// with nothing to press.
const settled = computed(() => !canConfigure.value || Array.isArray(providersData.value) || Boolean(isError?.value))
const google = computed(() => (providersData.value || []).filter(provider => provider.provider === 'google'))

/**
 * Only an account that actually holds the file permission can be written with.
 */
const usable = computed(() =>
  google.value.filter(provider => canUseGoogleFiles(provider))
)
const singleSelectedAccount = computed(() => usable.value.length === 1
  && String(usable.value[0].id) === String(props.integrationData.oauth_id)
  ? usable.value[0]
  : null)

const needsReconnect = computed(() =>
  google.value.filter(provider => !canUseGoogleFiles(provider))
)

const reconnectEmails = computed(() => needsReconnect.value.map(provider => provider.email).join(', '))

/**
 * Only when there is nothing else to pick is the author actually stuck, and
 * only then does this warrant interrupting them.
 */
const isBlocked = computed(() => usable.value.length === 0 && needsReconnect.value.length > 0)

/**
 * An account the owner can no longer use must not stay selected: the field
 * would look answered while the integration could never run.
 *
 * Only an account we can actually see, and can see is unusable, says that.
 * `oauth_id` comes back from the API as a string while provider ids are
 * numbers, and `/oauth/providers` lists only the current user's accounts — so
 * a strict comparison, or reading absence as revocation, would clear a working
 * integration belonging to a colleague.
 */
watch([settled, google, canConfigure], ([hasList, accounts, allowed]) => {
  if (!hasList || !allowed || isError?.value) return

  const chosen = props.integrationData.oauth_id

  if (!chosen) {
    if (usable.value.length === 1) props.integrationData.oauth_id = usable.value[0].id
    return
  }

  const selected = accounts.find(provider => String(provider.id) === String(chosen))

  if (selected && !canUseGoogleFiles(selected)) {
    props.integrationData.oauth_id = null
  }
}, { immediate: true })

function reconnect() {
  if (props.feature && !guard()) return
  connecting.value = true
  // Keep the setup draft open while Google asks for permission. The callback
  // closes the popup and refreshes the account list through useOAuth.
  oAuth.connect('google', true, true, true).finally(() => {
    connecting.value = false
  })
}

function refreshProviders() {
  if (props.feature && !guard()) return
  refetch()
}
</script>
