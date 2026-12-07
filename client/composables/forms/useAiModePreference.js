import { useStorage } from '@vueuse/core'
import { getStorageArea } from '~/lib/browser/safe-storage'

/**
 * How much say the author wants over the decisions the generator makes.
 *
 * Two modes, and the difference between them is only *when* the decisions are
 * shown — never whether they are made. Both build the same form; both make the
 * same recommended choices. Interactive shows them and lets the author change
 * any; automatic applies them and says so afterwards.
 *
 * That symmetry is deliberate. A mode that produced a worse form would be a
 * trap for whoever picked it, and "automatic" has to be a way of going faster,
 * not a way of getting less.
 *
 * Interactive is the default, and automatic has to be chosen. The usual reason
 * to default the other way — that questions delay the result — does not apply
 * here, because the form is already built before a single question is shown.
 *
 * SSR-safe: an `undefined` backend on the server keeps the value in memory,
 * and the stored value is validated on read so a corrupt or forged entry
 * cannot select a mode that does not exist.
 */
export const AI_MODE_INTERACTIVE = 'interactive'
export const AI_MODE_AUTOMATIC = 'automatic'

const STORAGE_KEY = 'formy:create-form-ai-mode:v1'
const VALID_MODES = [AI_MODE_INTERACTIVE, AI_MODE_AUTOMATIC]
const DEFAULT_MODE = AI_MODE_INTERACTIVE

export function useAiModePreference() {
  const stored = useStorage(
    STORAGE_KEY,
    DEFAULT_MODE,
    import.meta.server ? undefined : getStorageArea('local'),
    {
      serializer: {
        read: (v) => (VALID_MODES.includes(v) ? v : DEFAULT_MODE),
        write: (v) => (VALID_MODES.includes(v) ? v : DEFAULT_MODE),
      },
    }
  )

  /** Persist an explicitly chosen mode (no-op for anything else). */
  function rememberMode(mode) {
    if (VALID_MODES.includes(mode)) {
      stored.value = mode
    }
  }

  /**
   * The mode to start on. An author who has chosen automatic before keeps it —
   * they have seen what it does — but anyone who has never touched the control
   * gets interactive, whatever happens to be in storage.
   */
  function getInitialMode() {
    return VALID_MODES.includes(stored.value) ? stored.value : DEFAULT_MODE
  }

  return {
    storedMode: stored,
    rememberMode,
    getInitialMode,
    VALID_MODES,
    DEFAULT_MODE,
    AI_MODE_INTERACTIVE,
    AI_MODE_AUTOMATIC,
  }
}
