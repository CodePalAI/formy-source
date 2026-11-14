import { computed, effect, nextTick, reactive, stop } from 'vue'
import debounce from 'debounce'
import { removeStorageItem } from '~/lib/browser/safe-storage'

/**
 * Merges the user-provided options with the default plugin options.
 * @param {boolean|object} options - The user's configuration options.
 * @returns {object} The merged configuration options.
 */
function mergeOptions(options) {
  const defaults = {
    max: 30,
    persistent: false,
    persistentStrategy: {
      get: function (_store, _type) {
        // Todo
      },
      set: function (_store, _type, _value) {
        // Todo
      },
      remove: function (store, type) {
        // `typeof localStorage !== 'undefined'` is not a guard here: the
        // identifier resolves to a global property whose getter throws when the
        // browser blocks storage, and `typeof` still evaluates it.
        removeStorageItem('local', `pinia-history-${store.$id}-${type}`)
      }
    },
    debounceWait: 300,
    ignoreKeys: [], // Keys to ignore in history tracking
    snapshot: null,
    restore: null,
  }

  return {
    ...defaults,
    ...(typeof options === 'boolean' ? {} : options)
  }
}

/**
 * Filters out ignored keys from the state object
 * @param {Object} state - The state object to filter
 * @param {Array} ignoreKeys - Array of keys to ignore
 * @returns {Object} Filtered state object
 */
function filterState(state, ignoreKeys) {
  if (!ignoreKeys || ignoreKeys.length === 0) {
    return state
  }
  
  const filteredState = { ...state }
  ignoreKeys.forEach(key => {
    delete filteredState[key]
  })
  
  return filteredState
}

function serializeState(state, ignoreKeys, snapshot) {
  const filteredState = filterState(state, ignoreKeys)
  return JSON.stringify(typeof snapshot === 'function' ? snapshot(filteredState) : filteredState)
}

function traverseTrackedValue(value, seen) {
  if (value === null || typeof value !== 'object' || seen.has(value)) {
    return
  }

  seen.add(value)

  if (value instanceof Map) {
    value.forEach((entryValue, entryKey) => {
      traverseTrackedValue(entryKey, seen)
      traverseTrackedValue(entryValue, seen)
    })
    return
  }

  if (value instanceof Set) {
    value.forEach(entryValue => traverseTrackedValue(entryValue, seen))
    return
  }

  Reflect.ownKeys(value).forEach((key) => {
    if (Object.prototype.propertyIsEnumerable.call(value, key)) {
      traverseTrackedValue(value[key], seen)
    }
  })
}

function trackHistoryState(state, ignoreKeys) {
  const ignoredKeys = new Set(ignoreKeys || [])
  const seen = new Set()

  Object.keys(state).forEach((key) => {
    if (!ignoredKeys.has(key)) {
      traverseTrackedValue(state[key], seen)
    }
  })
}

/**
 * Adds undo/redo functionality to a Pinia store.
 * @param {PiniaPluginContext} context - The context provided by Pinia.
 */
