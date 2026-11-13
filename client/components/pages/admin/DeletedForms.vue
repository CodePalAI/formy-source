<template>
  <AdminCard
    title="טפסים שנמחקו"
    icon="heroicons:trash-16-solid"
  >
    <UTable
      :loading="loading"
      :loading-state="{ icon: 'i-heroicons-arrow-path-20-solid', label: 'טוען...' }"
      :progress="{ color: 'primary', animation: 'carousel' }"
      :empty-state="{ icon: 'i-heroicons-circle-stack-20-solid', label: 'אין פריטים.' }"
      :columns="columns"
      :data="rows"
      class="-mx-6"
    >
      <template #actions-cell="{ row }">
        <UButton
          :loading="restoringForm"
          size="sm"
          color="neutral"
          variant="outline"
          @click.prevent="restoreForm(row.original)"
        >
          שחזור
        </UButton>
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
import { adminApi } from '~/api/admin'

const props = defineProps({
    user: { type: Object, required: true }
})

const loading = ref(true)
const restoringForm = ref(false)
const forms = ref([])
const page = ref(1)
const pageCount = 5

const rows = computed(() => {
    return forms.value.slice((page.value - 1) * pageCount, (page.value) * pageCount)
})
onMounted(() => {
    getDeletedForms()
})

const getDeletedForms = () => {
    loading.value = true
    adminApi.forms.getDeleted(props.user.id).then(data => {
        loading.value = false
        forms.value = data.forms
    }).catch(error => {
        useAlert().error(error.response?.data?.message || error.data?.message || "טעינת הטופסים שנמחקו נכשלה.")
        loading.value = false
    })
}

const restoreForm = ({ slug, definition_revision: expectedRevision }) => {
    return useAlert().confirm(
    "בטוחים שתרצו לשחזר את הטופס הזה?",
        () => {
            restoringForm.value = true
            adminApi.forms.restore(slug, expectedRevision).then(data => {
                restoringForm.value = false
                useAlert().success(data.message)
                getDeletedForms()
            }).catch(error => {
                restoringForm.value = false
                useAlert().error(error.data.message)
            })
        })
}


const columns = [{
    accessorKey: 'id',
    header: 'מזהה'
}, {
    accessorKey: 'slug',
    header: 'מזהה URL',
    sortable: true
}, {
    accessorKey: 'title',
    header: 'כותרת',
    sortable: true
}, {
    accessorKey: 'created_by',
    header: 'נוצר על ידי',
    sortable: true
}, {
    accessorKey: 'deleted_at',
    header: 'נמחק בתאריך',
    sortable: true,
}, {
    id: 'actions',
    header: 'שחזור',
    sortable: false,
}]

</script>
