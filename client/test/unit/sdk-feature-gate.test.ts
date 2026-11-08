import { describe, expect, it, vi } from 'vitest'
import { createGatedSdkEmitter } from '../../lib/sdk/sdkFeatureGate.js'

describe('createGatedSdkEmitter', () => {
  it('does not emit while the SDK bridge is disabled', () => {
    const emitter = vi.fn()
    createGatedSdkEmitter(false, emitter)('payload')
    expect(emitter).not.toHaveBeenCalled()
  })

  it('reacts to an enabled flag and forwards arguments', () => {
    let enabled = false
    const emitter = vi.fn()
    const gated = createGatedSdkEmitter(() => enabled, emitter)

    gated('ignored')
    enabled = true
    gated('form', { isNew: true })

    expect(emitter).toHaveBeenCalledOnce()
    expect(emitter).toHaveBeenCalledWith('form', { isNew: true })
  })
})