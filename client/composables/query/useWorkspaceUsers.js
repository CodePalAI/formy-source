import { useQueryClient, useQuery, useMutation } from '@tanstack/vue-query'
import { unref, computed } from 'vue'
import { workspaceApi } from '~/api/workspace'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'
import { withCapturedMutationVariables, withOriginalVariables } from '~/lib/query/captured-mutation'

export function useWorkspaceUsers() {
  const queryClient = useQueryClient()
  // Left as a bare global on purpose. `useAppStore` is NOT imported by path
  // here, unlike in `useCurrentWorkspace.js`, because
  // `test/nuxt/workspace-member-query-consistency.spec.ts` stubs it with
  // `vi.stubGlobal`, which only intercepts a global. Adding the import to make
  // the two files consistent silently bypasses that stub and fails 27 cases.
  const appStore = useAppStore()

  const createMutation = (workspaceId, mutationFn, invalidate, options = {}) => {
    const callbacks = withOriginalVariables(options)
    const mutation = useMutation({
      ...callbacks,
      mutationFn: request => mutationFn(request.workspaceId, request.variables),
      onSuccess: (response, request, ...args) => invalidate(request.workspaceId)
        .then(() => callbacks.onSuccess?.(response, request, ...args)),
    })
    // Capture before onMutate or retries, which can outlive the active workspace.
    const capture = variables => ({
      workspaceId: unref(variables?.workspaceId ?? workspaceId),
      variables,
    })

    return withCapturedMutationVariables(mutation, capture)
  }

  // Queries
  const users = (workspaceId, options = {}) => {
    return useQuery({
      queryKey: ['workspaces', workspaceId, 'users'],
      queryFn: () => workspaceApi.users.list(unref(workspaceId)),
      enabled: computed(() => !!unref(workspaceId)),
      ...options
    })
  }

  const invites = (workspaceId, options = {}) => {
    return useQuery({
      queryKey: ['workspaces', workspaceId, 'invites'],
      queryFn: () => workspaceApi.invites.list(unref(workspaceId)),
      enabled: computed(() => !!unref(workspaceId)),
      ...options
    })
  }

  // Current workspace users and invites helpers
  const currentUsers = computed(() => {
    return users(appStore.currentId)
  })

  const currentInvites = computed(() => {
    return invites(appStore.currentId)
  })

  // User management mutations
  const addUser = (workspaceId, options = {}) => {
    return createMutation(
      workspaceId,
      (id, { workspaceId: _workspaceId, ...userData }) => workspaceApi.users.add(id, userData),
      id => Promise.all([invalidateUsers(id), invalidateInvites(id), invalidateWorkspaceMetadata(id)]),
      {
        ...options,
        onError: (err, ...args) => {
          if (handlePlanLimitError(err)) return
          return options.onError?.(err, ...args)
        },
      },
    )
  }

  const removeUser = (workspaceId, options = {}) => {
    return createMutation(
      workspaceId,
      (id, user) => workspaceApi.users.remove(id, user?.userId ?? user),
      id => Promise.all([invalidateUsers(id), invalidateWorkspaceMetadata(id)]),
      options,
    )
  }

  const updateUserRole = (workspaceId, options = {}) => {
    return createMutation(
      workspaceId,
      (id, { userId, data }) => workspaceApi.users.updateRole(id, userId, data),
      id => Promise.all([invalidateUsers(id), invalidateWorkspaceMetadata(id)]),
      options,
    )
  }

  // Invite management mutations
  const resendInvite = (workspaceId, options = {}) => {
    return createMutation(
      workspaceId,
      (id, invite) => workspaceApi.invites.resend(id, invite?.inviteId ?? invite),
      invalidateInvites,
      options,
    )
  }

  const cancelInvite = (workspaceId, options = {}) => {
    return createMutation(
      workspaceId,
      (id, invite) => workspaceApi.invites.cancel(id, invite?.inviteId ?? invite),
      invalidateInvites,
      options,
    )
  }

  // Utility functions
  const invalidateUsers = (workspaceId) => {
    return queryClient.invalidateQueries({ queryKey: ['workspaces', unref(workspaceId), 'users'] })
  }

  const invalidateInvites = (workspaceId) => {
    return queryClient.invalidateQueries({ queryKey: ['workspaces', unref(workspaceId), 'invites'] })
  }

  const invalidateWorkspaceMetadata = (workspaceId) => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['workspaces', 'list'], exact: true }),
    queryClient.invalidateQueries({ queryKey: ['workspaces', unref(workspaceId)], exact: true }),
  ])

  const invalidateCurrentUsers = () => {
    if (appStore.currentId) {
      invalidateUsers(appStore.currentId)
    }
  }

  const invalidateCurrentInvites = () => {
    if (appStore.currentId) {
      invalidateInvites(appStore.currentId)
    }
  }

  return {
    // Queries
    users,
    invites,
    currentUsers,
    currentInvites,
    
    // Mutations
    addUser,
    removeUser,
    updateUserRole,
    resendInvite,
    cancelInvite,
    
    // Utilities
    invalidateUsers,
    invalidateInvites,
    invalidateCurrentUsers,
    invalidateCurrentInvites
  }
} 