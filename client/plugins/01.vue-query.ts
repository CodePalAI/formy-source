import '~/lib/ensure-server-local-storage'

import type {
  DehydratedState,
  VueQueryPluginOptions,
} from '@tanstack/vue-query'
import {
  VueQueryPlugin,
  QueryClient,
  hydrate,
  dehydrate,
} from '@tanstack/vue-query'
// Nuxt 3 app aliases
import { useState } from '#app'
import { shouldRetryApiMutation, shouldRetryApiQuery } from '~/lib/api-retry.js'
import { defaultQueryGcTime } from '~/lib/query/gc-time.js'

export default defineNuxtPlugin((nuxt) => {
  const vueQueryState = useState<DehydratedState | null>('vue-query')

  // Modify your Vue Query global settings here
  const queryClient = new QueryClient({
    defaultOptions: { 
      queries: { 
        staleTime: 5 * 60 * 1000, // 5 minutes
        // 10 minutes in the browser; never on the server, where a gcTime timer
        // keeps each rendered request in memory (see lib/query/gc-time.js).
        gcTime: defaultQueryGcTime({ server: import.meta.server }),
        retry: shouldRetryApiQuery,
        refetchOnWindowFocus: false,
        refetchOnReconnect: 'always'
      },
      mutations: {
        retry: shouldRetryApiMutation
      }
    },
  })
  const options: VueQueryPluginOptions = {
    queryClient,
    // The devtools plugin touches localStorage during initialization. Keep it
    // client-only so SSR stays compatible with Node runtimes that do not
    // expose localStorage unless launched with a dedicated backing file.
    enableDevtoolsV6Plugin: import.meta.client,
  }

  nuxt.vueApp.use(VueQueryPlugin, options)

  if (import.meta.server) {
    nuxt.hooks.hook('app:rendered', () => {
      vueQueryState.value = dehydrate(queryClient)
    })
  }

  if (import.meta.client) {
    // Hydrate immediately so that route middleware can access cached data
    hydrate(queryClient, vueQueryState.value)

    // Still keep the hook for safety in case Nuxt re-creates app (e.g., HMR)
    nuxt.hooks.hook('app:created', () => {
      hydrate(queryClient, vueQueryState.value)
    })
  }
}) 