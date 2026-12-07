<template>
  <div class="space-y-6">
    <!-- Header -->
    <div class="surface-panel-soft flex flex-col flex-wrap items-start justify-between gap-4 rounded-xl border border-ink-100/90 p-5 sm:flex-row sm:items-center">
      <div>
        <h3 class="text-lg font-medium text-ink-900">חיבורי חשבונות</h3>
        <p class="mt-1 text-sm text-ink-500">
          נהלו את החיבורים החיצוניים והאינטגרציות שלכם.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <UButton
          icon="i-heroicons-arrow-path"
          color="neutral"
          variant="soft"
          square
          size="md"
          :loading="isFetching"
          @click="refreshProviders"
        />
        <UButton
          label="חיבור חשבון"
          icon="i-heroicons-plus"
          :loading="isFetching"
          @click="providerModal = true"
        />
      </div>
    </div>

    <!-- Providers List -->
    <div class="space-y-4">
      <div v-if="providers.length === 0 && !isFetching" class="surface-panel-soft rounded-xl border border-dashed border-ink-200/90 py-12 text-center">
        <UIcon 
          name="i-heroicons-link" 
          class="w-12 h-12 text-ink-400 mx-auto mb-4"
        />
        <h4 class="text-lg font-medium text-ink-900 mb-2">
          אין עדיין חיבורים
        </h4>
        <p class="text-ink-500 mb-4">
          חברו את החשבונות שלכם כדי להפעיל אינטגרציות ולייעל את העבודה.
        </p>
        <UButton
          label="חיבור החשבון הראשון"
          icon="i-heroicons-plus"
          @click="providerModal = true"
        />
      </div>

      <UTable 
        v-if="providers.length > 0"
        v-model:column-pinning="columnPinning"
        :data="providers" 
        :columns="tableColumns"
        :loading="isFetching"
        class="w-full overflow-hidden rounded-xl border border-ink-100/90 bg-white/85"
      >
        <template #provider-cell="{ row: { original: item } }">
          <div class="flex items-center gap-3">
            <!--
              Fall back rather than pass `undefined`: Nuxt Icon dereferences
              `name` without a guard, so a provider with no registry entry
              takes the whole Connections tab down instead of rendering a
              nameless row. The registry is meant to cover every value that can
              reach `oauth_providers.provider`, but a row outliving its entry
              should degrade, not throw.
            -->
            <Icon
              :name="getService(item.provider)?.icon || 'i-heroicons-link'"
              size="24px"
              class="text-brand-600"
            />
            <!--
              `title` is the brand name ("Facebook"); `name` is the slug the
              API stores. This read the slug, so every row was labelled
              "google" in lower case. The fallback stays for a row whose
              provider has no registry entry, where the raw value is all we
              have.
            -->
            <span class="font-semibold">{{ getService(item.provider)?.title || item.provider }}</span>
          </div>
        </template>

        <template #email-cell="{ row: { original: item } }">
          <div class="flex flex-col items-start" v-if="item.name || item.email">
            <span class="text-ink-700" v-if="item.name">{{ item.name }}</span>
            <span class="text-ink-500 text-xs" v-if="item.email">{{ item.email }}</span>
          </div>
          <span v-else class="text-ink-500">
            -
          </span>
        </template>

        <template #actions-cell="{ row: { original: item } }">
          <div class="flex justify-end">
            <UButton 
              color="error" 
              variant="soft"
              icon="i-heroicons-trash"
              square
              size="sm"
              @click="disconnectProvider(item)"
            />
          </div>
        </template>
      </UTable>
    </div>

    <!-- Provider Modal -->
    <UsersSettingsConnectionModal
      v-model="providerModal"
      @close="providerModal = false"
    />
  </div>
</template>

<script setup>
const providerModal = ref(false)
const oAuth = useOAuth()
const alert = useAlert()

const { data: providersData, refetch, isFetching } = oAuth.providers()
const providers = computed(() => providersData.value || [])

// Column pinning state
const columnPinning = ref({
  left: [],
  right: ['actions']
})

// Table columns configuration
const tableColumns = [
  {
    id: 'provider',
    accessorKey: 'provider',
    header: 'שירות',
    enableSorting: true
  },
  {
    id: 'email',
    accessorKey: 'email',
    header: 'חשבון',
    enableSorting: true
  },
  {
    id: 'actions',
    header: '',
    enableSorting: false,
    enableHiding: false
  }
]

// Get service information
const getService = (providerName) => {
  return oAuth.getService(providerName)
}

// Disconnect provider mutation
const removeMutation = oAuth.remove()

// Disconnect provider
const disconnectProvider = (provider) => {
  alert.confirm("האם לנתק את החיבור לחשבון זה?", () => {
    removeMutation.mutateAsync(provider.id).then(() => {
      alert.success('החשבון נותק בהצלחה.')
      refetch()
    }).catch((error) => {
      try {
        alert.error(error.data.message)
      } catch {
        alert.error("אירעה שגיאה בניתוק החשבון.")
      }
    })
  })
}

// Refresh providers
const refreshProviders = async () => {
  await refetch()
}

// Fetch providers on mount
await oAuth.fetchOAuthProviders()
</script> 