export const PiniaHistory = (context) => {
  const {store, options} = context
  const {history} = options

  if (!history) {
    return
  }
  const mergedOptions = mergeOptions(history)
  const {max, persistent, persistentStrategy, ignoreKeys, snapshot, restore} = mergedOptions
  const serialize = state => serializeState(state, ignoreKeys, snapshot)

  const $history = reactive({
    max,
    persistent,
    persistentStrategy,
    done: [],
    undone: [],
    current: serialize(store.$state),
    trigger: true,
    revision: 0,
    mutationRevision: 0,
    pending: false,
    // Bumped whenever the tracked content is confirmed to have really changed.
    // Consumers (e.g. the editor autosave) can watch this instead of running
    // their own `deep: true` watcher over the same tree.
    contentRevision: 0,
  })

  let trackingRunner
  const refreshTrackedState = () => trackingRunner?.()

  const debouncedStoreUpdate = debounce(() => {
    // Serialising here (rather than in `$subscribe`) means one snapshot per
    // debounce window instead of one per mutation. Comparing the strings
    // directly replaces two full-string `hash()` passes and cannot collide.
    const nextState = serialize(store.$state)
    $history.pending = false

    if (nextState === $history.current) { // Not a real change here
      refreshTrackedState()
      return
    }
    if ($history.done.length >= max) $history.done.shift() // Remove oldest state if needed

    $history.done.push($history.current)
    $history.undone = [] // Clear redo history on new action
    $history.current = nextState
    $history.contentRevision += 1
    refreshTrackedState()

    if (persistent) {
      persistentStrategy.set(store, 'undo', $history.done)
      persistentStrategy.set(store, 'redo', $history.undone)
    }
  }, mergedOptions.debounceWait)

  const persistHistory = () => {
    if (!persistent) return
    persistentStrategy.set(store, 'undo', $history.done)
    persistentStrategy.set(store, 'redo', $history.undone)
  }

  const resetHistory = () => {
    debouncedStoreUpdate.clear()
    $history.revision += 1
    $history.done = []
    $history.undone = []
    $history.current = serialize(store.$state)
    $history.trigger = true
    $history.pending = false
    refreshTrackedState()
    persistHistory()
  }

  const syncHistory = () => {
    debouncedStoreUpdate.clear()
    $history.revision += 1
    $history.current = serialize(store.$state)
    $history.trigger = true
    $history.pending = false
    refreshTrackedState()
    persistHistory()
  }

  const restoreState = (state) => {
    try {
      const parsedState = JSON.parse(state)
      if (typeof restore === 'function') {
        return restore(store, parsedState) !== false
      }
      store.$patch(parsedState)
      return true
    } catch {
      return false
    }
  }

  const finishRestore = () => {
    const revision = $history.revision
    nextTick(() => {
      if ($history.revision !== revision) return
      $history.current = serialize(store.$state)
      $history.trigger = true
      $history.pending = false
      refreshTrackedState()
      // An undo/redo replaced the content, so consumers watching for content
      // changes (autosave) must see it just like a normal edit.
      $history.mutationRevision += 1
      $history.contentRevision += 1
      persistHistory()
    })
  }

  store.canUndo = computed(() => $history.done.length > 0 || $history.pending)
  store.canRedo = computed(() => $history.undone.length > 0 && !$history.pending)
  store.mutationRevision = computed(() => $history.mutationRevision)
  store.contentRevision = computed(() => $history.contentRevision)

  store.undo = () => {
    if (!$history.trigger) {
      return
    }

    debouncedStoreUpdate.flush()
    if (!store.canUndo) return
    const state = $history.done.at(-1)
    if (state === undefined) {
      return
    }

    $history.trigger = false
    if (!restoreState(state)) {
      resetHistory()
      return
    }

    $history.done.pop()
    $history.undone.push($history.current) // Save current state for redo
    finishRestore()
  }

  store.redo = () => {
    if (!$history.trigger) {
      return
    }

    debouncedStoreUpdate.flush()
    if (!store.canRedo) return
    const state = $history.undone.at(-1)
    if (state === undefined) {
      return
    }

    $history.trigger = false
    if (!restoreState(state)) {
      resetHistory()
      return
    }

    $history.undone.pop()
    $history.done.push($history.current) // Save current state for undo
    finishRestore()
  }

  store.clearHistory = resetHistory
  store.syncHistory = syncHistory
  store.flushHistory = () => debouncedStoreUpdate.flush()

  // Pinia implements `$subscribe` as a deep watcher, so even an O(1) callback
  // still traverses the full form on every keystroke. Track the editable tree
  // once with a low-level effect and use its scheduler as the dirty signal.
  // The effect is re-run after each debounced snapshot so newly-added fields
  // become dependencies without putting traversal back on the mutation path.
  const scheduleStoreUpdate = () => {
    if (!$history.trigger) {
      return
    }
    $history.mutationRevision += 1
    $history.pending = true
    debouncedStoreUpdate()
  }

  trackingRunner = effect(
    () => trackHistoryState(store.$state, ignoreKeys),
    { scheduler: scheduleStoreUpdate },
  )

  const disposeStore = store.$dispose
  store.$dispose = () => {
    debouncedStoreUpdate.clear()
    stop(trackingRunner)
    disposeStore()
  }

}

export default defineNuxtPlugin(nuxtApp => {
  if (!nuxtApp?.$pinia) {
    return
  }
  nuxtApp.$pinia.use(PiniaHistory)
})
