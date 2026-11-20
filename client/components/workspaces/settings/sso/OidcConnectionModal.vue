<template>
  <UModal v-model:open="isOpen" @close="handleCancel">
    <template #header>
      <h3 class="text-lg font-semibold">{{ modalTitle }}</h3>
    </template>

    <template #body>
      <div class="flex justify-center">
        <VForm :form="form" size="sm" @submit.prevent="handleSave" class="w-full max-w-md space-y-6">
          <div class="space-y-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-600">
            <p class="text-xs uppercase tracking-wide text-neutral-500">{{ $t('sso.oidc.section_general') }}</p>
            <TextInput
              name="name"
              :form="form"
              label="שם החיבור"
              :required="true"
              :placeholder="$t('sso.oidc.name_placeholder')"
            />

            <TextInput
              name="slug"
              dir="ltr"
              :form="form"
              :label="$t('sso.oidc.slug_label')"
              :required="true"
              :placeholder="$t('sso.oidc.slug_placeholder')"
              :help="$t('sso.oidc.slug_help')"
            />

            <TextInput
              name="domain"
              dir="ltr"
              :form="form"
              label="דומיין אימייל"
              :required="true"
              :placeholder="userEmailDomain || $t('sso.oidc.email_domain_placeholder')"
            >
              <template #help>
                <div class="space-y-1">
                  <p v-if="userEmailDomain" class="text-xs text-neutral-500">
                    {{ $t('sso.oidc.domain_help_with_user', { domain: userEmailDomain }) }}
                  </p>
                  <p v-else class="text-xs text-neutral-500">
                    {{ $t('sso.oidc.domain_help_generic') }}
                  </p>
                  <p class="text-xs text-neutral-500">
                    {{ $t('sso.oidc.domain_help_blocked_intro') }}
                    <button
                      type="button"
                      class="text-brand-600 hover:text-brand-700 underline"
                      @click="openSupportChat"
                    >
                      {{ $t('sso.oidc.domain_help_blocked_link') }}
                    </button>
                    {{ $t('sso.oidc.domain_help_blocked_suffix') }}
                  </p>
                </div>
              </template>
            </TextInput>
          </div>

          <div class="space-y-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-600">
            <p class="text-xs uppercase tracking-wide text-neutral-500">{{ $t('sso.oidc.section_security') }}</p>
            
            <!-- Redirect URI Display -->
            <div v-if="redirectUri" class="rounded-lg border border-brand-200 bg-brand-50 p-3">
              <p class="text-xs font-medium text-brand-900 mb-1">{{ $t('sso.oidc.redirect_uri_label') }}</p>
              <p class="text-xs text-brand-700 mb-2">
                {{ $t('sso.oidc.redirect_uri_help') }}
              </p>
              <CopyContent
                :content="redirectUri"
                :label="$t('sso.oidc.copy')"
              />
            </div>

            <TextInput
              name="issuer"
              dir="ltr"
              :form="form"
              :label="$t('sso.oidc.issuer_url_label')"
              :required="true"
              :placeholder="$t('sso.oidc.issuer_placeholder')"
              :help="$t('sso.oidc.issuer_help')"
            />

            <TextInput
              name="client_id"
              dir="ltr"
              :form="form"
              :label="$t('sso.oidc.client_id_label')"
              :required="true"
              :placeholder="$t('sso.oidc.client_id_placeholder')"
            />

            <TextInput
              name="client_secret"
              dir="ltr"
              :form="form"
              :label="$t('sso.oidc.client_secret_label')"
              :required="true"
              type="password"
              :placeholder="$t('sso.oidc.client_secret_placeholder')"
            />

            <ToggleSwitchInput
              name="options.require_state"
              :form="form"
              :label="$t('sso.oidc.require_state_label')"
              :help="$t('sso.oidc.require_state_help')"
            />

            <ToggleSwitchInput
              name="enabled"
              class="mt-2"
              :form="form"
              :label="$t('sso.oidc.enabled_label')"
            />
          </div>

          <Collapse v-model="showFieldMappings" class="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-600">
            <template #title>
              <p class="text-xs uppercase tracking-wide text-neutral-500">{{ $t('sso.oidc.section_field_mappings') }}</p>
            </template>
            <div class="space-y-4 pt-2">
              <p class="text-xs text-neutral-500">
                {{ $t('sso.oidc.field_mappings_help') }}
              </p>
              
              <div class="space-y-2">
                <TextInput
                  name="options.field_mappings.email"
                  dir="ltr"
                  :form="form"
                  :label="$t('sso.oidc.field_email_label')"
                  :placeholder="$t('sso.oidc.field_email_placeholder')"
                  :help="$t('sso.oidc.field_email_help')"
                  size="sm"
                />
                <TextInput
                  name="options.field_mappings.name"
                  dir="ltr"
                  :form="form"
                  :label="$t('sso.oidc.field_name_label')"
                  :placeholder="$t('sso.oidc.field_name_placeholder')"
                  :help="$t('sso.oidc.field_name_help')"
                  size="sm"
                />
              </div>
            </div>
          </Collapse>

          <Collapse v-model="showRoleMapping" class="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-600">
            <template #title>
              <p class="text-xs uppercase tracking-wide text-neutral-500">{{ $t('sso.oidc.section_role_mapping') }}</p>
            </template>
            <div class="space-y-4 pt-2">
              <p class="text-xs text-neutral-500">
                {{ $t('sso.oidc.role_mapping_help') }}
              </p>
              
              <div v-if="roleMappings.length === 0" class="text-center py-4 text-sm text-neutral-400">
                {{ $t('sso.oidc.role_mapping_empty') }}
              </div>
              
              <div v-else class="space-y-2">
                <div
                  v-for="(mapping, index) in roleMappings"
                  :key="index"
                  class="flex items-start gap-2 p-2 rounded-md border border-neutral-200 bg-white"
                >
                  <div class="flex-1 grid grid-cols-2 gap-2">
                    <TextInput
                      :name="`options.group_role_mappings.${index}.idp_group`"
                      dir="ltr"
                      :form="form"
                      :label="$t('sso.oidc.idp_group_label')"
                      :placeholder="$t('sso.oidc.idp_group_placeholder')"
                      :required="true"
                      size="sm"
                    />
                    <SelectInput
                      :name="`options.group_role_mappings.${index}.role`"
                      :form="form"
                      :label="$t('sso.oidc.role_label')"
                      :required="true"
                      size="sm"
                      :options="roleOptions"
                    />
                  </div>
                  <UButton
                    size="xs"
                    variant="ghost"
                    color="red"
                    icon="i-heroicons-trash"
                    square
                    class="mt-6"
                    @click="removeRoleMapping(index)"
                  />
                </div>
              </div>
              
              <div v-if="showRoleMapping" class="flex justify-end">
                <UButton
                  size="xs"
                  variant="ghost"
                  icon="i-heroicons-plus"
                  @click="addRoleMapping"
                >
                  {{ $t('sso.oidc.add_mapping') }}
                </UButton>
              </div>
            </div>
          </Collapse>
        </VForm>
      </div>
    </template>

    <template #footer>
      <div class="flex justify-between gap-2 w-full">
        <UButton variant="ghost" color="neutral" @click="handleCancel">{{ $t('sso.oidc.cancel') }}</UButton>
        <UButton type="submit" :loading="isBusy" :disabled="isBusy" @click="handleSave">
          {{ actionLabel }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import Collapse from '@/components/app/Collapse.vue'
import CopyContent from '@/components/open/forms/components/CopyContent.vue'
import { appUrl } from '~/lib/utils.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  form: { type: Object, required: true },
  connection: { type: Object, default: null },
  isBusy: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'save', 'cancel'])

