<template>
  <AdminCard
    title="סביבות עבודה"
    icon="heroicons:globe-alt"
  >
    <UTable
      :loading-state="{ icon: 'i-heroicons-arrow-path-20-solid', label: 'טוען...' }"
      :progress="{ color: 'primary', animation: 'carousel' }"
      :empty-state="{ icon: 'i-heroicons-circle-stack-20-solid', label: 'אין פריטים.' }"
      :columns="columns"
      :data="rows"
      class="-mx-6"
    >
      <template #plan-cell="{ row }">
        <span
          class="text-xs select-all rounded-md px-2 py-1 border"
          :class="userPlanStyles(row.original.plan)"
        >
          {{ workspacePlanLabel(row.original.plan) }}
        </span>
      </template>
    </UTable>
    <div 
      v-if="workspaces?.length > pageCount"
      class="flex justify-end px-3 py-3.5 border-t border-neutral-200 dark:border-neutral-700"
    >
      <UPagination
        v-model:page="page"
        :items-per-page="pageCount"
        :total="workspaces?.length"
      />
    </div>
  </AdminCard>
</template>
  
<script setup>
const { t } = useI18n()

const props = defineProps({
    user: { type: Object, required: true }
})

// `workspaces` arrives as a sibling of `user` in the lookup response, so it is
// absent whenever a child action re-emits a bare user row.
const workspaces = computed(() => props.user?.workspaces ?? [])
const page = ref(1)
const pageCount = 2

const rows = computed(() => {
    return workspaces.value.slice((page.value - 1) * pageCount, (page.value) * pageCount)
})


const columns = [{
    accessorKey: 'id',
    header: 'מזהה'
}, {
    accessorKey: 'name',
    header: 'שם',
    sortable: true
}, {
    accessorKey: 'plan',
    header: 'מסלול',
    sortable: true
}, {
    accessorKey: 'forms_count',
    header: 'מס׳ טפסים',
    sortable: true
}]

function userPlanStyles(plan) {
    switch (plan) {
        case 'pro':
            return 'capitalize text-xs select-all bg-green-50 rounded-md px-2 py-1 border border-green-200 text-green-500'
        case 'enterprise':
            return 'capitalize text-xs select-all bg-blue-50 rounded-md px-2 py-1 border border-blue-200  text-blue-500'
        default:
            return 'capitalize text-xs select-all bg-neutral-50 rounded-md px-2 py-1 border'
    }
}

  const workspacePlanLabels = computed(() => ({
    free: t('admin.backoffice.workspaces.plan_free'),
    pro: t('admin.backoffice.workspaces.plan_pro'),
    enterprise: t('admin.backoffice.workspaces.plan_enterprise'),
    trialing: t('admin.backoffice.workspaces.plan_trialing'),
  }))

  function workspacePlanLabel(plan) {
    return workspacePlanLabels.value[plan] || plan
  }

</script>
  