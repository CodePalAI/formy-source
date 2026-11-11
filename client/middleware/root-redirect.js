import { defaultEntryDestination } from '~/lib/auth/default-entry'

const scheduledHydrationRedirects = new WeakSet()

function redirectAfterHydration(nuxtApp, router, actor, fullPath) {
  if (scheduledHydrationRedirects.has(nuxtApp)) return
  scheduledHydrationRedirects.add(nuxtApp)

  let active = true
  const cancel = () => {
    if (!active) return
    active = false
    removeNavigationHook()
    removeErrorHook()
  }
  const removeNavigationHook = nuxtApp.hooks.hookOnce('page:loading:start', cancel)
  const removeErrorHook = nuxtApp.hooks.hookOnce('app:error', cancel)
  onNuxtReady(() => {
    const shouldRedirect = active && !nuxtApp.isHydrating && !nuxtApp.payload.error
      && router.currentRoute.value.fullPath === fullPath
      && (actor.isLocalActorMode.value || actor.isAuthenticated.value)
    cancel()
    if (shouldRedirect) {
      return router.replace(defaultEntryDestination())
        .catch(error => nuxtApp.runWithContext(() => showError(error)))
    }
  })
}

export default defineNuxtRouteMiddleware(async (to) => {
  const { performRedirect } = useSubdomainRedirect()
  
  // Perform redirect with iframe check disabled for root pages
  // (root pages should always redirect regardless of iframe context)
  await performRedirect({ skipIfIframe: false })

  if (import.meta.client && to.path === '/') {
    const actor = useCurrentActor()

    if (actor.isLocalActorMode.value || actor.isAuthenticated.value) {
      const nuxtApp = useNuxtApp()
      if (nuxtApp.isHydrating && nuxtApp.payload.serverRendered) {
        // Middleware must finish before Nuxt can mount the SSR page. Redirect
        // only after Nuxt readiness, leaving pending user navigation priority.
        redirectAfterHydration(nuxtApp, useRouter(), actor, to.fullPath)
        return
      }
      return navigateTo(defaultEntryDestination())
    }
  }
})