import { watch } from 'vue'

export function useFormFieldSelection(workingFormStore) {
  // The inspector outlives the field list when the author switches to Design.
  // Reconcile identity here, before an action selects its new/duplicated field.
  return watch(() => workingFormStore.content?.properties, (nextFields, previousFields) => {
    const index = workingFormStore.selectedFieldIndex
    const selectedId = previousFields?.[index]?.id
    if (!selectedId) return

    const nextIndex = nextFields?.findIndex(field => field.id === selectedId) ?? -1
    if (nextIndex !== -1) {
      if (nextIndex !== index) {
        if (workingFormStore.showEditFieldSidebar) {
          workingFormStore.openSettingsForField(nextIndex)
        } else {
          workingFormStore.setEditingField(nextIndex)
        }
      }
    } else if (workingFormStore.showEditFieldSidebar) {
      workingFormStore.closeAllSidebars()
    } else {
      workingFormStore.selectedFieldIndex = null
    }
  }, { flush: 'sync' })
}
