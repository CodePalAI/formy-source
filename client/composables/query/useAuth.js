import { useQueryClient, useQuery, useMutation } from '@tanstack/vue-query'
import { authApi } from '~/api/auth'
import { initServiceClients } from '~/composables/useAuthFlow'

export function useAuth() {
  const queryClient = useQueryClient()
  const { handleAuthSuccess, handleManualLogout, handleTwoFactorError } = useAuthFlow()
  const { isAuthenticated } = useIsAuthenticated()

  // Queries
  const user = (options = {}) => {
    return useQuery({
      queryKey: ['user'],
      queryFn: () => authApi.user.get(options),
      onSuccess: (userData) => {
        initServiceClients(userData)
      },
      enabled: () => isAuthenticated.value,
      ...options
    })
  }

  const updateProfile = (options = {}) => {
    return useMutation({
      mutationFn: (data) => authApi.user.updateProfile(data),
      onSuccess: (updatedUser) => {
        // Optimistically update user cache
        queryClient.setQueryData(['user'], (old) => {
          const newData = old ? { ...old, ...updatedUser } : updatedUser
          // Re-initialize service clients with potentially updated data
          initServiceClients(newData)
          return newData
        })
      },
      ...options
    })
  }

  // Mutations


  /**
   * Mark a guided tour as seen. `tour` is one of the keys allowlisted by the
   * API (`dashboard`, `form-builder`); the matching user column is
   * `<tour>_tour_completed_at` with dashes normalised to underscores.
   */
  const completeTour = (tour, options = {}) => {
    const column = `${tour.replace(/-/g, '_')}_tour_completed_at`
    return useMutation({
      mutationFn: () => authApi.user.completeTour(tour),
      onMutate: () => {
        // Optimistic: the tour must never re-trigger while the request is in
        // flight, and a failed write is harmless (worst case it shows once more).
        queryClient.setQueryData(['user'], (old) =>
          old ? { ...old, [column]: new Date().toISOString() } : old
        )
      },
      onSuccess: (updatedUser) => {
        queryClient.setQueryData(['user'], (old) => (old ? { ...old, ...updatedUser } : updatedUser))
      },
      ...options
    })
  }

  /**
   * Claim the once-per-account greeting shown at the top of the create-form
   * wizard. Resolves to the server's verdict: `welcomed` is true only for the
   * request that actually won the write, so a second tab (or a second device)
   * gets a plain wizard instead of a duplicate celebration.
   *
   * No optimistic patch here, unlike `completeTour`. The whole value of this
   * call is the server's answer, and guessing it locally would let both tabs
   * celebrate — exactly the thing it exists to prevent.
   */
  const acknowledgeCreationWelcome = (options = {}) => {
    return useMutation({
      mutationFn: () => authApi.user.acknowledgeCreationWelcome(),
      onSuccess: (response) => {
        const updatedUser = response?.user
        if (!updatedUser) return
        queryClient.setQueryData(['user'], (old) => (old ? { ...old, ...updatedUser } : updatedUser))
      },
      ...options
    })
  }

  /**
   * The owner recognises everything an account claim left in place
   * (ClaimReviewNotice). The server clears the flag and answers with the user.
   */
  const acknowledgeClaimReview = (options = {}) => {
    return useMutation({
      mutationFn: () => authApi.user.acknowledgeClaimReview(),
      onSuccess: (updatedUser) => {
        if (!updatedUser) return
        queryClient.setQueryData(['user'], (old) => (old ? { ...old, ...updatedUser } : updatedUser))
      },
      ...options
    })
  }

  const deleteAccount = (options = {}) => {
    return useMutation({
      mutationFn: () => authApi.user.delete(),
      onSuccess: () => {
        // Clear cached data
        queryClient.clear()
        
        // Handle logout coordination (token clearing + navigation)
        handleManualLogout()
      },
      ...options
    })
  }

  const login = (options = {}) => {
    return useMutation({
      mutationFn: (data) => authApi.login(data),
      onSuccess: (tokenData, variables) => {
        // Cache user data if provided
        if (tokenData.user) {
          queryClient.setQueryData(['user'], tokenData.user)
        } else {
          queryClient.invalidateQueries({ queryKey: ['user'] })
        }
        
        // Invalidate workspaces to refetch with new auth context
        queryClient.invalidateQueries({ queryKey: ['workspaces'] })
        
        // Handle auth flow coordination
        handleAuthSuccess(tokenData, variables?.source || 'credentials')
      },
      onError: (error, variables) => {
        // Check if this is a 2FA requirement (422 with requires_2fa flag)
        const twoFactorData = handleTwoFactorError(error)
        if (twoFactorData) {
          // Handle auth flow coordination (will show 2FA modal)
          handleAuthSuccess(twoFactorData, variables?.source || 'credentials')
          return
        }
        
        // This is a real error, let it propagate
        throw error
      },
      ...options
    })
  }

  const register = (options = {}) => {
    return useMutation({
      mutationFn: (data) => authApi.register(data),
      onSuccess: (tokenData, variables) => {
        // Cache user data if provided
        if (tokenData.user) {
          queryClient.setQueryData(['user'], tokenData.user)
        } else {
          queryClient.invalidateQueries({ queryKey: ['user'] })
        }
        
        // Invalidate workspaces to refetch with new auth context
        queryClient.invalidateQueries({ queryKey: ['workspaces'] })
        
        // Handle auth flow coordination (includes AppSumo license handling)
        handleAuthSuccess(tokenData, variables?.source, true)
      },
      ...options
    })
  }

  const logout = (options = {}) => {
    return useMutation({
      mutationFn: () => authApi.logout(),
      onSuccess: () => {
        // Clear cached data
        queryClient.clear()
        
        // Handle manual logout coordination (token clearing + navigation)
        handleManualLogout()
      },
      onError: (error) => {
        console.error(error)
        // Even if logout API fails, clear local state
        queryClient.clear()
        
        // Handle manual logout coordination (token clearing + navigation)
        handleManualLogout()
      },
      ...options
    })
  }

  const oauthCallback = (options = {}) => {
    return useMutation({
      mutationFn: ({ provider, data }) => authApi.oauth.callback(provider, data),
      onSuccess: (response) => {
        // Cache user data if provided
        if (response.user) {
          queryClient.setQueryData(['user'], response.user)
        } else {
          queryClient.invalidateQueries({ queryKey: ['user'] })
        }
        
        // Invalidate workspaces to refetch with new auth context
        queryClient.invalidateQueries({ queryKey: ['workspaces'] })
        
        // Handle auth flow coordination (token handling done there)
        handleAuthSuccess(response, 'oauth', response.new_user)
      },
      ...options
    })
  }

  const invalidateUser = () => {
    return queryClient.invalidateQueries(['user'])
  }

  return {
    // Queries
    user,
    
    // Mutations
    login,
    register,
    updateProfile,
    completeTour,
    acknowledgeCreationWelcome,
    acknowledgeClaimReview,
    deleteAccount,
    logout,
    oauthCallback,
    
    // Utilities
    invalidateUser
  }
} 