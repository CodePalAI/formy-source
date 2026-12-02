import { getCurrentInstance } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'

/**
 * Keeps the cached user's `has_forms` honest.
 *
 * Default post-auth landing reads that flag: an account with no forms is taken
 * straight to form creation, an account with forms lands on the dashboard. The
 * server computes it across every workspace the account can reach, and the
 * client only learns a new value when the `['user']` query refetches — which,
 * with window-focus refetching switched off globally, can be "not this
 * session". Left alone, someone who just built their first form still looks
 * form-less for the rest of the visit and gets pushed back into creation.
 *
 * Creation is knowable locally, so it patches the cache with no round trip.
 * Deletion is not: only the server knows whether the form just removed was the
 * last one anywhere, so that path invalidates and lets the query answer.
 *
 * Resolving the client is deliberately forgiving. This is a cache courtesy
 * bolted onto flows whose real job is elsewhere, so a component mounted without
 * a query provider — a test harness, a standalone island — should render, not
 * throw on a bookkeeping detail it never asked for.
 */
export function useFormPresence() {
  const queryClient = resolveQueryClient()

  const markHasForms = () => {
    queryClient?.setQueryData(['user'], (old) => (
      old && old.has_forms !== true ? { ...old, has_forms: true } : old
    ))
  }

  const refreshFormPresence = () => {
    queryClient?.invalidateQueries({ queryKey: ['user'] })
  }

  return { markHasForms, refreshFormPresence }
}

function resolveQueryClient() {
  if (!getCurrentInstance()) return null

  try {
    return useQueryClient()
  } catch {
    return null
  }
}
