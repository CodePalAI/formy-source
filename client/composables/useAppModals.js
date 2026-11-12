import { ref, watch, computed, readonly, defineAsyncComponent } from 'vue'
import { useRouteQuery } from '@vueuse/router'
import { createSharedComposable } from '@vueuse/core'
// (No need for explicit imports of auto-imported composables)

const UsersSettingsModal = defineAsyncComponent(() => import('~/components/users/settings/Modal.vue'))
const WorkspacesSettingsModal = defineAsyncComponent(() => import('~/components/workspaces/settings/Modal.vue'))
const SubscriptionModal = defineAsyncComponent(() => import('~/components/pages/pricing/SubscriptionModal.vue'))

const createServerAppModals = () => {
  const userSettingsTab = readonly(ref(null))
  const workspaceSettingsTab = readonly(ref(null))
  const closed = readonly(ref(false))
  const noopPromise = () => Promise.resolve()
  const noop = () => {}

  return {
    userSettingsTab,
    workspaceSettingsTab,
    isUserSettingsOpen: closed,
    isWorkspaceSettingsOpen: closed,
    isSubscriptionModalOpen: closed,
    openUserSettings: noopPromise,
    openWorkspaceSettings: noopPromise,
    openSubscriptionModal: noopPromise,
    closeUserSettings: noopPromise,
    closeWorkspaceSettings: noopPromise,
    closeSubscriptionModal: noopPromise,
    handleUserSettingsClose: noop,
    handleWorkspaceSettingsClose: noop
  }
}

const serverAppModals = createServerAppModals()

/**
 * Factory for creating URL-synced modals.
 * It encapsulates the logic for opening, closing, and syncing state with a URL query parameter.
 * @param {object} config - Configuration object.
 * @param {object} config.component - The Vue component for the modal.
 * @param {string} config.queryParam - The URL query parameter key.
 * @param {string} config.defaultTab - The default tab to open.
 * @returns {object} - Reactive state and methods to control the modal.
 */
const createUrlSyncedModal = ({ component, queryParam, defaultTab }) => {
  const { isAuthenticated } = useIsAuthenticated()
  const route = useRoute()
  const router = useRouter()
  const overlay = useOverlay()

  const tab = ref(null)
  const isOpen = ref(false)
  const queryRef = useRouteQuery(queryParam, undefined, { route, router })

  const modal = overlay.create(component, {
    destroyOnClose: false
  })

  const cleanUpUrl = () => {
    const newQuery = { ...route.query }
    if (queryParam in newQuery) {
      delete newQuery[queryParam]
      return router.replace({ query: newQuery })
    }
    return Promise.resolve()
  }

  const handleClose = () => {
    isOpen.value = false
    tab.value = null
    return cleanUpUrl()
  }

  const close = () => {
    const navigation = handleClose()
    modal.close()
    return navigation
  }

  const updateActiveTab = (value) => {
    // Pages can emit fallback tabs while unmounting a closed settings shell.
    if (!isOpen.value) return
    if (value === null) {
      close()
    } else {
      tab.value = value
    }
  }

  // URL → State sync
  watch([queryRef, isAuthenticated], ([queryTab, isLoggedIn]) => {
    if (queryTab && isLoggedIn) {
      tab.value = queryTab
      isOpen.value = true
      modal.open({
        activeTab: queryTab,
        'onUpdate:activeTab': updateActiveTab,
        onClose: handleClose
      })
    } else if (!queryTab && (isOpen.value || tab.value)) {
      tab.value = null
      isOpen.value = false
      modal.close()
    }
  }, { immediate: true })

  // State → URL sync
  watch(tab, (currentTab) => {
    const newQuery = { ...route.query }
    if (currentTab) {
      newQuery[queryParam] = currentTab
      router.replace({ query: newQuery })
    }
  })

  const open = (openTab = defaultTab, options = {}) => {
    tab.value = openTab
    isOpen.value = true

    // Update URL unless explicitly disabled, which triggers the watcher to open the modal
    if (options.updateUrl !== false) {
      queryRef.value = openTab
    }

    // Also call open directly to return the promise and handle complex cases
    return modal.open({
      activeTab: openTab,
      'onUpdate:activeTab': updateActiveTab,
      onClose: handleClose
    })
  }

  return {
    tab: readonly(tab),
    isOpen: computed(() => tab.value !== null),
    open,
    close,
    handleClose
  }
}

/**
 * Factory for creating simple, non-URL-synced modals.
 * @param {object} config - Configuration object.
 * @param {object} config.component - The Vue component for the modal.
 * @returns {object} - Reactive state and methods to control the modal.
 */
const createSimpleModal = ({ component }) => {
  const overlay = useOverlay()
  const isOpen = ref(false)
  const modal = overlay.create(component, {
    destroyOnClose: false
  })

  const open = (props = {}) => {
    isOpen.value = true
    return modal.open({
      ...props,
      onClose: () => {
        isOpen.value = false
        // Allow consumer to hook into onClose
        if (props.onClose) {
          props.onClose()
        }
      }
    })
  }

  const close = () => {
    isOpen.value = false
    modal.close()
  }

  return {
    isOpen: readonly(isOpen),
    open,
    close
  }
}

const useClientAppModals = createSharedComposable(() => {
  const userSettings = createUrlSyncedModal({
    component: UsersSettingsModal,
    queryParam: 'user-settings',
    defaultTab: 'profile'
  })

  const workspaceSettings = createUrlSyncedModal({
    component: WorkspacesSettingsModal,
    queryParam: 'workspace-settings',
    defaultTab: 'general'
  })

  const subscription = createSimpleModal({
    component: SubscriptionModal
  })

  const openSubscriptionModal = (props = {}, { preserveSettings = false } = {}) => {
    if (preserveSettings) {
      const trigger = globalThis.document?.activeElement
      const settingsDialog = trigger?.closest('[role="dialog"]')
      return subscription.open({
        ...props,
        'onAfter:leave': (...args) => {
          props['onAfter:leave']?.(...args)
          if (subscription.isOpen.value) return
          const target = trigger?.isConnected ? trigger : settingsDialog
          if (target?.isConnected) target.focus({ preventScroll: true })
        },
      })
    }
    const settingsClosures = []
    if (userSettings.isOpen.value) settingsClosures.push(userSettings.close())
    if (workspaceSettings.isOpen.value) settingsClosures.push(workspaceSettings.close())

    return Promise.all(settingsClosures).then(() => subscription.open(props))
  }

  return {
    // State (read-only)
    userSettingsTab: userSettings.tab,
    workspaceSettingsTab: workspaceSettings.tab,
    isUserSettingsOpen: userSettings.isOpen,
    isWorkspaceSettingsOpen: workspaceSettings.isOpen,
    isSubscriptionModalOpen: subscription.isOpen,

    // Actions
    openUserSettings: userSettings.open,
    openWorkspaceSettings: workspaceSettings.open,
    openSubscriptionModal,
    closeUserSettings: userSettings.close,
    closeWorkspaceSettings: workspaceSettings.close,
    closeSubscriptionModal: subscription.close,

    // Event handlers for modal components
    handleUserSettingsClose: userSettings.handleClose,
    handleWorkspaceSettingsClose: workspaceSettings.handleClose
  }
})

export const useAppModals = (...args) => {
  if (import.meta.server) {
    return serverAppModals
  }

  return useClientAppModals(...args)
}
