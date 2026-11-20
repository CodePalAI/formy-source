import { computed, getCurrentInstance, onMounted } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { studioApi } from '~/api/studio'
import { studioMockEnabled } from '~/lib/studio/mock/switch'

/**
 * Whether the current workspace may use the Document Studio.
 *
 * Asked once per workspace per session (`GET /studio/{workspace}/access`) and
 * kept for the rest of it: the menu entry renders on every dashboard page, and
 * the answer does not change while someone is working. Any failure counts as
 * "no" for the menu — an entry that leads to an error is worse than none —
 * while the pages tell a refusal (`denied`) apart from a check that could not
 * be made (`failed`), because only the second is worth retrying, and both from
 * a studio closed for now by its power switch (`paused`), which keeps its menu
 * entry so the calm "closed for now" can be found.
 */
export function useStudioGate() {
  const { current: workspace } = useCurrentWorkspace()
  const workspaceId = computed(() => workspace.value?.id ?? null)

  const query = useQuery({
    queryKey: computed(() => ['studio', workspaceId.value, 'access']),
    queryFn: ({ signal }) => studioApi.access(workspaceId.value, { signal }),
    enabled: computed(() => Boolean(workspaceId.value) && import.meta.client),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const status = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode ?? 0))
  const enabled = computed(() => query.data.value?.enabled === true)
  // A read-only member can look but not change anything; absent means allowed.
  const canWrite = computed(() => query.data.value?.can_write !== false)
  // Why it is read-only for everyone, when it is: `contract_ended` once an
  // organisation's contract is past its grace period and only export is left.
  const readOnlyReason = computed(() => query.data.value?.read_only_reason ?? null)
  // The power switch is off and this person is not Formy staff: closed for now, not refused.
  const paused = computed(() => query.data.value?.reason === 'paused')
  const ready = computed(() => Boolean(workspaceId.value) && (query.isSuccess.value || query.isError.value))
  const denied = computed(() => ready.value && !enabled.value && !paused.value && (query.isSuccess.value || [401, 403, 404].includes(status.value)))
  const failed = computed(() => query.isError.value && !denied.value)

  // Development only: the stand-in API is switched in the browser's storage,
  // which the server cannot see, so the badge saying so appears after mount.
  const mock = useState('studio:dev-mock', () => false)
  if (import.meta.dev && getCurrentInstance()) {
    onMounted(() => {
      mock.value = studioMockEnabled()
    })
  }

  return {
    workspace,
    workspaceId,
    query,
    ready,
    enabled,
    canWrite,
    readOnlyReason,
    paused,
    denied,
    failed,
    mock,
    retry: () => query.refetch(),
  }
}
