import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import { useFormsListCache } from './useFormsList'

/**
 * Dashboard redesign — toggle a form's "favourite" (pinned) state.
 *
 * Optimistically flips `pinned_at` across every active forms-list variant so
 * the star fills instantly, then invalidates the list on settle so the server
 * re-derives the pinned-first ordering. Rolls back on error.
 */
export function useFormFavorite() {
  const queryClient = useQueryClient()
  const listCache = useFormsListCache()

  const toggle = (options = {}) => {
    return useMutation({
      mutationFn: ({ id }) => formsApi.togglePin(id),
      onMutate: async ({ id, workspaceId, pinnedAt }) => {
        if (!workspaceId) return {}
        await listCache.cancelInFlight(workspaceId)
        const snap = listCache.snapshot(workspaceId)
        listCache.update(workspaceId, {
          id,
          pinned_at: pinnedAt ? null : new Date().toISOString(),
        })
        return { snap, workspaceId }
      },
      onError: (_err, _vars, ctx) => {
        if (ctx?.snap) listCache.restore(ctx.snap)
      },
      onSettled: (_data, _err, { workspaceId } = {}) => {
        if (workspaceId) {
          queryClient.invalidateQueries({ queryKey: ['forms', 'list', workspaceId] })
        }
      },
      ...options,
    })
  }

  return { toggle }
}
