import { useQueryClient, useQuery } from '@tanstack/vue-query'
import { computed, toValue } from 'vue'
import { formsApi } from '~/api/forms'
import { isFormPathSegment } from '~/lib/forms/form-path-segment.js'
import { useIsAuthenticated } from '~/composables/useAuthFlow'

export const formDetailKey = (scope, slug) => ['forms', scope, 'slug', slug]

/**
 * One form, by slug. `useForms().detail` is this same query.
 *
 * It lives apart from useForms.js because the public form page needs only
 * this, and useForms.js pulls the dashboard caches, plan-trial, presence and
 * email-verification modules into every respondent's first load with it.
 */
export function useFormDetail(slug, options = {}) {
  const { usePrivate = false, enabled = true, requestOptions = {}, ...queryOptions } = options
  const queryClient = useQueryClient()
  const { isAuthenticated } = useIsAuthenticated()
  const scope = usePrivate ? 'private' : 'public'
  const nuxtApp = useNuxtApp()
  const resolvedSlug = computed(() => toValue(slug))

  return useQuery({
    queryKey: computed(() => formDetailKey(scope, resolvedSlug.value)),
    // `runWithContext` because the fetch layer reads the Nuxt app (runtime
    // config, SSR cookies) and an async query function has already lost the
    // instance by the time it runs.
    queryFn: () => nuxtApp.runWithContext(() => {
      if (usePrivate) {
        return formsApi.get(resolvedSlug.value, requestOptions)
      }
      return formsApi.publicGet(resolvedSlug.value, requestOptions)
    }),
    enabled: computed(() => isFormPathSegment(toValue(slug)) && !!toValue(enabled) && (!usePrivate || isAuthenticated.value)),
    onSuccess: (form) => {
      if (form) {
        queryClient.setQueryData(['forms', form.id], form)
        queryClient.setQueryData(formDetailKey(scope, form.slug), form)
      }
    },
    ...queryOptions,
  })
}
