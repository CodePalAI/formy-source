/**
 * The development-only switch onto the studio's stand-in API.
 *
 * `?studio_mock=1` on any /studio page stores the switch in this browser;
 * `?studio_mock=0` clears it. Production builds never read it: every caller
 * checks `import.meta.dev` first, so the branch is removed at build time.
 */

import { isStorageFlagEnabled } from '~/lib/browser/safe-storage'

export const STUDIO_MOCK_STORAGE_KEY = 'formy:studio-mock'

export function studioMockEnabled() {
  if (!import.meta.dev || !import.meta.client) return false
  return isStorageFlagEnabled('local', STUDIO_MOCK_STORAGE_KEY)
}
