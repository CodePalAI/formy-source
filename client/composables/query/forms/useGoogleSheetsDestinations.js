import { useQuery } from '@tanstack/vue-query'
import { computed, unref } from 'vue'
import { formsApi } from '~/api/forms'

/**
 * Reads for the "where should this form write?" step of the Google Sheets setup.
 *
 * Both lists are scoped to one Google account, because the `drive.file` scope
 * only reaches files the app created or the owner explicitly selected — so the account is part of the cache
 * key, not an incidental parameter. Switching accounts must show a different
 * set of spreadsheets, never a stale one.
 */
export function useGoogleSheetsDestinations() {
  /**
   * Spreadsheets this form may join. Answered from Formy's own records, so it
   * is cheap to refresh whenever setup opens. A deleted integration must not
   * leave its destination offered by a previously mounted picker.
   */
  const spreadsheets = (formId, oauthId, options = {}) => {
    const query = useQuery({
      queryKey: computed(() => ['forms', unref(formId), 'integrations', 'google-sheets', 'destinations', unref(oauthId)]),
      queryFn: () => formsApi.integrations.googleSheets.destinations(unref(formId), unref(oauthId)),
      enabled: computed(() => Boolean(unref(formId) && unref(oauthId))),
      staleTime: 0,
      refetchOnMount: 'always',
      ...options,
    })
    return {
      ...query,
      data: computed(() => query.data.value?.spreadsheets),
      picker: computed(() => query.data.value?.picker),
    }
  }

  /**
   * Tabs inside one spreadsheet. This one costs a round trip to Google, so it
   * is only ever asked once a spreadsheet has actually been chosen, and it is
   * not retried on failure: the failures worth surfacing here (file deleted,
   * access revoked) do not recover on a second attempt, and the owner needs to
   * see the message rather than watch a spinner.
   */
  const tabs = (formId, spreadsheetId, oauthId, options = {}) => {
    return useQuery({
      queryKey: computed(() => ['forms', unref(formId), 'integrations', 'google-sheets', 'tabs', unref(oauthId), unref(spreadsheetId)]),
      queryFn: () => formsApi.integrations.googleSheets.sheets(unref(formId), unref(spreadsheetId), unref(oauthId)),
      enabled: computed(() => Boolean(unref(formId) && unref(spreadsheetId) && unref(oauthId))),
      retry: false,
      staleTime: 0,
      refetchOnMount: 'always',
      ...options,
    })
  }

  return { spreadsheets, tabs }
}
