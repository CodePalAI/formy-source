// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, ref } from 'vue'
import he from '../../i18n/lang/he.json'

enableAutoUnmount(afterEach)

/**
 * "עין שנייה" while Studio's power switch is off: the shell says above every
 * page that new checks wait, and asks again each time it is opened; the page
 * stays usable. The drop zone says why it is off.
 */

const { gate } = vi.hoisted(() => ({
  gate: {
    refetch: null as unknown as ReturnType<typeof vi.fn>,
    retry: null as unknown as ReturnType<typeof vi.fn>,
  },
}))

const enabled = ref(true)
const paused = ref(false)

vi.mock('~/composables/review/useReviewGate', () => ({
  useReviewGate: () => ({
    ready: computed(() => true),
    enabled: computed(() => enabled.value),
    paused: computed(() => paused.value),
    failed: computed(() => false),
    retry: () => gate.retry(),
    query: { refetch: () => gate.refetch(), isFetching: ref(false) },
  }),
}))

mockNuxtImport('useRoute', () => () => ({ name: 'review', query: {} }))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl') }))
mockNuxtImport('useBreadcrumbs', () => () => ({ dashboardCrumb: () => ({ label: 'ראשי', key: 'home' }) }))
mockNuxtImport('useChildBreadcrumbsState', () => () => ref(null))
mockNuxtImport('useOpnSeoMeta', () => () => {})

function translate(key: string, params: Record<string, unknown> = {}) {
  const resolved = key.split('.').reduce<unknown>((node, segment) => (
    node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined
  ), he as unknown)
  if (typeof resolved !== 'string') return key
  return resolved.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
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
import ReviewShell from '../../pages/review.vue'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import ReviewDropZone from '../../components/review/ReviewDropZone.vue'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import ReviewVerdictStrip from '../../components/review/ReviewVerdictStrip.vue'

const UButton = {
  props: ['label', 'loading', 'to', 'disabled'],
  template: '<button type="button" :disabled="disabled" v-bind="$attrs">{{ label }}</button>',
}

const stubs = {
  ClientOnly: { template: '<div><slot /></div>' },
  NuxtPage: { template: '<main data-testid="review-page">תור</main>' },
  AppBreadcrumbs: true,
  ReviewNoAccess: { template: '<div data-testid="review-no-access" />' },
  UIcon: true,
  USkeleton: true,
  UButton,
}

async function mountShell() {
  const wrapper = mount(ReviewShell, { global: { stubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  enabled.value = true
  paused.value = false
  gate.refetch = vi.fn(() => Promise.resolve({}))
  gate.retry = vi.fn(() => Promise.resolve({}))
})

describe('review shell and the power switch', () => {
  it('says above the page that new checks wait, keeps the page, and asks again on open', async () => {
    paused.value = true
    const wrapper = await mountShell()

    const notice = wrapper.get('[data-testid="review-paused"]')
    expect(notice.text()).toContain(he.review.paused.title)
    expect(notice.text()).toContain(he.review.paused.body)
    expect(wrapper.find('[data-testid="review-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="review-no-access"]').exists()).toBe(false)
    expect(gate.refetch).toHaveBeenCalledTimes(1)

    const refresh = notice.get('[data-testid="review-paused-refresh"]')
    expect(refresh.text()).toBe(he.review.paused.refresh)
    await refresh.trigger('click')
    expect(gate.retry).toHaveBeenCalledTimes(1)
  })

  it('says nothing and asks nothing when checks are open', async () => {
    const wrapper = await mountShell()

    expect(wrapper.find('[data-testid="review-paused"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="review-page"]').exists()).toBe(true)
    expect(gate.refetch).not.toHaveBeenCalled()
  })

  it('shows the notice when the answer turns paused while the page is open', async () => {
    const wrapper = await mountShell()
    expect(wrapper.find('[data-testid="review-paused"]').exists()).toBe(false)

    paused.value = true
    await flushPromises()
    expect(wrapper.find('[data-testid="review-paused"]').exists()).toBe(true)
  })
})

describe('the drop zone while new checks are paused', () => {
  const limits = { maxPages: 12, maxFiles: 40, maxFileMb: 25 }

  it('says new checks are paused and takes no file', () => {
    const wrapper = mount(ReviewDropZone, { props: { disabled: true, paused: true, limits }, global: { stubs: { UButton } } })

    expect(wrapper.text()).toContain(he.review.drop.paused)
    expect(wrapper.text()).not.toContain(he.review.drop.read_only)
    expect(wrapper.get('[data-testid="review-choose-files"]').attributes('disabled')).toBeDefined()
  })

  it('still says read-only for a member who may not write', () => {
    const wrapper = mount(ReviewDropZone, { props: { disabled: true, limits }, global: { stubs: { UButton } } })

    expect(wrapper.text()).toContain(he.review.drop.read_only)
    expect(wrapper.text()).not.toContain(he.review.drop.paused)
  })
})

describe('a review while new checks are paused', () => {
  const failed = { id: 'd1', status: 'failed', file: { name: 'הצעה.pdf' }, file_url: '/original.pdf', error: { message_he: 'הבדיקה לא הושלמה' } }
  const UDropdownMenu = {
    props: ['items'],
    template: '<div><ul data-testid="strip-menu"><li v-for="item in items[0]" :key="item.label">{{ item.label }}</li></ul><slot /></div>',
  }

  function mountStrip(canCheck: boolean) {
    return mount(ReviewVerdictStrip, {
      props: { document: failed, canWrite: true, canCheck },
      global: { stubs: { UButton, UDropdownMenu, UIcon: true } },
    })
  }

  it('offers no recheck or retry, and keeps the original and delete', () => {
    const wrapper = mountStrip(false)

    expect(wrapper.find('[data-testid="review-recheck"]').exists()).toBe(false)
    const menu = wrapper.get('[data-testid="strip-menu"]').text()
    expect(menu).not.toContain(he.review.actions.retry)
    expect(menu).toContain(he.review.actions.original)
    expect(menu).toContain(he.review.actions.delete)
  })

  it('offers both again once checks are open', () => {
    const wrapper = mountStrip(true)

    expect(wrapper.find('[data-testid="review-recheck"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="strip-menu"]').text()).toContain(he.review.actions.retry)
  })
})
