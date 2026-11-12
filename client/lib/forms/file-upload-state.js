import { computed, shallowReactive, toRaw } from 'vue'

const uploadStates = new WeakMap()

// Upload activity must not become a field in response, autosave, or editor data.
export function getFormUploadState(form) {
  const identity = toRaw(form)
  if (!identity || typeof identity !== 'object') {
    throw new TypeError('A form object is required to track uploads.')
  }

  let state = uploadStates.get(identity)
  if (!state) {
    const active = shallowReactive(new Set())
    state = {
      isUploading: computed(() => active.size > 0),
      beginUpload() {
        const token = Symbol('file-upload')
        active.add(token)
        return {
          isCurrent: () => active.has(token),
          finish: () => active.delete(token),
        }
      },
      reset() {
        active.clear()
      },
    }
    uploadStates.set(identity, state)
  }
  return state
}
