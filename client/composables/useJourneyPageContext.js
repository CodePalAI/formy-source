/**
 * Public loaders publish only a server-issued write proof, never form contents.
 * Existing private query results are observed separately without new fetches.
 */
export function useJourneyPageContext(proof) {
  const route = useRoute()
  const state = useState('journey-page-context', () => null)
  watch(proof, (value) => {
    state.value = typeof value === 'string' ? { path: route.path, proof: value } : null
  }, { immediate: true })
  onBeforeUnmount(() => {
    if (state.value?.path === route.path) state.value = null
  })
}
