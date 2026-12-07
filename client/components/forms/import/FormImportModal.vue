<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-2xl overflow-hidden' }"
    :dismissible="!loading"
  >
    <template #header>
      <div class="flex w-full items-start justify-between gap-4">
        <div class="flex min-w-0 items-start gap-3">
          <span class="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-100 bg-emerald-50 text-emerald-600">
            <Icon
              name="i-heroicons-arrow-down-tray"
              class="h-5 w-5"
            />
          </span>
          <div class="min-w-0">
            <h3 class="text-base font-semibold leading-6 text-neutral-950 dark:text-white">
              {{ t('forms.create.import.title') }}
            </h3>
            <p class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              {{ t('forms.create.import.url_description') }}
            </p>
          </div>
        </div>
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-heroicons-x-mark-20-solid"
          class="-me-2 -mt-1"
          @click="isOpen = false"
        />
      </div>
    </template>

    <template #body>
      <form @submit.prevent="submitImport">
        <div class="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-[0_20px_55px_-38px_rgba(15,23,42,0.55)]">
          <div class="flex items-center gap-3 border-b border-neutral-100 bg-neutral-50/80 px-3 py-2">
            <span
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-sm shadow-sm"
              :class="activeSourceConfig ? activeSourceConfig.iconWrapClass : 'border-neutral-200 bg-white text-neutral-500'"
            >
              <Icon
                :name="activeSourceConfig?.icon || 'i-heroicons-link'"
                :class="activeSourceConfig?.iconClass || 'h-4 w-4'"
              />
            </span>
            <div class="min-w-0 flex-1">
              <input
                v-model="importForm.url"
                type="text"
                inputmode="url"
                dir="ltr"
                name="url"
                autocomplete="url"
                :aria-label="t('forms.create.import.url_label')"
                :placeholder="activePlaceholder"
                :disabled="loading"
                class="w-full border-0 bg-transparent px-0 py-2 text-base font-medium text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-70"
                @input="handleUrlInput"
              >
            </div>
            <UButton
              type="submit"
              icon="i-heroicons-arrow-down-tray"
              :loading="loading"
              :disabled="!canSubmit"
              :color="canSubmit ? 'primary' : 'neutral'"
              :variant="canSubmit ? 'solid' : 'soft'"
              :label="t('forms.create.import.submit_url')"
              class="shrink-0"
            />
          </div>

          <div class="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              class="flex min-w-0 items-start gap-2 text-sm"
              :class="statusClass"
            >
              <Icon
                :name="statusIcon"
                class="mt-0.5 h-4 w-4 shrink-0"
              />
              <span class="min-w-0">{{ statusMessage }}</span>
            </div>
            <button
              v-if="importForm.url"
              type="button"
              class="w-fit text-xs font-medium text-neutral-400 transition hover:text-neutral-700"
              @click="clearUrl"
            >
              {{ t('forms.create.import.clear_url') }}
            </button>
          </div>
        </div>
      </form>

      <div class="mt-4">
        <div class="mb-2 flex items-center justify-between gap-3">
          <p class="text-xs font-medium uppercase text-neutral-400">
            {{ t('forms.create.import.supported_sources') }}
          </p>
          <UBadge
            v-if="detectedSourceConfig && !sourceIssue"
            color="primary"
            variant="soft"
            size="sm"
            :label="t('forms.create.import.detected', { source: detectedSourceConfig.label })"
          />
        </div>

        <div
          class="grid grid-cols-1 gap-2"
          :class="supportedSources.length === 4 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'"
        >
          <div
            v-for="source in supportedSources"
            :key="source.id"
            class="min-w-0 rounded-lg border bg-white p-3 shadow-sm transition duration-200"
            :class="sourceCardClass(source)"
          >
            <div class="mb-3 flex items-start justify-between gap-2">
              <span
                class="flex h-9 w-9 items-center justify-center rounded-lg border shadow-sm"
                :class="source.iconWrapClass"
              >
                <Icon
                  :name="source.icon"
                  :class="source.iconClass"
                />
              </span>
              <Icon
                v-if="detectedSource === source.id && !sourceIssue"
                name="i-heroicons-check-circle"
                class="h-4 w-4 text-blue-600"
              />
              <Icon
                v-else-if="source.requiresAuth && !authenticated"
                name="i-heroicons-lock-closed"
                class="h-4 w-4 text-neutral-300"
              />
            </div>
            <p class="text-sm font-semibold text-neutral-950">{{ source.label }}</p>
            <p
              class="mt-1 max-w-full truncate text-xs leading-5 text-neutral-500"
              :title="source.domain"
            >
              {{ source.domain }}
            </p>
          </div>
        </div>
      </div>

      <VTransition name="fade">
        <div
          v-if="isGoogleSource && !sourceIssue"
          class="mt-4 rounded-lg border border-neutral-200 bg-white p-4 shadow-sm"
        >
          <div
            v-if="!authenticated"
            class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="min-w-0">
              <p class="text-sm font-semibold text-neutral-950">
                {{ t('forms.create.import.google_account_required_title') }}
              </p>
              <p class="mt-1 text-sm text-neutral-500">
                {{ t('forms.create.import.google_account_required_description') }}
              </p>
            </div>
            <UButton
              :label="t('forms.create.import.login_to_import')"
              icon="i-heroicons-user-circle"
              class="justify-center"
              @click="appStore.quickRegisterModal = true"
            />
          </div>

          <div
            v-else-if="loadingProviders"
            class="py-4 text-center"
          >
            <Loader class="mx-auto mb-3 h-6 w-6" />
            <p class="text-sm text-neutral-500">
              {{ t('forms.create.import.checking_google_connection') }}
            </p>
          </div>

          <div v-else-if="filteredProviders.length">
            <FlatSelectInput
              v-model="selectedProviderId"
              :form="importForm"
              name="oauth_provider_id"
              :options="filteredProviders"
              :disable-options="disabledProviderIds"
              :disable-options-tooltip="t('forms.create.import.reconnect_account')"
              display-key="email"
              option-key="id"
              emit-key="id"
              :required="true"
              :label="t('forms.create.import.google_account_label')"
            >
              <template #help>
                <InputHelp>
                  <span>
                    <a
                      class="cursor-pointer text-blue-500"
                      @click="connectProvider"
                    >
                      {{ t('forms.create.import.connect_another_account') }}
                    </a>
                  </span>
                </InputHelp>
              </template>
            </FlatSelectInput>
          </div>

          <div
            v-else
            class="text-center"
          >
            <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-blue-600">
              <Icon
                name="i-opnform-simple-icons-google"
                class="h-5 w-5"
              />
            </div>
            <UButton
              :loading="connecting"
              :label="t('forms.create.import.connect_google')"
              icon="i-opnform-simple-icons-google"
              @click="connectProvider"
            />
            <p class="mx-auto mt-3 max-w-sm text-sm leading-6 text-neutral-500">
              {{ t('forms.create.import.google_access_description') }}
            </p>
          </div>
        </div>
      </VTransition>
    </template>
  </UModal>
