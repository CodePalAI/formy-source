import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { annualReportsApi } from '~/api/annualReports'

export function useAnnualReportGate() {
  const { current: workspace } = useCurrentWorkspace()
  const workspaceId = computed(() => workspace.value?.id ?? null)

  const query = useQuery({
    queryKey: computed(() => ['annual-reports', workspaceId.value, 'access']),
    queryFn: ({ signal }) => annualReportsApi.access(workspaceId.value, { signal }),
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
  const limits = computed(() => query.data.value?.limits || { max_bytes: 25 * 1024 * 1024, max_pages: 100 })
  const smsAvailable = computed(() => query.data.value?.sms_available === true)
  const statements = computed(() => query.data.value?.statements || null)
  const ready = computed(() => Boolean(workspaceId.value) && (query.isSuccess.value || query.isError.value))
  const denied = computed(() => ready.value && !enabled.value && (query.isSuccess.value || [401, 403, 404].includes(status.value)))
  const failed = computed(() => query.isError.value && !denied.value)

  return {
    workspace,
    workspaceId,
    query,
    ready,
    enabled,
    canWrite,
    limits,
    smsAvailable,
    statements,
    denied,
    failed,
    retry: () => query.refetch(),
  }
}
