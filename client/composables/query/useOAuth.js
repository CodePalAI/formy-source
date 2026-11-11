import { useQueryClient, useQuery, useMutation } from '@tanstack/vue-query'
import { oauthApi } from '~/api/oauth'
import { WindowMessageTypes, useWindowMessage } from '~/composables/useWindowMessage'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'
import { readableServerMessage } from '~/lib/server-message.js'
import { buildAuthIntention } from '~/lib/auth/template-intent'
import { signupRefForSearch } from '~/lib/auth/credited-ref'

export function useOAuth() {
  const queryClient = useQueryClient()
  const alert = useAlert()

  // Constants
  const googleDrivePermissionFileScope = 'https://www.googleapis.com/auth/drive.file'

  /**
   * Signing in with Google grants `openid profile email` and nothing else, so an
   * account can be genuinely connected and still be unable to touch a
   * spreadsheet or a folder. Every Google integration has to make the same
   * distinction, so it is asked in one place.
   */
  const canUseGoogleFiles = provider =>
    Boolean(provider) && (provider.scopes || []).includes(googleDrivePermissionFileScope)

  // Reactive flag refs so `services.value[i].enabled` and the provider-list
  // query enablement stay in sync with `invalidateFlags()` refreshes.
  const googleAuthEnabled = useFeatureFlagRef('services.google.auth', false)
  const facebookAuthEnabled = useFeatureFlagRef('services.facebook.auth', false)
  const appleAuthEnabled = useFeatureFlagRef('services.apple.auth', false)
  // The publishable key alone only proves the respondent's browser could render
  // Stripe Elements; connecting an account is an OAuth handshake that needs the
  // Connect client credentials too. `payments.enabled` requires all four, so a
  // deployment holding a partial set no longer offers a connect button that
  // bounces off Stripe with an empty client_id.
  const stripeEnabled = useFeatureFlagRef('payments.enabled', false)
  const telegramEnabled = useFeatureFlagRef('services.telegram.bot_id', false)

  // Service definitions.
  //
  // This registry serves two distinct surfaces, and the difference matters:
  //
  //  - components/users/settings/ConnectionModal.vue renders it as *connectable
  //    tiles*, and every tile posts `intent: 'integration'`.
  //  - components/users/settings/Connections.vue looks entries up by name to
  //    put an icon and a title on rows that already exist in `oauth_providers`.
  //
  // Facebook and Apple are sign-in only — OAuthProviderService::supportsIntent()
  // rejects the integration intent with a 400 — but each writes an
  // `oauth_providers` row on every sign-in, so the second surface has to know
  // about them or the Connections tab renders `<Icon :name="undefined">` and
  // throws. Hence `auth_only`: present for display, absent from anything
  // connectable.
  //
  // The social sign-in buttons never read this list at all: guestConnect()
  // calls oauthApi.redirect() with `intent: 'auth'` directly.
  const services = computed(() => {
    return [
      {
        name: 'google',
        title: 'Google',
        icon: 'tabler:brand-google',
        enabled: Boolean(googleAuthEnabled.value),
        auth_type: 'redirect'
      },
      {
        name: 'facebook',
        title: 'Facebook',
        icon: 'tabler:brand-facebook',
        enabled: Boolean(facebookAuthEnabled.value),
        auth_type: 'redirect',
        auth_only: true
      },
      {
        name: 'apple',
        title: 'Apple',
        icon: 'tabler:brand-apple',
        enabled: Boolean(appleAuthEnabled.value),
        auth_type: 'redirect',
        auth_only: true
      },
      {
        name: 'stripe',
        title: 'Stripe',
        icon: 'tabler:brand-stripe',
        enabled: Boolean(stripeEnabled.value),
        auth_type: 'redirect'
      },
      {
        name: 'telegram',
        title: 'Telegram',
        icon: 'tabler:brand-telegram',
        enabled: Boolean(telegramEnabled.value),
        auth_type: 'widget',
        widget_file: 'TelegramWidget'
      }
    ]
  })

  // Utility to get service configuration
  const getService = (service) => {
    return services.value.find((item) => item.name === service)
  }

  // The subset a user can actually connect an account for. Sign-in-only
  // providers are in `services` for display purposes only; offering one here
  // would be a tile that always fails with `unsupported_intent`.
  const connectableServices = computed(
    () => services.value.filter((service) => !service.auth_only),
  )

  // Enhanced error handling for OAuth operations
  const handleOAuthError = (error) => {
    const message = readableServerMessage(error)
    alert.error(message ?? "לא הצלחנו לחבר את החשבון. נסו שוב.")
  }

  // Popup utilities
  const popupFeatures = 'width=600,height=700,left=100,top=100,resizable=yes,scrollbars=yes'

  const preOpenPopupIfNeeded = (shouldOpenInNewTab, service) => {
    if (!shouldOpenInNewTab) return null
    const popupWindow = window.open('', 'oauth_popup_' + service, popupFeatures)
    if (!popupWindow) {
      alert.error('החלון הקופץ נחסם. אפשרו חלונות קופצים ונסו שוב.')
      return null
    }
    try { popupWindow.document.title = 'מתחבר…' } catch { /* ignore */ }
    return popupWindow
  }

  const navigatePopupOrFallback = (popupWindow, targetUrl, service) => {
    if (popupWindow && !popupWindow.closed) {
      try { popupWindow.location.replace(targetUrl) } catch { popupWindow.location.href = targetUrl }
      return true
    }
    const fallbackPopup = window.open(targetUrl, 'oauth_popup_' + service, popupFeatures)
    if (!fallbackPopup) {
      alert.error('החלון הקופץ נחסם. אפשרו חלונות קופצים ונסו שוב.')
      return false
    }
    return true
  }

  const safelyClosePopup = (popupWindow) => {
    if (popupWindow && !popupWindow.closed) {
      try { popupWindow.close() } catch { /* ignore */ }
    }
  }

  // Queries
  const providers = (options = {}) => {
    return useQuery({
      queryKey: ['oauth', 'providers'],
      queryFn: () => oauthApi.list(options),
      onSuccess: (data) => {
        data?.forEach(provider => {
          queryClient.setQueryData(['oauth', 'providers', provider.id], provider)
        })
      },
      ...options
    })
  }

  const provider = (providerId, options = {}) => {
    return useQuery({
      queryKey: ['oauth', 'providers', providerId],
      queryFn: () => {
        // Since there's no individual get endpoint, we get from the cached list
        const cachedProviders = queryClient.getQueryData(['oauth', 'providers'])
        return cachedProviders?.find(p => p.id === providerId) || null
      },
      enabled: !!providerId,
      ...options
    })
  }

  // Enhanced connect method with redirect/newtab/autoClose support
  const connect = (service, redirect = false, newtab = false, autoClose = false, additionalData = {}) => {
    const serviceConfig = getService(service)
    
    if (serviceConfig && serviceConfig.auth_type && serviceConfig.auth_type !== 'redirect') {
      return Promise.resolve()
    }

    const intention = redirect ? new URL(window.location.href).pathname : undefined
    // If opening in new tab, open synchronously to avoid popup blockers
    const popupWindow = preOpenPopupIfNeeded(newtab, service)
    
    return oauthApi.connect(service, {
      ...(intention && { intention }),
      autoClose: autoClose,
      ...additionalData
    })
      .then((data) => {
        if (newtab) {
          navigatePopupOrFallback(popupWindow, data.url, service)
        } else {
          window.location.href = data.url
        }
      })
      .catch((error) => {
        // If we opened a window but failed to get URL, close the placeholder to avoid dangling blank window
        safelyClosePopup(popupWindow)
        handleOAuthError(error)
      })
  }

  // Guest connect method.
  //
  // `popup: false` runs the provider as a full-page redirect instead. In-app
  // browsers (Facebook, Instagram, TikTok…) either refuse `window.open` or
  // open it as a new page with no opener, which strands the popup flow; the
  // callback page finishes a redirect on its own (no opener, so it signs in
  // and navigates locally with the intention the API stored).
  const guestConnect = (service, redirect = false, additionalData = {}, { popup = true } = {}) => {
    const intention = buildAuthIntention(window.location.pathname + window.location.search)

    // Open synchronously to avoid popup blockers
    const popupWindow = popup ? preOpenPopupIfNeeded(true, service) : null

    return oauthApi.redirect(service, {
      ...redirect ? { intention } : {},
      signup_ref: signupRefForSearch(window.location.search),
      ...additionalData,
      acquisition: useAttribution().getPayload()
    })
      .then((data) => {
        if (!popup) {
          window.location.assign(data.url)
          return
        }
        navigatePopupOrFallback(popupWindow, data.url, service)
      })
      .catch((error) => {
        safelyClosePopup(popupWindow)
        handleOAuthError(error)
      })
  }

  // Mutation for connect (programmatic)
  const connectMutation = (options = {}) => {
    return useMutation({
      mutationFn: ({ service, data }) => oauthApi.connect(service, data),
      onSuccess: (newProvider) => {
      // Add to providers list
      queryClient.setQueryData(['oauth', 'providers'], (old) => {
        if (!old) return [newProvider]
        if (!Array.isArray(old)) return [newProvider]
        // Update if exists, add if new
        const existingIndex = old.findIndex(p => p.service === newProvider.service)
        if (existingIndex >= 0) {
          const updated = [...old]
          updated[existingIndex] = newProvider
          return updated
        }
        return [...old, newProvider]
      })
      // Cache individual provider
      queryClient.setQueryData(['oauth', 'providers', newProvider.id], newProvider)
      },
      ...options
    })
  }

  const callback = (options = {}) => {
    return useMutation({
      mutationFn: ({ service, data }) => oauthApi.callback(service, data),
      onSuccess: (updatedProvider) => {
      // Update provider in cache
      queryClient.setQueryData(['oauth', 'providers', updatedProvider.id], updatedProvider)
      
      // Update providers list
      queryClient.setQueryData(['oauth', 'providers'], (old) => {
        if (!old) return [updatedProvider]
        if (!Array.isArray(old)) return old
        return old.map(provider =>
          provider.id === updatedProvider.id ? { ...provider, ...updatedProvider } : provider
        )
      })
      },
      ...options
    })
  }

  const widgetCallback = (options = {}) => {
    return useMutation({
      mutationFn: ({ service, data }) => oauthApi.widgetCallback(service, data),
      onSuccess: (response) => {
       if (response.provider) {
          const updatedProvider = response.provider
          // Update provider in cache
          queryClient.setQueryData(['oauth', 'providers', updatedProvider.id], updatedProvider)
          
          // Update providers list
          queryClient.setQueryData(['oauth', 'providers'], (old) => {
            if (!old) return [updatedProvider]
            if (!Array.isArray(old)) return old
            const existingIndex = old.findIndex(provider => provider.id === updatedProvider.id)
            if (existingIndex >= 0) {
              // Update existing
              const updated = [...old]
              updated[existingIndex] = { ...old[existingIndex], ...updatedProvider }
              return updated
            }
            // Add as new if not found
            return [...old, updatedProvider]
          })
        }
      },
      ...options
    })
  }

  const remove = (options = {}) => {
    return useMutation({
      mutationFn: (providerId) => oauthApi.delete(providerId),
      onSuccess: (_, deletedProviderId) => {
      // Remove from individual cache
      queryClient.removeQueries({ queryKey: ['oauth', 'providers', deletedProviderId] } )
      
      // Remove from providers list
      queryClient.setQueryData(['oauth', 'providers'], (old) => {
        if (!Array.isArray(old)) return old
        return old.filter(provider => provider.id !== deletedProviderId)
      })
      },
      ...options
    })
  }

  const redirect = (options = {}) => {
    return useMutation({
      mutationFn: ({ provider, data }) => oauthApi.redirect(provider, data),
      // This mutation typically redirects to OAuth provider, so no cache update needed
      ...options
    })
  }

  // Window message integration for cache invalidation
  onMounted(() => {
    // Listen for OAuth provider connections to invalidate cache
    const windowMessage = useWindowMessage(WindowMessageTypes.OAUTH_PROVIDER_CONNECTED)
    
    windowMessage.listen((_event) => {
      // Invalidate providers cache when OAuth connection completes
      invalidateProviders()
    }, {
      useMessageChannel: false,
      acknowledge: false
    })
  })

  // Utility functions
  const invalidateProviders = () => {
    queryClient.invalidateQueries({ queryKey: ['oauth', 'providers'] })
  }

  const invalidateProvider = (providerId) => {
    queryClient.invalidateQueries({ queryKey: ['oauth', 'providers', providerId] })
  }

  const getProviderByService = (service) => {
    const providers = queryClient.getQueryData(['oauth', 'providers'])
    return providers?.find(p => p.service === service) || null
  }

  // Fetch providers method (wrapper for the query)
  const fetchOAuthProviders = () => {
    return queryClient.fetchQuery({
      queryKey: ['oauth', 'providers'],
      queryFn: () => oauthApi.list()
    })
  }

  return {
    // Constants
    googleDrivePermissionFileScope,
    canUseGoogleFiles,
    
    // Service definitions
    services,
    connectableServices,
    getService,
    
    // Queries
    providers,
    provider,
    
    // Enhanced connect methods
    connect,
    guestConnect,
    fetchOAuthProviders,
    
    // Mutations
    connectMutation,
    callback,
    widgetCallback,
    remove,
    redirect,
    
    // Utilities
    invalidateProviders,
    invalidateProvider,
    getProviderByService
  }
} 