</template>

<script setup>
import { formsApi } from '~/api/forms'
import { WindowMessageTypes, useWindowMessage } from '~/composables/useWindowMessage'
import { detectFormImportSource } from '~/lib/forms/detect-form-import-source'
import { readableServerMessage } from '~/lib/server-message'
import { useFormPresence } from '~/composables/useFormPresence'

const props = defineProps({
  show: { type: Boolean, required: true },
  defaultSource: { type: String, default: null },
})

const emit = defineEmits(['close', 'imported'])
const { t, locale } = useI18n()
const { markHasForms } = useFormPresence()

const isOpen = computed({
  get: () => props.show,
  set: (val) => {
    if (!val) emit('close')
  },
})

const importForm = useForm({
  url: '',
  oauth_provider_id: null,
})

const loading = ref(false)
const importError = ref('')
const suggestedSource = ref(null)
const connecting = ref(false)
const selectedProviderId = ref(null)

const appStore = useAppStore()
const oAuth = useOAuth()
const { isAuthenticated: authenticated } = useIsAuthenticated()
const isGoogleImportConfigured = computed(() => {
  return !!useFeatureFlag('services.google.auth', false) && !useFeatureFlag('self_hosted', false)
})
const showGoogleImportSource = computed(() => isGoogleImportConfigured.value && authenticated.value)

