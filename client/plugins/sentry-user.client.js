import { setUser } from '@sentry/core'
import { watchSentryUser } from '~/lib/sentry/userContext'
import { anonymousVisitorUser } from '~/lib/sentry/anonymousVisitor'

export default defineNuxtPlugin(() => {
  // Set identity before events are captured, not from beforeSend after the
  // event snapshot already exists. Never attach email, names, or form content.
  // A visitor with no account gets a random id for this visit only.
  const stop = watchSentryUser({
    actor: useCurrentActor(),
    auth: useAuthStore(),
    setUser,
    anonymousUser: anonymousVisitorUser,
  })

  if (import.meta.hot) import.meta.hot.dispose(stop)
})
