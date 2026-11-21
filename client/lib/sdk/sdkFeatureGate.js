export function createGatedSdkEmitter(isEnabled, emitter) {
  return (...args) => {
    const enabled = typeof isEnabled === 'function' ? isEnabled() : isEnabled
    if (enabled !== true) return undefined

    return emitter(...args)
  }
}