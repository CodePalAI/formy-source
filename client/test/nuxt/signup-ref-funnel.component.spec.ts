// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import fixture from '../fixtures/signup-ref-funnel.json'
import he from '../../i18n/lang/he.json'
// @ts-expect-error Vue SFC import
import SignupRefFunnel from '../../components/backoffice/analytics/BackofficeSignupRefFunnel.vue'

const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: { get } }))
vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

function i18nStub() {
  return {
    locale: ref('he'),
    t: (key: string, params: Record<string, unknown> = {}) => {
      const message = key.split('.').reduce<any>((node, part) => node?.[part], he)
      return typeof message === 'string'
        ? message.replace(/\{(\w+)\}/g, (_match, part) => String(params[part] ?? `{${part}}`)) : key
    },
  }
}

const copy = he.admin.backoffice.signup_ref_funnel
const DAY = 86400000
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', '+00:00')
const wrappers: VueWrapper[] = []
const clients: QueryClient[] = []

/** The recorded API payload, re-anchored on the requested bounds the way the server would echo them. */
function payload(params: Record<string, any>) {
  if (params.mode === 'compare') {
    const raw = JSON.parse(JSON.stringify(fixture.compare))
    const split = Date.parse(params.split_at)
    const end = split + Number(params.window_days) * DAY
    const asOf = Date.parse(params.as_of)
    Object.assign(raw, { split_at: iso(split), window_days: Number(params.window_days), follow_up_seconds: (asOf - end) / 1000, ref_prefix: params.ref_prefix ?? null })
    Object.assign(raw.after, { signup_from: iso(split), signup_to_exclusive: iso(end), observed_at: iso(asOf) })
    Object.assign(raw.before, { signup_from: iso(split - (end - split)), signup_to_exclusive: iso(split), observed_at: iso(asOf - (end - split)) })
    return raw
  }
  const raw = JSON.parse(JSON.stringify(fixture.range))
  Object.assign(raw.window, { signup_from: params.from, signup_to_exclusive: params.to, observed_at: params.as_of })
  return raw
}

