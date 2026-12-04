export default defineNuxtRouteMiddleware((to) => {
  const { isAuthenticated } = useIsAuthenticated()
  if (!isAuthenticated.value) return

  const { current } = useCurrentWorkspace({ route: to })
  if (current?.value?.is_readonly) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }
})


