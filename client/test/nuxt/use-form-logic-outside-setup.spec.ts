import { describe, expect, it } from 'vitest'
import { getCurrentInstance } from 'vue'
import { useFormLogic } from '../../composables/forms/useFormLogic.js'

/**
 * FormEditor destructures this composable inside save/publish handlers, never in
 * `setup()`. Resolving i18n at construction would therefore depend on Nuxt's
 * global-instance fallback rather than the editor's own scope, so the translator
 * is passed in instead. Other suites stub `useFormLogic`, so nothing else
 * exercises the real composable without a component instance.
 */
describe('useFormLogic outside a component setup context', () => {
  const property = {
    id: 'lines',
    name: 'Items',
    type: 'repeater',
    repeater: {
      fields: [{
        id: 'detail',
        name: 'detail',
        type: 'text',
        show_when: {
          version: 1,
          conditions: {
            identifier: 'missing',
            value: { property_meta: { id: 'missing', type: 'text', scope: 'item', repeater_id: 'lines' }, operator: 'equals', value: 'x' },
          },
        },
      }],
    },
  }

  it('constructs and reports logic errors with no active component instance', () => {
    expect(getCurrentInstance()).toBeNull()

    expect(() => useFormLogic()).not.toThrow()

    const { getLogicErrors } = useFormLogic()
    const errors = getLogicErrors([property])

    expect(errors.length).toBeGreaterThan(0)
    expect(errors[0].error).toBe('INVALID_FIELD_REFERENCE')
  })

  it('uses the translator supplied by the caller', () => {
    const { getLogicErrors } = useFormLogic()
    const errors = getLogicErrors([property], (key: string, params: Record<string, string>) => `${key}|${params?.name}`)

    expect(errors[0].message).toBe('editor.field_options.repeater.dependency_errors.invalid_field_reference|detail')
  })
})
