import { useQueryClient } from '@tanstack/vue-query'
import { guardBackofficeRoute } from '~/lib/backoffice/access.js'

export default defineNuxtRouteMiddleware((to) => {
  // Everything that needs Nuxt/Vue injection context must be read before the
  // first `await` inside `guardBackofficeRoute`.
  const { isAuthenticated } = useIsAuthenticated()

  return guardBackofficeRoute(to, {
    role: 'moderator',
    // 404 rather than 403 so the moderator tooling stays unadvertised.
    statusCode: 404,
    queryClient: useQueryClient(),
    nuxtApp: useNuxtApp(),
    isAuthenticated: isAuthenticated.value,
  })
})
