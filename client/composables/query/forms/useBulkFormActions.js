import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import { applySignedAllowanceToCache } from '~/lib/billing/signed-allowance.js'

/**
 * Dashboard redesign — multi-select bulk operations over workspace forms.
 *
 * Server actions: `trash | publish | draft | pin | unpin | move | tag`. The
 * response reports `{ updated, failed }`; callers surface partial failures
 * (e.g. a plan-quota block on bulk publish). On success we invalidate the
 * forms list so counts / stats / ordering all re-derive from the server.
 */
export function useBulkFormActions() {
  const queryClient = useQueryClient()

  const run = (options = {}) => {
    return useMutation({
      mutationFn: ({ workspaceId, action, ids, expectedRevisions, folderId = null, tag = null }) =>
        formsApi.bulk(workspaceId, {
          action,
          ids,
          folder_id: folderId,
          tag,
          expected_revisions: expectedRevisions,
        }),
      onSuccess: (data, { workspaceId, action } = {}) => {
        if (workspaceId) {
          queryClient.invalidateQueries({ queryKey: ['forms', 'list', workspaceId] })
          queryClient.invalidateQueries({ queryKey: ['folders', workspaceId] })
          if (action === 'trash') {
            queryClient.invalidateQueries({ queryKey: ['workspace-activity', workspaceId] })
          }
          // Publishing forms that collect signatures states the account's
          // signed-document balance; the cached workspace takes the fresh one.
          if (action === 'publish') applySignedAllowanceToCache(queryClient, workspaceId, data?.signed_allowance)
        }
      },
      ...options,
    })
  }

  return { run }
}
