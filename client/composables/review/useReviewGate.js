import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { reviewApi } from '~/api/review'

/**
 * Whether the current workspace may use "עין שנייה".
 *
 * Asked once per workspace per session (`GET /review/{workspace}/access`):
 * the menu entry renders on every dashboard page and the answer does not
 * change while someone works. Any failure counts as "no" for the menu; the
 * pages tell a refusal (`denied`) from a check that could not be made
 * (`failed`), because only the second is worth retrying. While Studio's
 * power switch is off (`paused`), everything already checked stays open and
 * only new checks wait: the shell says so and the pages turn them off.
 */
export function useReviewGate() {
  const { current: workspace } = useCurrentWorkspace()
  const workspaceId = computed(() => workspace.value?.id ?? null)

  const query = useQuery({
    queryKey: computed(() => ['review', workspaceId.value, 'access']),
    queryFn: ({ signal }) => reviewApi.access(workspaceId.value, { signal }),
    enabled: computed(() => Boolean(workspaceId.value) && import.meta.client),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const status = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode ?? 0))
  const enabled = computed(() => query.data.value?.enabled === true)
  const canWrite = computed(() => query.data.value?.can_write !== false)
  const paused = computed(() => enabled.value && query.data.value?.paused === true)
  // A new check (a drop, a recheck, a retry) needs write access and the switch not off.
  const canCheck = computed(() => canWrite.value && !paused.value)
  const limits = computed(() => ({
    retentionDays: query.data.value?.retention_days ?? 30,
    maxPages: query.data.value?.max_pages ?? 12,
    maxFiles: query.data.value?.max_files ?? 40,
    maxFileMb: query.data.value?.max_file_mb ?? 25,
  }))
  const ready = computed(() => Boolean(workspaceId.value) && (query.isSuccess.value || query.isError.value))
  const denied = computed(() => ready.value && !enabled.value && (query.isSuccess.value || [401, 403, 404].includes(status.value)))
  const failed = computed(() => query.isError.value && !denied.value)

  return { workspace, workspaceId, query, ready, enabled, canWrite, paused, canCheck, limits, denied, failed, retry: () => query.refetch() }
}
