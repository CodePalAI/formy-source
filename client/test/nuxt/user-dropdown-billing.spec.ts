// @vitest-environment nuxt
/**
 * "How many responses do I have left?" — the answer lives in the billing tab,
 * which used to sit behind avatar → account settings → a tab. The avatar menu
 * now opens it directly, but only where billing exists at all.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, ref } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const he = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'))
const translate = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], he) ?? key

const openUserSettings = vi.fn()
const billingEnabled = ref(true)

vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (flag: string, defaultValue: unknown = null) =>
    computed(() => (flag === 'billing.enabled' ? billingEnabled.value : defaultValue)),
}))

vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings }),
}))

vi.mock('~/composables/useDashboardTour', () => ({
  useDashboardTour: () => ({ startTour: vi.fn() }),
}))

vi.mock('~/composables/useCurrentActor', () => ({
  useCurrentActor: () => ({ isLocalActorMode: ref(false) }),
}))

mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: ref({ id: 1, name: 'דנה', email: 'dana@example.test' }) }),
  logout: () => ({ mutateAsync: vi.fn() }),
}))

type MenuItem = { label?: string, onSelect?: () => void }

const DropdownStub = defineComponent({
  name: 'UDropdownMenu',
  props: { items: { type: Array, default: () => [] } },
  setup: (_props, { slots }) => () => h('div', slots.default?.()),
})

async function menuItems(): Promise<MenuItem[]> {
  const { default: UserDropdown } = await import('~/components/dashboard/UserDropdown.vue')
  const wrapper = mount(UserDropdown, { global: { stubs: { UDropdownMenu: DropdownStub } } })
  return (wrapper.getComponent(DropdownStub).props('items') as MenuItem[][]).flat()
}

describe('UserDropdown plan & usage entry', () => {
  beforeEach(() => {
    vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
    openUserSettings.mockClear()
    billingEnabled.value = true
  })

  it('opens the billing tab directly from the avatar menu', async () => {
    const items = await menuItems()
    const entry = items.find(item => item.label === 'מנוי ושימוש')

    expect(entry).toBeDefined()
    // Right after account settings, where people already look for it.
    expect(items[items.indexOf(entry!) - 1]?.label).toBe('הגדרות חשבון')
    entry!.onSelect!()
    expect(openUserSettings).toHaveBeenCalledWith('billing')
  })

  it('is hidden where billing is disabled', async () => {
    billingEnabled.value = false
    const items = await menuItems()

    expect(items.some(item => item.label === 'מנוי ושימוש')).toBe(false)
  })
})
