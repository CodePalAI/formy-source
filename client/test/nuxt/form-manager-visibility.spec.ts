import { afterEach, describe, expect, it, vi } from 'vitest'
import { h, ref } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import { useFormManager } from '../../lib/forms/composables/useFormManager'

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))

const wrappers: VueWrapper[] = []
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

function createManager(options: Record<string, unknown> = {}) {
  let manager: ReturnType<typeof useFormManager> | undefined
  const wrapper = mount({
    setup() {
      manager = useFormManager({
        slug: 'read-only-preview',
        properties: [{ id: 'hidden_heading', type: 'nf-text', hidden: true, content: '<h1>Hidden heading</h1>' }],
      }, FormMode.READ_ONLY, options)
      return () => h('div')
    },
  })
  wrappers.push(wrapper)
  if (!manager) throw new Error('The form manager must initialize during component setup')
  return manager
}

describe('per-instance form visibility overrides', () => {
  it('hides hidden blocks in an admin preview without weakening any read-only behavior', () => {
    const submission = createManager()
    const preview = createManager({ showHiddenFields: false })

    expect(submission.strategy.value.display.showHiddenFields).toBe(true)
    expect(preview.strategy.value.display.showHiddenFields).toBe(false)
    expect(preview.strategy.value.display.disableFields).toBe(true)
    expect(preview.strategy.value.validation).toEqual({
      validateOnNextPage: false,
      performActualSubmission: false,
    })
    expect(preview.strategy.value.submission.enablePartialSubmissions).toBe(false)
    expect({
      ...preview.strategy.value,
      display: { ...preview.strategy.value.display, showHiddenFields: true },
    }).toEqual(submission.strategy.value)
  })

  it('follows a reactive override and restores mode defaults when the override is absent', () => {
    const showHiddenFields = ref<boolean | undefined>(false)
    const manager = createManager({ showHiddenFields })
    expect(manager.strategy.value.display.showHiddenFields).toBe(false)

    showHiddenFields.value = true
    expect(manager.strategy.value.display.showHiddenFields).toBe(true)
    showHiddenFields.value = undefined
    expect(manager.strategy.value.display.showHiddenFields).toBe(true)
    expect(manager.strategy.value.display.disableFields).toBe(true)
    expect(manager.strategy.value.validation.performActualSubmission).toBe(false)
  })
})
