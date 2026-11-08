import { ref, toValue } from 'vue'
import { studioApi } from '~/api/studio'
import { normalizeChecks } from '~/lib/studio/normalize'
import { questionShifts } from '~/lib/studio/sentence'

/**
 * What an approval or an undo did to the person's saved questions ("השאלות
 * שלי"), read from the server right before and right after it, never from a
 * cache, so "היה" is the count the approval changed.
 */
export function useQuestionShifts(workspaceId) {
  const shifts = ref([])

  function read() {
    const ws = toValue(workspaceId)
    if (!ws) return Promise.resolve(null)
    return studioApi.checks.list(ws)
      .then(response => normalizeChecks(response).checks)
      .catch(() => null)
  }

  /** Runs `action` between two fresh reads; resolves (or rejects) as `action` does. */
  function around(action) {
    shifts.value = []
    return read().then(before => action().then((result) => {
      if (before?.length) {
        read().then((after) => {
          shifts.value = after ? questionShifts(before, after) : []
        })
      }
      return result
    }))
  }

  return { shifts, around }
}