const { t } = useI18n()
const isEditing = computed(() => !!props.connection)
const modalTitle = computed(() => (isEditing.value ? t('sso.oidc.title_edit') : t('sso.oidc.title_create')))
const actionLabel = computed(() => (isEditing.value ? t('sso.oidc.action_update') : t('sso.oidc.action_create')))

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

// Get user email domain
const { data: user } = useAuth().user()
const userEmailDomain = computed(() => {
  if (!user.value?.email) return null
  const email = user.value.email
  const parts = email.split('@')
  return parts.length === 2 ? parts[1] : null
})

// Pre-fill domain field with user's email domain when creating new connection
watch([isOpen, userEmailDomain], ([isOpenVal, domain]) => {
  if (isOpenVal && !isEditing.value && domain && !props.form.domain) {
    props.form.domain = domain
  }
})

// Open Crisp chat for support
const openSupportChat = () => {
  useCrisp().openChat()
}

const roleOptions = [
  { value: 'member', name: t('sso.oidc.role_member') },
  { value: 'editor', name: t('sso.oidc.role_editor') },
  { value: 'admin', name: t('sso.oidc.role_admin') },
  { value: 'owner', name: t('sso.oidc.role_owner') },
]

const roleMappings = computed({
  get: () => {
    return props.form.options?.group_role_mappings || []
  },
  set: (value) => {
    if (!props.form.options) {
      props.form.options = {}
    }
    props.form.options.group_role_mappings = value
  }
})

const hasFieldMappings = computed(() => {
  const mappings = props.form.options?.field_mappings || {}
  return !!(mappings.email || mappings.name)
})

const showFieldMappings = ref(hasFieldMappings.value)

const showRoleMapping = ref(roleMappings.value.length > 0)

const redirectUri = computed(() => {
  const slug = props.form.slug
  if (!slug) return null
  
  // Use appUrl helper to construct the redirect URI
  return appUrl(`/auth/${slug}/callback`)
})

watch(hasFieldMappings, (newVal) => {
  if (!showFieldMappings.value && newVal) {
    showFieldMappings.value = true
  }
})

watch(roleMappings, (newVal) => {
  if (!showRoleMapping.value && newVal.length > 0) {
    showRoleMapping.value = true
  }
}, { deep: true })

const addRoleMapping = () => {
  const current = roleMappings.value || []
  roleMappings.value = [...current, { idp_group: '', role: 'member' }]
  if (!showRoleMapping.value) {
    showRoleMapping.value = true
  }
}

const removeRoleMapping = (index) => {
  const current = roleMappings.value || []
  roleMappings.value = current.filter((_, i) => i !== index)
}

const handleSave = () => emit('save')
const handleCancel = () => {
  emit('cancel')
  emit('update:modelValue', false)
}
</script>