const sourceConfigs = {
  typeform: {
    id: 'typeform',
    label: 'Typeform',
    domain: 'typeform.com/to/...',
    placeholder: 'https://example.typeform.com/to/abc123',
    icon: 'i-opnform-simple-icons-typeform',
    iconClass: 'h-4 w-4 text-[#262627]',
    iconWrapClass: 'border-neutral-200 bg-white text-neutral-950',
  },
  tally: {
    id: 'tally',
    label: 'Tally',
    domain: 'tally.so/r/...',
    placeholder: 'https://tally.so/r/mBGjOq',
    icon: 'opnform:tally',
    iconClass: 'h-4 w-4 text-[#725BFF]',
    iconWrapClass: 'border-violet-100 bg-violet-50 text-violet-600',
  },
  fillout: {
    id: 'fillout',
    label: 'Fillout',
    domain: 'fillout.com/t/...',
    placeholder: 'https://example.fillout.com/t/abc123',
    icon: 'i-opnform-simple-icons-fillout',
    iconClass: 'h-4 w-4 text-[#FFC738]',
    iconWrapClass: 'border-amber-100 bg-amber-50 text-amber-600',
  },
  google_forms: {
    id: 'google_forms',
    label: 'Google Forms',
    domain: 'docs.google.com/forms/d/...',
    placeholder: 'https://docs.google.com/forms/d/.../edit',
    icon: 'i-opnform-simple-icons-googleforms',
    iconClass: 'h-4 w-4 text-[#7248B9]',
    iconWrapClass: 'border-purple-100 bg-purple-50 text-purple-600',
    requiresAuth: true,
  },
}

const supportedSources = computed(() => Object.values(sourceConfigs).filter((source) => {
  return source.id !== 'google_forms' || showGoogleImportSource.value
}))
const supportedSourceConfigs = computed(() => {
  return Object.fromEntries(supportedSources.value.map(source => [source.id, source]))
})
const importDetection = computed(() => detectFormImportSource(importForm.url))
const detectedSource = computed(() => importDetection.value.source)
const isGoogleSource = computed(() => detectedSource.value === 'google_forms')
const detectedSourceConfig = computed(() => supportedSourceConfigs.value[detectedSource.value] ?? null)
const activeSourceConfig = computed(() => detectedSourceConfig.value ?? supportedSourceConfigs.value[suggestedSource.value] ?? null)
const supportedSourcesLabel = computed(() => formatSourceList(supportedSources.value.map(source => source.label)))
const activePlaceholder = computed(() => activeSourceConfig.value?.placeholder ?? t('forms.create.import.paste_url_placeholder', { sources: supportedSourcesLabel.value }))
const sourceIssue = computed(() => {
  if (isGoogleSource.value && !isGoogleImportConfigured.value) {
    return 'google_unavailable'
  }

  return importDetection.value.reason
})
const shouldFetchGoogleProviders = computed(() => {
  return props.show && authenticated.value && isGoogleImportConfigured.value && isGoogleSource.value
})
const { data: providersData, isLoading: loadingProviders } = oAuth.providers({
  enabled: shouldFetchGoogleProviders,
})

const filteredProviders = computed(() =>
  (providersData.value || []).filter(provider => provider.provider === 'google')
)

const disabledProviderIds = computed(() => {
  return filteredProviders.value
    .filter(provider => !provider.scopes?.includes(oAuth.googleFormsPermissionScope))
    .map(provider => provider.id)
})

const validGoogleProviders = computed(() => {
  return filteredProviders.value.filter(provider => !disabledProviderIds.value.includes(provider.id))
})

const canSubmit = computed(() => {
  if (loading.value || !importForm.url || !detectedSource.value || sourceIssue.value) {
    return false
  }

  if (!isGoogleSource.value) {
    return true
  }

  return authenticated.value && !!selectedProviderId.value
})

const statusIcon = computed(() => {
  if (importError.value || sourceIssue.value || (importForm.url && !detectedSource.value)) {
    return 'i-heroicons-exclamation-circle'
  }

  if (detectedSource.value) {
    return 'i-heroicons-check-circle'
  }

  return 'i-heroicons-sparkles'
})

const statusClass = computed(() => {
  if (importError.value || sourceIssue.value || (importForm.url && !detectedSource.value)) {
    return 'text-red-600'
  }

  if (detectedSource.value) {
    return 'text-blue-600'
  }

  return 'text-neutral-500'
})

const statusMessage = computed(() => {
  if (importError.value) {
    return importError.value
  }

  if (!importForm.url) {
    return t('forms.create.import.url_prompt')
  }

  if (sourceIssue.value) {
    return issueMessage(sourceIssue.value)
  }

  if (!detectedSource.value) {
    return t('forms.create.import.unsupported_url')
  }

  if (isGoogleSource.value && !authenticated.value) {
    return t('forms.create.import.google_login_required')
  }

  if (isGoogleSource.value && authenticated.value && !selectedProviderId.value) {
    return t('forms.create.import.google_account_required')
  }

  return t('forms.create.import.ready_to_import', { source: detectedSourceConfig.value.label })
})

