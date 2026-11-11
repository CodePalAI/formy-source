import { useQueryClient } from '@tanstack/vue-query'
import { needsPhoneGate, phoneStepNext } from '~/lib/auth/phone-step'
export default defineNuxtRouteMiddleware((to) => {
  const { isAuthenticated } = useCurrentActor()
  if (!isAuthenticated.value) return navigateTo({ name: 'login' })
  if (!needsPhoneGate(useQueryClient().getQueryData(['user']))) return navigateTo(phoneStepNext(to.query.next), { replace: true })
})
