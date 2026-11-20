import { resolveInternalNavigationRef } from '~/lib/seo/internal-ref.js'

export function useInternalNavigationRef() {
  const route = useRoute()
  const router = useRouter()

  return computed(() => {
    // Make history state reactive across navigations whose clean URL is unchanged.
    void route.fullPath

    return resolveInternalNavigationRef({
      queryRef: route.query.ref,
      historyState: router.options.history.state,
    })
  })
}
