<template>
  <UTooltip
    v-if="compact"
    text="הזדהות כמשתמש"
  >
    <UButton
      icon="i-heroicons-eye-16-solid"
      color="neutral"
      variant="ghost"
      size="sm"
      :loading="loading"
      aria-label="הזדהות כמשתמש"
      @click="impersonate"
    />
  </UTooltip>
  <UButton
    v-else
    icon="i-heroicons-eye-16-solid"
    :loading="loading"
    label="הזדהות כמשתמש"
    @click="impersonate"
  />
</template>

<script setup>

import { useQueryClient } from '@tanstack/vue-query'
import { isPathSegment, pathSegment } from '~/lib/api/path-segment.js'

const props = defineProps({
  user: { type: Object, required: true },
  compact: { type: Boolean, default: false },
  /**
   * Ask before switching accounts. Opt-in so existing call sites keep their
   * current behaviour; the support-desk lookup turns it on because
   * impersonation there is one click away from acting inside somebody else's
   * workspace. The prompt text is supplied by the caller so this component
   * keeps its (currently hard-coded) copy exactly as it was.
   */
  confirm: { type: Boolean, default: false },
  confirmMessage: { type: String, default: '' }
})

const authStore = useAuthStore()
const queryClient = useQueryClient()
const loading = ref(false)

const impersonate = () => {
  if (props.confirm) {
    return useAlert().confirm(
      props.confirmMessage || `להזדהות כ${props.user.name || props.user.email}?`,
      startImpersonating
    )
  }
  return startImpersonating()
}

const startImpersonating = () => {
  if (!isPathSegment(props.user?.id)) return
  loading.value = true
  authStore.startImpersonating()
  opnFetch(`/moderator/impersonate/${pathSegment(props.user.id)}`, { method: 'POST' }).then(async (data) => {
    loading.value = false

    // Save the token with its expiration time.
    authStore.setToken(data.token, data.expires_in)
    await queryClient.invalidateQueries()

    useAlert().success(`עברתם כעת לחשבון של ${props.user.name}.`)
    useRouter().push({ name: 'home' })
  })
    .catch((error) => {
      useAlert().error(error.data?.message || 'לא הצלחנו לעבור לחשבון המשתמש.')
      loading.value = false
    })
}
</script>
