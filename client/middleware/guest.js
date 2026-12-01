export default defineNuxtRouteMiddleware(() => {
  const { isAuthenticated, isLocalActorMode } = useCurrentActor()
  if (isLocalActorMode.value || isAuthenticated.value) {
    return navigateTo({ name: "home" })
  }
})
