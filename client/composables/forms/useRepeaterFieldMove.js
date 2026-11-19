import { computed, toValue } from 'vue'
import { useWorkingFormStore } from '~/stores/working_form'
import { useFormIntegrations } from '~/composables/query/forms/useFormIntegrations'
import { repeaterMoveMessage } from '~/lib/forms/repeater-move'
import { useAlert } from '~/composables/useAlert'

export function useRepeaterFieldMove(active = true) {
  const store = useWorkingFormStore()
  const { t } = useI18n()
  const { list } = useFormIntegrations()
  const { data: integrations, isError, isFetching, refetch } = list(
    computed(() => store.content?.id),
    { enabled: computed(() => Boolean(toValue(active))
      || Boolean(store.content?.properties?.some(field => field.type === 'repeater'))) },
  )
  const targets = computed(() => store.content?.properties?.filter(field => field.type === 'repeater') || [])

  function check(fieldId, repeaterId) {
    return store.checkFieldMoveToRepeater(fieldId, repeaterId, {
      integrations: store.content?.id ? (isError.value ? undefined : integrations.value) : [],
    })
  }

  function move(fieldId, repeaterId, options = {}) {
    const result = store.moveFieldToRepeater(fieldId, repeaterId, {
      ...options,
      integrations: store.content?.id ? (isError.value ? undefined : integrations.value) : [],
    })
    if (!result.ok) {
      useAlert().error(result.blockers.map(issue => repeaterMoveMessage(t, issue)).join('\n'), 10000, {
        title: t('editor.field_options.repeater.move_failed'),
      })
      return result
    }
    const moveId = store.repeaterMoveHistory?.id
    const moveRevision = store.contentRevision
    useAlert().success(t('editor.field_options.repeater.move_history_help'), 10000, {
      title: t('editor.field_options.repeater.move_moved', { name: result.fieldName, list: result.repeaterName }),
      actions: [{
        label: t('editor.field_options.repeater.move_undo'),
        icon: 'i-material-symbols-undo',
        onClick: () => {
          store.flushHistory?.()
          if (store.repeaterMoveHistory?.id !== moveId || store.contentRevision !== moveRevision) {
            useAlert().error(t('editor.field_options.repeater.move_undo_changed'), 10000)
            return
          }
          store.undo?.()
        },
      }],
    })
    return result
  }

  function openBlocker(issue) {
    if (issue.fieldId) {
      if (issue.repeaterId) store.openSettingsForRepeaterChild(issue.repeaterId, issue.fieldId)
      else store.openSettingsForField({ id: issue.fieldId })
    }
  }

  return {
    targets,
    check,
    move,
    openBlocker,
    message: issue => repeaterMoveMessage(t, issue),
    dependenciesError: isError,
    checking: isFetching,
    retry: refetch,
  }
}
