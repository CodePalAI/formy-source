import { toValue } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import { chooseGoogleSpreadsheet, loadGooglePicker } from '~/lib/integrations/googlePicker'
import { readableServerMessage } from '~/lib/server-message'

export function useGoogleSheetsPicker(formId, oauthId) {
  const { t, locale } = useI18n()
  const queryClient = useQueryClient()
  const phase = ref(null)
  const error = ref(null)
  const dialogOpen = ref(false)
  let controller

  function cancel() {
    controller?.abort()
    controller = null
    phase.value = null
    dialogOpen.value = false
    error.value = null
  }
  watch([() => toValue(formId), () => toValue(oauthId)], cancel)
  onScopeDispose(cancel)

  function choose() {
    if (phase.value) return Promise.resolve(null)
    error.value = null
    phase.value = 'loading'
    const request = new AbortController()
    controller = request
    const form = toValue(formId)
    const account = toValue(oauthId)
    // Tokens stay inside this call, never in the query cache or browser storage.
    return Promise.all([
      loadGooglePicker(),
      formsApi.integrations.googleSheets.pickerSession(form, account, { signal: request.signal }),
    ]).then(([picker, session]) => {
      if (request.signal.aborted) return null
      dialogOpen.value = true
      phase.value = 'choosing'
      return nextTick().then(() => chooseGoogleSpreadsheet(picker, session, {
        locale: locale.value,
        title: t('integrations.google_sheets.picker_title'),
        signal: request.signal,
      }))
    }).then(id => {
      if (request.signal.aborted || !id) return null
      dialogOpen.value = false
      phase.value = 'checking'
      return formsApi.integrations.googleSheets.pickerSelection(form, account, id, { signal: request.signal })
        .then(response => {
          if (request.signal.aborted) return null
          const file = response.spreadsheet
          if (!file?.spreadsheet_id) throw new Error('Missing verified spreadsheet')
          const key = ['forms', form, 'integrations', 'google-sheets', 'destinations', account]
          return queryClient.cancelQueries({ queryKey: key, exact: true }).then(() => {
            if (request.signal.aborted) return null
            queryClient.setQueryData(key, previous => ({
              ...previous,
              spreadsheets: [
                ...(previous?.spreadsheets ?? []).filter(item => item.spreadsheet_id !== file.spreadsheet_id),
                file,
              ],
            }))
            return file.spreadsheet_id
          })
        })
    }).catch(reason => {
      if (!request.signal.aborted) {
        error.value = readableServerMessage(reason, { locale: locale.value })
          || t('integrations.google_sheets.picker_error')
      }
      return null
    }).finally(() => {
      if (controller === request) {
        phase.value = null
        dialogOpen.value = false
        controller = null
      }
    })
  }
  return { choose, phase, error, dialogOpen, cancel }
}
