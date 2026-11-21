<template>
  <AdminCard
    :title="t('admin.user_forms.title')"
    icon="heroicons:document-text"
  >
    <UTable
      :loading="loading"
      :loading-state="{ icon: 'i-heroicons-arrow-path-20-solid', label: t('admin.user_forms.loading') }"
      :progress="{ color: 'primary', animation: 'carousel' }"
      :empty-state="{ icon: 'i-heroicons-circle-stack-20-solid', label: t('admin.user_forms.empty') }"
      :columns="columns"
      :data="rows"
      class="-mx-6"
    >
      <template #title-cell="{ row }">
        <div class="flex flex-col">
          <NuxtLink
            v-if="isAdmin"
            :to="`/admin/forms/${row.original.slug}`"
            class="font-medium text-primary-600 hover:underline dark:text-primary-400"
          >
            {{ row.original.title || row.original.slug }}
          </NuxtLink>
          <span
            v-else
            class="font-medium"
          >{{ row.original.title || row.original.slug }}</span>
          <code
            class="text-xs text-neutral-500"
            dir="ltr"
          >{{ row.original.slug }}</code>
        </div>
      </template>
      <template #visibility-cell="{ row }">
        <UBadge
          :color="visibilityColor(row.original.visibility)"
          variant="subtle"
          size="sm"
        >
          {{ visibilityLabel(row.original.visibility) }}
        </UBadge>
      </template>
    </UTable>
    <div
      v-if="forms?.length > pageCount"
      class="flex justify-end px-3 py-3.5 border-t border-neutral-200 dark:border-neutral-700"
    >
      <UPagination
        v-model:page="page"
        :items-per-page="pageCount"
        :total="forms.length"
      />
    </div>
  </AdminCard>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { adminApi } from '~/api/admin'

const props = defineProps({
  user: { type: Object, required: true }
})

const { t } = useI18n()
const { user: authUserQuery } = useAuth()
const { data: authUser } = authUserQuery()

const isAdmin = computed(() => Boolean(authUser.value?.admin))

const loading = ref(true)
const forms = ref([])
const page = ref(1)
const pageCount = 5

const rows = computed(() => {
  return forms.value.slice((page.value - 1) * pageCount, page.value * pageCount)
})

onMounted(() => {
  getForms()
})

const getForms = () => {
  loading.value = true
  adminApi.forms.list(props.user.id).then(data => {
    loading.value = false
    forms.value = data.forms ?? []
  }).catch(error => {
    useAlert().error(error.response?.data?.message || error.data?.message || t('admin.user_forms.load_error'))
    loading.value = false
  })
}

const columns = computed(() => [{
  accessorKey: 'id',
  header: t('admin.user_forms.col_id')
}, {
  accessorKey: 'title',
  header: t('admin.backoffice.forms.col_title'),
  sortable: true
}, {
  accessorKey: 'workspace',
  header: t('admin.user_forms.col_workspace'),
  sortable: true
}, {
  accessorKey: 'visibility',
  header: t('admin.backoffice.forms.col_visibility'),
  sortable: true
}, {
  accessorKey: 'submissions_count',
  header: t('admin.user_forms.col_submissions'),
  sortable: true
}, {
  accessorKey: 'created_by',
  header: t('admin.backoffice.forms.col_creator'),
  sortable: true
}, {
  accessorKey: 'created_at',
  header: t('admin.backoffice.forms.col_created'),
  sortable: true
}])

function visibilityColor(visibility) {
  switch (visibility) {
    case 'public':
      return 'success'
    case 'closed':
      return 'warning'
    default:
      return 'neutral'
  }
}

function visibilityLabel(visibility) {
  if (!visibility) return ''
  const key = `admin.backoffice.forms.visibility_${visibility}`
  const label = t(key)
  return label === key ? visibility : label
}
</script>
