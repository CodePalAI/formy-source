import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { useAlert } from '../../composables/useAlert.js'

const originalUseToast = (globalThis as Record<string, unknown>).useToast
const originalUseNuxtApp = (globalThis as Record<string, unknown>).useNuxtApp

const restoreGlobal = (key: string, value: unknown) => {
  if (value === undefined) {
    delete (globalThis as Record<string, unknown>)[key]
    return
  }
  ;(globalThis as Record<string, unknown>)[key] = value
}

describe('useAlert', () => {
  it('keeps the field-error list out of the assertive toast announcement', () => {
    // Each field renders its own polite role="alert" beside the input. Reka
    // also reads the whole toast out assertively, so without an exclusion the
    // respondent hears every error twice and the interruption talks over the
    // in-place messages. Found by submitting a Hebrew signing form empty and
    // reading back every live region on the page.
    const add = vi.fn()
    ;(globalThis as Record<string, unknown>).useToast = () => ({ add })
    ;(globalThis as Record<string, unknown>).useNuxtApp = () => ({
      $i18n: { t: (key: string) => key },
    })

    useAlert().formValidationError({
      errors: { name: ['name is required'], email: ['email is required'] },
    })

    const { description } = add.mock.calls[0][0]
    expect(description.props?.['data-reka-toast-announce-exclude']).toBe('')
  })

  it('uses the exclusion attribute the installed Reka release actually reads', () => {
    // The exclusion above is only load-bearing while Reka's announce walker
    // looks for this exact dataset key. Pin it against the installed source so
    // an upgrade that renames it fails here, loudly, instead of silently
    // restoring the duplicated announcement.
    const require = createRequire(import.meta.url)
    const utils = require.resolve('reka-ui/package.json').replace(/package\.json$/, 'dist/Toast/utils.js')

    expect(readFileSync(utils, 'utf8')).toContain('dataset.rekaToastAnnounceExclude')
  })

  it('still renders every field message for sighted users', () => {
    const add = vi.fn()
    ;(globalThis as Record<string, unknown>).useToast = () => ({ add })
    ;(globalThis as Record<string, unknown>).useNuxtApp = () => ({
      $i18n: { t: (key: string) => key },
    })

    useAlert().formValidationError({
      errors: { name: ['name is required'], email: ['email is required'] },
    })

    const { description } = add.mock.calls[0][0]
    expect(description.children).toHaveLength(2)
    expect(description.props?.class).toContain('list-disc')
  })

  afterEach(() => {
    restoreGlobal('useToast', originalUseToast)
    restoreGlobal('useNuxtApp', originalUseNuxtApp)
    vi.restoreAllMocks()
  })

  it('uses the translated fallback for validation errors without field details', () => {
    const add = vi.fn()
    ;(globalThis as Record<string, unknown>).useToast = () => ({ add })
    ;(globalThis as Record<string, unknown>).useNuxtApp = () => ({
      $i18n: {
        t: (key: string) => ({
          'common.error': 'שגיאה',
          'forms.unknown_validation_error': 'אירעה שגיאת אימות לא צפויה.',
        })[key] || key,
      },
    })

    useAlert().formValidationError({}, null, 5000)

    expect(add).toHaveBeenCalledWith(expect.objectContaining({
      title: 'שגיאה',
      description: 'אירעה שגיאת אימות לא צפויה.',
      color: 'error',
      duration: 5000,
    }))
  })
})