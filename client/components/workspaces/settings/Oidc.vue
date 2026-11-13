<template>
  <div class="space-y-4">

    <UAlert
      :icon="alertConfig.icon"
      :color="alertConfig.color"
      variant="subtle"
      :title="alertConfig.title"
      :description="alertConfig.description"
      :actions="alertConfig.actions"
    />

    <div class="flex flex-col flex-wrap items-start justify-between gap-4 sm:flex-row sm:items-center">
      <div>
        <h3 class="text-lg font-medium text-neutral-900">הגדרות OIDC</h3>
        <p class="mt-1 text-sm text-neutral-500">
          {{ $t('sso.oidc.settings_description') }}
        </p>
      </div>

      <UButton
        v-if="canManageConnections && canAccessFeature"
        :label="$t('workspaces.oidc_settings.add')"
        icon="i-heroicons-plus"
        @click="showCreateModal = true"
      />
      <UButton
        v-else-if="canManageConnections && !canAccessFeature"
        :label="$t('workspaces.oidc_settings.add')"
        icon="i-heroicons-plus"
        @click="openUpgradeModal"
      />
    </div>

    <!-- Connections List -->
    <div v-if="connectionsData && connectionsData.length > 0" class="space-y-3">
      <p class="text-sm text-neutral-500 max-w-xl">
        {{ $t('sso.oidc.connections_help') }}
      </p>
      <div class="grid gap-3 sm:grid-cols-2">
        <OidcConnectionCard
        v-for="connection in connectionsData"
        :key="connection.id"
          :connection="connection"
          :can-edit="canManageConnections && canAccessFeature"
          @edit="editConnection"
          @delete="deleteConnection"
          />
      </div>
    </div>

    <!-- Empty State -->
    <div v-else-if="!isConnectionsLoading" class="text-center py-12">
      <UIcon 
        name="i-heroicons-key" 
        class="w-12 h-12 text-neutral-400 mx-auto mb-4" 
      />
      <h4 class="text-lg font-medium text-neutral-900 mb-2">
        {{ $t('sso.oidc.empty_title') }}
      </h4>
      <p class="text-neutral-500 mb-4">
        {{ $t('sso.oidc.empty_description') }}
      </p>
      <UButton
        v-if="canManageConnections && canAccessFeature"
        :label="$t('workspaces.oidc_settings.add_first')"
        icon="i-heroicons-plus"
        @click="showCreateModal = true"
      />
      <UButton
        v-else-if="canManageConnections && !canAccessFeature"
        :label="$t('workspaces.oidc_settings.add_first')"
        icon="i-heroicons-plus"
        @click="openUpgradeModal"
      />
    </div>

    <!-- Create/Edit Modal -->
    <OidcConnectionModal
      :model-value="showCreateModal"
      :connection="editingConnection"
            :form="connectionForm"
      :is-busy="connectionForm.busy"
      @update:model-value="showCreateModal = $event"
      @save="saveConnection"
      @cancel="cancelEdit"
    />
  </div>
</template>

<script setup>
import { useOidcConnections } from '~/composables/query/useOidcConnections'
import { getOidcRequireStateDefault, getOidcRequireStateForEdit } from "~/lib/oidc/connection-options"
import OidcConnectionCard from './OidcConnectionCard.vue'
import OidcConnectionModal from './OidcConnectionModal.vue'
import { readableServerMessage } from '~/lib/server-message.js'

const { current: workspace } = useCurrentWorkspace()
const alert = useAlert()

const workspaceId = computed(() => workspace.value?.id)

const canManageConnections = computed(() => !!workspace.value && workspace.value.is_admin)

const canAccessFeature = computed(() => false)

const { connections, create, update, remove } = useOidcConnections(workspaceId)

// Allow viewing connections even without Pro (Pro only required for create/update/delete)
const { data: connectionsData, isLoading: isConnectionsLoading } = connections({ enabled: false })

const alertConfig = computed(() => {
  return {
    icon: 'i-heroicons-information-circle',
    color: 'info',
    title: 'OIDC SSO עדיין לא זמין ב-Formy',
    description: 'אנחנו נערכים לתמיכה ב-SSO ארגוני. צרו איתנו קשר כדי לשתף בדרישות ולקבל עדכון כשהיכולת תהיה זמינה.',
    actions: [{ label: 'צרו קשר', onClick: openUpgradeModal }]
  }
})

const openUpgradeModal = () => {
  useCrisp().openAndShowChat()
}

const showCreateModal = ref(false)
const editingConnection = ref(null)

const connectionForm = useForm({
  name: '',
  slug: '',
  issuer: '',
  client_id: '',
  client_secret: '',
  domain: '',
  enabled: true,
  options: {
    require_state: getOidcRequireStateDefault(),
    field_mappings: {
      email: '',
      name: ''
    },
    group_role_mappings: []
  }
})

// Create mutations following useWorkspaces.js pattern
const createMutation = create()
const deleteMutation = remove()

const saveConnection = () => {
  if (editingConnection.value) {
    // Update existing connection
    const updateMutation = update(editingConnection.value.id)
    connectionForm.mutate(updateMutation)
      .then(() => {
        alert.success('החיבור עודכן בהצלחה.')
        showCreateModal.value = false
        cancelEdit()
      })
      .catch((error) => {
        // Form handles validation errors automatically
        if (error.response?.status !== 422) {
          alert.error(readableServerMessage(error) ?? 'לא הצלחנו לעדכן את החיבור.')
        }
      })
  } else {
    // Create new connection
    connectionForm.mutate(createMutation)
      .then(() => {
        alert.success('החיבור נוצר בהצלחה.')
        showCreateModal.value = false
        connectionForm.reset()
      })
      .catch((error) => {
        // Form handles validation errors automatically
        if (error.response?.status !== 422) {
          alert.error(readableServerMessage(error) ?? 'לא הצלחנו ליצור את החיבור.')
        }
      })
  }
}

const editConnection = (connection) => {
  editingConnection.value = connection
  connectionForm.resetAndFill({
    name: connection.name,
    slug: connection.slug,
    issuer: connection.issuer,
    client_id: connection.client_id,
    client_secret: '', // Don't pre-fill secret
    enabled: connection.enabled,
    domain: connection.domain ?? '',
    options: {
      require_state: getOidcRequireStateForEdit(connection.options),
      field_mappings: {
        email: connection.options?.field_mappings?.email ?? '',
        name: connection.options?.field_mappings?.name ?? ''
      },
      group_role_mappings: connection.options?.group_role_mappings ?? []
    }
  })
  showCreateModal.value = true
}

const deleteConnection = (connection) => {
  alert.confirm(
    `האם למחוק את "${connection.name}"?`,
    () => {
      deleteMutation.mutateAsync(connection.id)
        .then(() => {
          alert.success('החיבור נמחק בהצלחה.')
        })
        .catch((error) => {
          alert.error(readableServerMessage(error) ?? 'לא הצלחנו למחוק את החיבור.')
        })
    }
  )
}

const cancelEdit = () => {
  editingConnection.value = null
  connectionForm.reset()
  showCreateModal.value = false
}
</script>

