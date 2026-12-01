import { computed, watch } from 'vue'
import {
  getPublicFormResponseStatus,
  PUBLIC_FORM_RETRY_AFTER_SECONDS,
} from '~/lib/forms/public-form-loading.js'

export function useTemplateRequestState(query, key, { catalog = false } = {}) {
  const retainedStatus = useState(`template-request-error:${key}`, () => null)

  watch([query.data, query.error, query.isSuccess], ([data, error, isSuccess]) => {
    if (data || isSuccess) {
      retainedStatus.value = null
    } else if (error) {
      retainedStatus.value = catalog ? 503 : getPublicFormResponseStatus(error)
    }
  }, { immediate: true })

  const status = computed(() => query.data.value ? null : retainedStatus.value)
  const unavailable = computed(() => status.value === 503)

  if (import.meta.server && status.value) {
    setResponseStatus(
      useRequestEvent(),
      status.value,
      unavailable.value ? 'Service Unavailable' : 'Template Not Found',
    )
    useResponseHeader('cache-control').value = 'no-store'
    if (unavailable.value) {
      useResponseHeader('retry-after').value = String(PUBLIC_FORM_RETRY_AFTER_SECONDS)
    }
  }

  return { unavailable, status }
}
