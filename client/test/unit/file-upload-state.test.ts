import { describe, expect, it } from 'vitest'
import { reactive, readonly } from 'vue'
import { getFormUploadState } from '../../lib/forms/file-upload-state.js'

describe('form-scoped file upload activity', () => {
  it('stays pending until every upload has finished', () => {
    const state = getFormUploadState({})
    const first = state.beginUpload()
    const second = state.beginUpload()

    expect(state.isUploading.value).toBe(true)
    first.finish()
    expect(state.isUploading.value).toBe(true)
    second.finish()
    expect(state.isUploading.value).toBe(false)
  })

  it('isolates different form instances', () => {
    const first = getFormUploadState({ id: 1 })
    const second = getFormUploadState({ id: 1 })
    const upload = first.beginUpload()

    expect(second.isUploading.value).toBe(false)
    upload.finish()
    expect(first.isUploading.value).toBe(false)
  })

  it('shares activity across raw, reactive, and readonly views of the same form', () => {
    const form = { answer: 'unchanged' }
    const state = getFormUploadState(form)

    expect(getFormUploadState(reactive(form))).toBe(state)
    expect(getFormUploadState(readonly(form))).toBe(state)
  })

  it('invalidates old callbacks without allowing them to finish a new upload', () => {
    const state = getFormUploadState({})
    const stale = state.beginUpload()
    state.reset()
    const current = state.beginUpload()

    expect(stale.isCurrent()).toBe(false)
    stale.finish()
    stale.finish()
    expect(current.isCurrent()).toBe(true)
    expect(state.isUploading.value).toBe(true)
    current.finish()
    expect(state.isUploading.value).toBe(false)
  })

  it('never adds upload metadata to serializable form data', () => {
    const form = reactive({ answer: 'unchanged' })
    const before = JSON.stringify(form)
    const state = getFormUploadState(form)
    const upload = state.beginUpload()

    expect(Object.keys(form)).toEqual(['answer'])
    expect(JSON.stringify(form)).toBe(before)
    upload.finish()
    state.reset()
    expect(JSON.stringify(form)).toBe(before)
  })
})
