// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, ref } from 'vue'
import he from '../../i18n/lang/he.json'
import { noteStudioResponse } from '../../lib/studio/power.js'

enableAutoUnmount(afterEach)

/**
 * The studio's shell meets the power switch once for every page: opening the
 * studio wakes its engine and says so above the page while it starts (the
 * page stays usable), and a studio closed for now shows as paused, not as
 * refused, whether the access answer said so or a page's own call met it.
 */

const { wake, gate } = vi.hoisted(() => ({
  wake: vi.fn(),
  gate: {
    refetch: null as unknown as ReturnType<typeof vi.fn>,
    retry: null as unknown as ReturnType<typeof vi.fn>,
  },
}))

vi.mock('~/api/studio', () => ({ studioApi: { wake } }))

// Read by the gate stub below only when the shell mounts, long after this runs.
const enabled = ref(true)
const paused = ref(false)

vi.mock('~/composables/studio/useStudioGate', () => ({
  useStudioGate: () => ({
    workspace: computed(() => ({ id: 12, name: 'סביבה' })),
    workspaceId: computed(() => 12),
    ready: computed(() => true),
    enabled: computed(() => enabled.value),
    paused: computed(() => paused.value),
    failed: computed(() => false),
    retry: () => gate.retry(),
    query: { refetch: () => gate.refetch(), isFetching: ref(false) },
    mock: ref(false),
  }),
}))

mockNuxtImport('useRoute', () => () => ({ name: 'studio', query: {} }))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl') }))
mockNuxtImport('useBreadcrumbs', () => () => ({ dashboardCrumb: () => ({ label: 'ראשי', key: 'home' }) }))
mockNuxtImport('useChildBreadcrumbsState', () => () => ref(null))
mockNuxtImport('useWorkspaceAbilities', () => () => ({ can: () => false }))
mockNuxtImport('useOpnSeoMeta', () => () => {})

function translate(key: string) {
  const resolved = key.split('.').reduce<unknown>((node, segment) => (
    node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined
  ), he as unknown)
  return typeof resolved === 'string' ? resolved : key
}

function i18nStub() {
  return { locale: ref('he'), t: translate }
}

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import StudioShell from '../../pages/studio.vue'

const stubs = {
  ClientOnly: { template: '<div><slot /></div>' },
  NuxtPage: { template: '<main data-testid="studio-page">ספרייה</main>' },
  NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
  AppBreadcrumbs: true,
  StudioWorkspaceSwitcher: true,
  EnterpriseUsageChip: true,
  EnterpriseUsageNotice: true,
  UIcon: true,
  USkeleton: true,
  UButton: {
    props: ['label', 'loading', 'to'],
    template: '<button type="button" v-bind="$attrs">{{ label }}</button>',
  },
}

async function mountShell() {
  const wrapper = mount(StudioShell, { global: { stubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  enabled.value = true
  paused.value = false
  wake.mockReset()
  gate.refetch = vi.fn(() => Promise.resolve({}))
  gate.retry = vi.fn(() => Promise.resolve({}))
})

describe('studio shell and the power switch', () => {
  it('wakes the engine on open and says so above the page, which stays usable', async () => {
    wake.mockResolvedValue({ power: { managed: true, state: 'starting' } })
    const wrapper = await mountShell()

    expect(wake).toHaveBeenCalledWith(12, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    const status = wrapper.get('[data-testid="studio-wake-status"]')
    expect(status.attributes('role')).toBe('status')
    expect(status.attributes('aria-live')).toBe('polite')
    const banner = wrapper.get('[data-testid="studio-wake-banner"]')
    expect(banner.text()).toContain(he.studio.power.waking_title)
    expect(banner.text()).toContain(he.studio.power.waking_body)
    expect(wrapper.find('[data-testid="studio-page"]').exists()).toBe(true)
  })

  it('says nothing when the switch does not manage the engine', async () => {
    wake.mockResolvedValue({ power: { managed: false, state: 'ready' } })
    const wrapper = await mountShell()

    expect(wake).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="studio-wake-banner"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="studio-wake-status"]').text()).toBe('')
    expect(wrapper.find('[data-testid="studio-page"]').exists()).toBe(true)
  })

  it('shows a studio closed for now as paused rather than refused, and asks again on open', async () => {
    enabled.value = false
    paused.value = true
    const wrapper = await mountShell()

    const card = wrapper.get('[data-testid="studio-paused"]')
    expect(card.text()).toContain(he.studio.access.paused_title)
    expect(card.text()).toContain(he.studio.access.paused_body)
    expect(card.text()).not.toContain(he.studio.access.denied_title)
    expect(wrapper.find('[data-testid="studio-no-access"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-page"]').exists()).toBe(false)
    expect(gate.refetch).toHaveBeenCalledTimes(1)
    expect(wake).not.toHaveBeenCalled()

    await card.get('button').trigger('click')
    expect(card.get('button').text()).toBe(he.studio.access.paused_check)
    expect(gate.retry).toHaveBeenCalledTimes(1)
  })

  it('still tells a workspace without the studio that it has no access', async () => {
    enabled.value = false
    const wrapper = await mountShell()

    expect(wrapper.find('[data-testid="studio-no-access"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-paused"]').exists()).toBe(false)
    expect(gate.refetch).not.toHaveBeenCalled()
  })

  it('swaps to the paused card at once when a page’s call meets a closed studio', async () => {
    wake.mockResolvedValue({ power: { managed: true, state: 'ready' } })
    let answer!: () => void
    gate.refetch = vi.fn(() => new Promise<void>((resolve) => {
      answer = () => {
        enabled.value = false
        paused.value = true
        resolve()
      }
    }))
    const wrapper = await mountShell()
    expect(wrapper.find('[data-testid="studio-page"]').exists()).toBe(true)

    noteStudioResponse(403, { message: 'הסטודיו סגור כרגע', code: 'studio_paused' })
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-paused"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-page"]').exists()).toBe(false)
    expect(gate.refetch).toHaveBeenCalledTimes(1)

    // Several calls refused together ask once.
    noteStudioResponse(403, { code: 'studio_paused' })
    await flushPromises()
    expect(gate.refetch).toHaveBeenCalledTimes(1)

    answer()
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-paused"]').exists()).toBe(true)
  })
})
