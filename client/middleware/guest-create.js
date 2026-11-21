/**
 * Guest guard for the guest form builder.
 *
 * Same intent as the shared `guest` middleware, but with a different landing
 * spot for signed-in users. Several public, SWR-cached marketing surfaces
 * (`/templates`, the 404-form page, …) link to `forms-create-guest`
 * unconditionally, because their HTML is shared between visitors and therefore
 * cannot branch on auth state at render time. Sending an authenticated visitor
 * to `home` turns those CTAs into dead clicks — the button appears to do
 * nothing except drop the user on the dashboard. Routing them to the real
 * builder instead honours the intent of the click.
 *
 * The query string is carried over so `?template=…` and friends survive.
 */
export default defineNuxtRouteMiddleware((to) => {
  const { isAuthenticated, isLocalActorMode } = useCurrentActor()
  if (isLocalActorMode.value || isAuthenticated.value) {
    return navigateTo({ name: "forms-create", query: to.query })
  }
})
