import { useQueryClient } from '@tanstack/vue-query'
import { guardBackofficeRoute } from '~/lib/backoffice/access.js'

export default defineNuxtRouteMiddleware((to) => {
  // Everything that needs Nuxt/Vue injection context must be read before the
  // first `await` inside `guardBackofficeRoute`.
  const { isAuthenticated } = useIsAuthenticated()

  return guardBackofficeRoute(to, {
    role: 'admin',
    statusCode: 403,
    queryClient: useQueryClient(),
    nuxtApp: useNuxtApp(),
    isAuthenticated: isAuthenticated.value,
  })
})
