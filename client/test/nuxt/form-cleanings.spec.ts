// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import he from '../../i18n/lang/he.json'

const { openSubscriptionModal } = vi.hoisted(() => ({
  openSubscriptionModal: vi.fn(),
}))
const dismissedCookie = ref<number | null>(null)

// Resolve against the real Hebrew catalogue so missing keys fail the test
const t = (key: string, params: Record<string, unknown> = {}) => {
  const message = key.split('.').reduce<unknown>((carry, part) => {
    return carry && typeof carry === 'object' ? (carry as Record<string, unknown>)[part] : undefined
  }, he)
  if (typeof message !== 'string') throw new Error(`Missing i18n key: ${key}`)
  return message.replace(/\{(\w+)\}/g, (_match, name) => String(params[name] ?? ''))
}

vi.stubGlobal('useI18n', () => ({ t }))
mockNuxtImport('useAppModals', () => () => ({ openSubscriptionModal }))
mockNuxtImport('useCookie', () => () => dismissedCookie)
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 1, plan_tier: 'free' }) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => true,
}))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import FormCleanings from '../../components/pages/forms/show/FormCleanings.vue'

const form = {
  id: 'form-1',
  cleanings: {
    form: ['מיתוג Formy לא יוסתר.', 'מעקב אנליטיקה הושבת.'],
    'שם מלא': ['הלוגיקה הוסרה.'],
  },
}

function mountCleanings(props = {}) {
  return mount(FormCleanings, {
    props: { form, ...props },
    global: {
      stubs: {
        TrackClick: { template: '<div><slot /></div>' },
        Icon: { template: '<span />' },
        UButton: { inheritAttrs: false, template: '<button v-bind="$attrs"><slot /></button>' },
        VTransition: { template: '<div><slot /></div>' },
      },
    },
  })
}

beforeEach(() => {
  dismissedCookie.value = null
  openSubscriptionModal.mockReset()
})

describe('FormCleanings', () => {
  it('renders a localized summary and keeps the details collapsed', () => {
    const wrapper = mountCleanings()

    expect(wrapper.text()).toContain('חלק מהיכולות מושבתות בטופס המפורסם')
    expect(wrapper.text()).not.toContain('מיתוג Formy לא יוסתר.')
  })

  it('labels cleaning groups in Hebrew instead of the raw "Form" key', async () => {
    const wrapper = mountCleanings()
    const detailsButton = wrapper.findAll('button').find((button) => button.text().includes('פירוט'))
    await detailsButton!.trigger('click')

    expect(wrapper.text()).toContain('הגדרות הטופס')
    expect(wrapper.text()).toContain('שדה "שם מלא"')
    expect(wrapper.text()).not.toContain('Form field')
    expect(wrapper.text()).toContain('מיתוג Formy לא יוסתר.')
  })

  it('labels the call to action as a paid plan upgrade and opens the subscription modal', async () => {
    const wrapper = mountCleanings()
    const upgradeButton = wrapper.findAll('button').find((button) => button.text().includes('שדרוג מסלול'))

    expect(upgradeButton).toBeTruthy()
    await upgradeButton!.trigger('click')
    expect(openSubscriptionModal).toHaveBeenCalled()
  })

  it('can be dismissed and remembers the dismissal through the cookie', async () => {
    const wrapper = mountCleanings()

    await wrapper.get('[data-testid="form-cleanings-dismiss"]').trigger('click')

    expect(wrapper.find('[data-testid="form-cleanings"]').exists()).toBe(false)
    expect(typeof dismissedCookie.value).toBe('number')
  })

  it('stays hidden when the dismissal cookie is already set', () => {
    dismissedCookie.value = Date.now()
    const wrapper = mountCleanings()

    expect(wrapper.find('[data-testid="form-cleanings"]').exists()).toBe(false)
  })
})
