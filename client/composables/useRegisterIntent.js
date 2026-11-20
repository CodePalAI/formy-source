import { computed, onMounted, ref } from 'vue'
import { resolveRegisterIntent } from '~/lib/auth/register-intent'

/**
 * The register page's inbound context (see `lib/auth/register-intent.js`).
 *
 * The URL part is known on the server, so a template or plan arrival is in the
 * first HTML. The first-touch cookie is read only after mount: /register is
 * cached per URL (`swr`), so the server render must never depend on a
 * visitor's cookie.
 */
export function useRegisterIntent() {
  const route = useRoute()
  const { attribution } = useAttribution()
  const mounted = ref(false)

  onMounted(() => {
    mounted.value = true
  })

  return computed(() => resolveRegisterIntent({
    fullPath: route.fullPath,
    attribution: mounted.value ? attribution?.value : null,
  }))
}