function mountReport() {
  const client = new QueryClient()
  clients.push(client)
  const wrapper = mount(SignupRefFunnel, {
    global: {
      plugins: [[VueQueryPlugin, { queryClient: client }]],
      stubs: {
        TextInput: {
          props: ['id', 'name', 'modelValue', 'nativeType', 'label', 'help'],
          emits: ['update:modelValue'],
          template: '<div><label :for="id">{{ label }}</label><input :id="id" :name="name" :type="nativeType || \'text\'" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"><p>{{ help }}</p></div>',
        },
        UButton: {
          props: ['type', 'loading', 'disabled'],
          template: '<button :type="type || \'button\'" :disabled="disabled || loading"><slot /></button>',
        },
        UAlert: {
          props: ['title', 'description'],
          template: '<div><h4>{{ title }}</h4><p>{{ description }}</p></div>',
        },
        UBadge: { template: '<span><slot /></span>' },
        USkeleton: { template: '<div />' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

async function apply(wrapper: VueWrapper) {
  await wrapper.get('[data-testid="signup-ref-form"]').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-09T12:00:00.999Z'))
  vi.stubGlobal('useI18n', i18nStub)
  get.mockReset().mockImplementation((_path, options) => Promise.resolve(payload(options.params)))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => { client.unmount(); client.clear() })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('signup ref funnel', () => {
  it('stays idle with labelled inputs and makes no request while editing', async () => {
    const wrapper = mountReport()
    expect(wrapper.get('[data-testid="signup-ref-idle"]').text()).toBe(copy.idle)
    expect(wrapper.text()).toContain('Asia/Jerusalem')
    await wrapper.get('[data-testid="signup-ref-prefix"] input').setValue('home_')
    await wrapper.get('[data-testid="signup-ref-mode-compare"]').trigger('click')
    expect(get).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="signup-ref-refresh"]').attributes('disabled')).toBeDefined()
    for (const input of wrapper.findAll('input')) {
      expect(wrapper.find(`label[for="${input.attributes('id')}"]`).exists()).toBe(true)
    }
  })

  it('shows each ref with counts, rates, small-sample flags and unknown signups kept in scope', async () => {
    const wrapper = mountReport()
    await wrapper.get('[data-testid="signup-ref-from"] input').setValue('2026-08-01')
    await wrapper.get('[data-testid="signup-ref-to"] input').setValue('2026-09-01')
    await apply(wrapper)

    expect(get).toHaveBeenCalledTimes(1)
    expect(get.mock.calls[0][0]).toBe('/admin/analytics/signup-refs')
    expect(get.mock.calls[0][1].params).toEqual({
      mode: 'range', from: '2026-07-31T21:00:00Z', to: '2026-08-31T21:00:00Z', as_of: '2026-09-09T12:00:00Z',
    })
    expect(wrapper.get('[data-testid="signup-ref-cohort-accounts"]').text()).toBe('11')
    expect(wrapper.get('[data-testid="signup-ref-unknown-ref-accounts"]').text()).toBe('1')
    expect(wrapper.get('[data-testid="signup-ref-unknown-warning"]').text()).toContain('1')

    const hero = wrapper.get('[data-testid="signup-ref-row-home_hero"]')
    expect(hero.get('[data-metric="signups"]').text()).toBe('5')
    expect(hero.get('[data-metric="activated"]').text()).toContain('3')
    expect(hero.get('[data-metric="activated"]').text()).toContain('60.0%')
    expect(hero.get('[data-metric="paid"]').text()).toBe(copy.unavailable)
    expect(hero.find('[data-testid="signup-ref-small-sample"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="signup-ref-row-unknown"]').text()).toContain(copy.label_unknown)
    expect(wrapper.get('[data-testid="signup-ref-row-total"] [data-metric="signups"]').text()).toBe('11')

    await wrapper.get('[data-testid="signup-ref-horizon-as_of"]').trigger('click')
    expect(hero.get('[data-metric="paid"]').text()).toContain('20.0%')
    expect(wrapper.text()).not.toContain('admin.backoffice.')
  })

  it('compares before and after windows split at the chosen date with deltas and comparability', async () => {
    const wrapper = mountReport()
    await wrapper.get('[data-testid="signup-ref-mode-compare"]').trigger('click')
    await wrapper.get('[data-testid="signup-ref-split"] input').setValue('2026-08-20')
    await wrapper.get('[data-testid="signup-ref-window-days"] input').setValue('7')
    await wrapper.get('[data-testid="signup-ref-prefix"] input').setValue('')
    await apply(wrapper)

    expect(get.mock.calls[0][1].params).toEqual({
      mode: 'compare', split_at: '2026-08-19T21:00:00Z', window_days: 7, as_of: '2026-09-09T12:00:00Z',
    })
    expect(wrapper.get('[data-testid="signup-ref-window-before"]').text()).toContain('2026-08-12T21:00:00Z')
    expect(wrapper.get('[data-testid="signup-ref-window-after"]').text()).toContain('2026-08-26T21:00:00Z')
    expect(wrapper.get('[data-testid="signup-ref-compare-note"]').text()).toContain('13.6')

    const hero = wrapper.get('[data-testid="signup-ref-row-home_hero"]')
    expect(hero.get('[data-metric="signups"]').text()).toContain('1 → 2')
    const delta = hero.get('[data-metric="activated"] [data-testid="signup-ref-delta"]')
    expect(delta.attributes('data-comparable')).toBe('false')
    expect(delta.text()).toContain(copy.not_comparable)
    expect(wrapper.get('[data-testid="signup-ref-row-pricing_hero"] [data-metric="activated"]').text()).toContain('—')
    expect(wrapper.text()).not.toContain('admin.backoffice.')
  })

  it('validates the selection locally and rejects a response that does not add up', async () => {
    const wrapper = mountReport()
    await wrapper.get('[data-testid="signup-ref-prefix"] input').setValue('home hero')
    await apply(wrapper)
    expect(get).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="signup-ref-validation"]').text()).toContain(copy.validation_prefix)

    get.mockImplementation((_path, options) => {
      const raw = payload(options.params)
      raw.window.totals.signups += 1
      return Promise.resolve(raw)
    })
    await wrapper.get('[data-testid="signup-ref-prefix"] input').setValue('')
    await apply(wrapper)
    expect(wrapper.get('[data-testid="signup-ref-error"]').text()).toContain(copy.error_invalid_response_title)
    expect(wrapper.find('[data-testid="signup-ref-results"]').exists()).toBe(false)
  })
})