watch(() => props.show, (open) => {
  if (!open) {
    loading.value = false
    importError.value = ''
    connecting.value = false
    return
  }

  suggestedSource.value = props.defaultSource ?? null
  importForm.url = ''
  importForm.oauth_provider_id = null
  selectedProviderId.value = null
  importForm.errors.clear()
  importError.value = ''
})

watch(detectedSource, (source) => {
  importError.value = ''
  importForm.errors.clear()

  if (source !== 'google_forms') {
    importForm.oauth_provider_id = null
    selectedProviderId.value = null
  }
})

watch([validGoogleProviders, detectedSource], ([providers, source]) => {
  if (source !== 'google_forms' || selectedProviderId.value || providers.length !== 1) {
    return
  }

  selectedProviderId.value = providers[0].id
  importForm.oauth_provider_id = providers[0].id
})

watch(selectedProviderId, (providerId) => {
  importForm.oauth_provider_id = providerId
  importError.value = ''
})

const handleUrlInput = () => {
  importError.value = ''
  importForm.errors.clear()
}

const clearUrl = () => {
  importForm.url = ''
  importError.value = ''
  importForm.errors.clear()
}

const sourceCardClass = (source) => {
  if (detectedSource.value === source.id && !sourceIssue.value) {
    return 'border-blue-200 ring-1 ring-blue-100'
  }

  if (source.requiresAuth && !authenticated.value) {
    return 'border-neutral-200 opacity-70'
  }

  return 'border-neutral-200'
}

const submitImport = () => {
  if (loading.value) return

  if (!detectedSource.value) {
    importError.value = importForm.url
      ? t('forms.create.import.unsupported_url')
      : t('forms.create.import.url_required')
    return
  }

  if (sourceIssue.value) {
    importError.value = issueMessage(sourceIssue.value)
    return
  }

  if (isGoogleSource.value && !authenticated.value) {
    appStore.quickRegisterModal = true
    return
  }

  if (isGoogleSource.value && !selectedProviderId.value) {
    importError.value = t('forms.create.import.select_google_account')
    return
  }

  loading.value = true
  importError.value = ''

  const importData = {
    url: importDetection.value.normalizedUrl,
  }

  if (isGoogleSource.value) {
    importData.oauth_provider_id = selectedProviderId.value
  }

  formsApi.import({
    source: detectedSource.value,
    import_data: importData,
  })
    .then((response) => {
      useAlert().success(response.message || t('forms.create.import.url_success'))
      markHasForms()
      emit('imported', response.form)
      emit('close')
    })
    .catch((error) => {
      const message = readableServerMessage(error, { locale: locale.value }) ?? t('forms.create.import.url_failed')
      importError.value = message
      useAlert().error(message)
    })
    .finally(() => {
      loading.value = false
    })
}

const connectProvider = () => {
  connecting.value = true
  oAuth.connect('google', false, true, true, { intent: 'forms_import' })
    .catch(() => {
      connecting.value = false
    })
}

function issueMessage(reason) {
  if (reason === 'invalid_url') {
    return t('forms.create.import.invalid_url', { example: 'https://tally.so/r/mBGjOq' })
  }

  if (reason === 'google_published_url' || reason === 'google_edit_url') {
    return t('forms.create.import.google_edit_url', { example: 'https://docs.google.com/forms/d/FORM_ID/edit' })
  }

  if (reason === 'google_unavailable') {
    return t('forms.create.import.google_unavailable')
  }

  if (reason === 'typeform_form_id') {
    return t('forms.create.import.typeform_public_url', { example: 'https://yourname.typeform.com/to/FORM_ID' })
  }

  return t('forms.create.import.unsupported_source', { sources: supportedSourcesLabel.value })
}

function formatSourceList(sources) {
  if (sources.length === 0) {
    return t('forms.create.import.supported_source_fallback')
  }

  return new Intl.ListFormat(locale.value, {
    style: 'long',
    type: 'disjunction',
  }).format(sources)
}

const windowMessage = useWindowMessage(WindowMessageTypes.OAUTH_PROVIDER_CONNECTED)
onMounted(() => {
  windowMessage.listen(() => {
    connecting.value = false
    oAuth.invalidateProviders()
  }, {
    useMessageChannel: false,
    acknowledge: false,
  })
})
</script>
