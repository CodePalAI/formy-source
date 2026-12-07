import { describe, expect, it, vi } from 'vitest'

// The plugin default-exports `defineNuxtPlugin(...)` and imports `#app`, neither
// of which resolves under the plain-node unit project. Stub both before import.
vi.stubGlobal('defineNuxtPlugin', (fn: unknown) => fn)
vi.mock('#app', () => ({
  reloadNuxtApp: vi.fn(),
  clearError: vi.fn(),
  injectHead: vi.fn(),
  tryUseNuxtApp: vi.fn(),
}))

const { isChunkLoadError } = (await import('../../plugins/0.error-handler.client.js')) as {
  isChunkLoadError: (error: unknown) => boolean
}

describe('isChunkLoadError', () => {
  it.each([
    ['Chromium', 'Failed to fetch dynamically imported module: https://formy.co.il/_nuxt/DhKq.js'],
    ['Firefox', 'error loading dynamically imported module: /_nuxt/users.js'],
    ['Safari', 'Importing a module script failed.'],
    ['Safari (CSP)', 'Module source URI is not allowed in this document'],
    ['webpack-style', 'Loading chunk 42 failed.'],
    ['webpack CSS', 'Loading CSS chunk 7 failed.'],
    ['HTML served for JS', 'Failed to load module script: the server responded with "text/html", which is not a valid JavaScript MIME type.'],
  ])('matches the %s wording', (_engine, message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true)
    // Some engines hand the hook a bare string rather than an Error.
    expect(isChunkLoadError(message)).toBe(true)
  })

  // Vite's preload helper still resolves the module after a stylesheet preload
  // fails, and Nuxt calls `event.preventDefault()` for this exact message
  // (nuxt/dist/app/nuxt.js) because it is recoverable. Reloading here would
  // discard unsaved form-builder state for an app that is working fine.
  it('does not treat a failed CSS preload as a broken chunk', () => {
    expect(isChunkLoadError(new Error('Unable to preload CSS for /_nuxt/entry.css'))).toBe(false)
  })

  it.each([
    'Network request failed',
    "Cannot read properties of undefined (reading 'id')",
    'Failed to load resource: the server responded with a status of 404',
    'Request aborted',
  ])('does not treat %s as a chunk failure', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(false)
  })

  it('is safe on empty and nullish input', () => {
    expect(isChunkLoadError(null)).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
    expect(isChunkLoadError('')).toBe(false)
    expect(isChunkLoadError(new Error(''))).toBe(false)
    expect(isChunkLoadError({})).toBe(false)
  })

  it('is case insensitive', () => {
    expect(isChunkLoadError(new Error('FAILED TO FETCH DYNAMICALLY IMPORTED MODULE'))).toBe(true)
  })
})
