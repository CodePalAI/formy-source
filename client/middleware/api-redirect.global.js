import { apiRedirectTarget } from '~/lib/api-redirect.js'

export default defineNuxtRouteMiddleware((to) => {
  if (import.meta.client) return

  const config = useRuntimeConfig()
  const target = apiRedirectTarget(to.fullPath, config.public.apiBase, config.public.appUrl)
  if (target) {
    return navigateTo(target, {
      redirectCode: 301,
      external: true,
    })
  }
})
