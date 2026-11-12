import { computed, onMounted, ref } from 'vue'

export function useMarketingCtaAuth({ isAuthenticated, isLocalActorMode }) {
  const mounted = ref(false)
  onMounted(() => { mounted.value = true })

  // Personalized links must initially match cached anonymous HTML.
  return computed(() => isLocalActorMode.value || (mounted.value && isAuthenticated.value))
}
