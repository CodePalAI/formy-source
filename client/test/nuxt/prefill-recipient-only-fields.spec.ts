// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'
import { FormMode, createFormModeStrategy } from '~/lib/forms/FormModeStrategy'
import he from '../../i18n/lang/he.json'
import { translateWith } from '../support/i18n'

/**
 * The share page's prefill window renders the real form in PREFILL mode. A
 * signature drawn there would ride in the link and arrive as the client's, so
 * signature, file and payment fields are not inputs there: each is a short
 * note that the recipient fills it.
 */

const translate = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)
const wrappers: ReturnType<typeof mount>[] = []

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }))
vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))

function mountBlock(block: Record<string, unknown>, mode: string) {
  const form = reactive({})
  const formManager = {
    form,
    config: ref({ properties: [block], border_radius: 'small', language: 'he' }),
    displayData: computed(() => form),
    darkMode: ref(false),
    strategy: ref(createFormModeStrategy(mode)),
  }
  const wrapper = mount(BlockRenderer, {
    props: { block, formManager },
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        UIcon: true,
        USkeleton: true,
        ClientOnlyWrapper: { template: '<div data-testid="real-input"><slot /></div>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

afterEach(() => {
  while (wrappers.length) wrappers.pop()?.unmount()
})

describe('prefill leaves the recipient\'s own fields to them', () => {
  it.each([
    [{ id: 'sig', name: 'חתימת הלקוח', type: 'signature' }, 'signature'],
    [{ id: 'docs', name: 'צילום תעודה', type: 'files' }, 'files'],
    [{ id: 'pay', name: 'תשלום', type: 'payment', provider: 'cardcom' }, 'payment'],
  ])('shows %j as a note for the recipient, not an input', (block, kind) => {
    const wrapper = mountBlock(block, FormMode.PREFILL)
    const note = wrapper.get(`[data-testid="prefill-recipient-only-${kind}"]`)
    expect(note.text()).toContain(String(block.name))
    expect(note.text()).toContain(he.forms.share.url_prefill.left_for_recipient[kind])
    expect(wrapper.find('[data-testid="real-input"]').exists()).toBe(false)
  })

  it('renders the real signature pad on the live form', () => {
    const wrapper = mountBlock({ id: 'sig', name: 'חתימת הלקוח', type: 'signature' }, FormMode.LIVE)
    expect(wrapper.find('[data-testid^="prefill-recipient-only"]').exists()).toBe(false)
  })

  it('keeps an ordinary question fillable in prefill', () => {
    const wrapper = mountBlock({ id: 'client', name: 'שם הלקוח', type: 'text' }, FormMode.PREFILL)
    expect(wrapper.find('[data-testid^="prefill-recipient-only"]').exists()).toBe(false)
  })
})
