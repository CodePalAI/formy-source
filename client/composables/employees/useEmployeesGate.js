import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { employeesApi } from '~/api/employees'

/**
 * Whether the current workspace has employee onboarding (קליטת עובדים), and
 * what this member's product role lets them do.
 *
 * Asked once per workspace per session (`GET /employees/{workspace}/access`):
 * the sidebar entry and the home card render on every dashboard page and the
 * answer does not change while someone works. Any failure counts as "no" for
 * the entry points; the pages tell a refusal (`denied`) from a check that
 * could not be made (`failed`), because only the second is worth retrying.
 */
export function useEmployeesGate() {
  const { current: workspace } = useCurrentWorkspace()
  const workspaceId = computed(() => workspace.value?.id ?? null)

  const query = useQuery({
    queryKey: computed(() => ['employees', workspaceId.value, 'access']),
    queryFn: ({ signal }) => employeesApi.access(workspaceId.value, { signal }),
    enabled: computed(() => Boolean(workspaceId.value) && import.meta.client),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const status = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode ?? 0))
  const enabled = computed(() => query.data.value?.enabled === true)
  const role = computed(() => query.data.value?.role ?? null)
  const abilities = computed(() => query.data.value?.abilities ?? {})
  const can = (ability) => abilities.value?.[ability] === true
  const ready = computed(() => Boolean(workspaceId.value) && (query.isSuccess.value || query.isError.value))
  const denied = computed(() => ready.value && !enabled.value && (query.isSuccess.value || [401, 403, 404].includes(status.value)))
  const failed = computed(() => query.isError.value && !denied.value)

  return {
    workspace,
    workspaceId,
    query,
    ready,
    enabled,
    role,
    abilities,
    can,
    denied,
    failed,
    retry: () => query.refetch(),
  }
}
