import cloneDeep from '~/lib/cloneDeep'
import { computed, reactive, ref, toValue, watch } from 'vue'
import { readEmailAudience } from '~/lib/backoffice/email-campaign.js'

export function useEmailAudiencePreview(audience, mutation, errorMessage) {
  const empty = () => ({
    count: null, sample: [], matched_count: null, eligible_count: null, excluded_count: null,
    category: null, excluded_by_reason: {}, recipients: null, read_at: null,
  })
  const preview = reactive(empty())
  const previewError = ref('')
  const previewing = ref(false)
  const signature = computed(() => JSON.stringify(toValue(audience)))
  let token = 0

  watch(signature, () => {
    token++
    Object.assign(preview, empty())
    previewError.value = ''
    previewing.value = false
  }, { flush: 'sync' })

  function runPreview(inspection = {}) {
    const requested = ++token
    const payload = cloneDeep({ ...toValue(audience), ...inspection })
    previewing.value = true
    previewError.value = ''
    Object.assign(preview, empty())

    return mutation.mutateAsync(payload)
      .then((result) => {
        if (requested !== token) return
        const response = readEmailAudience(result, Boolean(payload.template_key))
        Object.assign(preview, response, { read_at: new Date().toISOString() })
      })
      .catch((error) => {
        if (requested !== token) return
        previewError.value = error?.data?.message || toValue(errorMessage)
      })
      .finally(() => {
        if (requested === token) previewing.value = false
      })
  }

  return { preview, previewError, previewing, runPreview }
}
