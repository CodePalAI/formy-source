// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { ref } from 'vue'
import he from '../../i18n/lang/he.json'

const { studioPower, updateStudioPower, alertSpy } = vi.hoisted(() => ({
  studioPower: vi.fn(),
  updateStudioPower: vi.fn(),
  alertSpy: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('~/api/backoffice', () => ({ backofficeApi: { studioPower, updateStudioPower } }))
mockNuxtImport('useAlert', () => () => alertSpy)
mockNuxtImport('useOpnSeoMeta', () => vi.fn())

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
vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import StudioPowerPage from '../../pages/admin/studio-power.vue'

/**
 * The admin page for Document Studio's power switch. Moving the switch
 * changes production capacity at once, so these cover what an operator must
 * be able to trust: the status reads true (counts, sizes, why, who asked), a
 * new position is confirmed before it is sent, what the switch did is said
 * out loud, and a switch that manages nothing here says so.
 */

const copy = he.admin.backoffice.studio_power
const NOW = new Date('2026-10-20T10:00:00Z')
const wrappers: VueWrapper[] = []
let client: QueryClient

function minutesAgo(minutes: number) {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString()
}

function status(overrides: Record<string, unknown> = {}) {
  return {
    mode: 'fixed',
    modes: ['fixed', 'off', 'auto', 'always_on'],
    set_by: 'נועה כהן',
    set_by_id: 3,
    set_at: minutesAgo(120),
    note: 'ברירת המחדל עד ההשקה',
    configured: true,
    managed: false,
    unreadable: false,
    engine_state: null,
    engines: { desired: 1, running: 1, pending: 0, fixed: 1, max: 3, cpu: 1024, memory: 2048 },
    workers: { desired: 2, running: null, pending: null, fixed: 2, max: 4, cpu: 512, memory: 1536 },
    observed_at: minutesAgo(1),
    decision: { engines: 1, workers: 2, reason: 'fixed', in_hours: true, at: minutesAgo(1) },
    last_change: {
      at: minutesAgo(90),
      mode: 'auto',
      from: { engines: 0, workers: 0 },
      to: { engines: 1, workers: 2 },
      reason: 'load',
      source: 'queued:ApplyStudioRunItem',
    },
    demand: { backlog: 3, reserved: 1, in_flight: 2, active_runs: 1 },
    last_activity_at: minutesAgo(2),
    heartbeat_at: minutesAgo(1),
    business_hours: { timezone: 'Asia/Jerusalem', days: [0, 1, 2, 3, 4], open: '08:00', close: '19:00', open_now: true },
    cool_down_minutes: 15,
    sleep_after_minutes: 30,
    estimates_usd_month: { fixed: 412, always_on: 180, auto: 95, off: 0 },
    ...overrides,
  }
}

const stubs = {
  UButton: {
    props: ['type', 'disabled', 'loading'],
    template: '<button :type="type || \'button\'" :disabled="disabled || loading"><slot /></button>',
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  USkeleton: { template: '<div class="skeleton" />' },
  URadioGroup: {
    props: ['modelValue', 'items', 'legend'],
    emits: ['update:modelValue'],
    template: `
      <fieldset>
        <legend>{{ legend }}</legend>
        <label v-for="item in items" :key="item.value">
          <input type="radio" :value="item.value" :checked="modelValue === item.value" @change="$emit('update:modelValue', item.value)">
          <slot name="label" :item="item" />
          <slot name="description" :item="item" />
        </label>
      </fieldset>`,
  },
  UFormField: { props: ['label', 'help'], template: '<div><label>{{ label }}</label><slot /><p>{{ help }}</p></div>' },
  UTextarea: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UModal: {
    props: ['open', 'title'],
    template: '<div v-if="open" class="modal" role="dialog"><h2>{{ title }}</h2><slot name="body" /><slot name="footer" /></div>',
  },
  BackofficeTimeAgo: { props: ['value', 'emptyText'], template: '<time>{{ value || emptyText }}</time>' },
}

async function mountPage() {
  const wrapper = mount(StudioPowerPage, {
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]], stubs },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

function pair(from: number, to: number) {
  return copy.change.pair.replace('{from}', String(from)).replace('{to}', String(to))
}

function text(wrapper: VueWrapper, testid: string) {
  return wrapper.get(`[data-testid="${testid}"]`).text()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  studioPower.mockReset().mockResolvedValue({ data: status() })
  updateStudioPower.mockReset()
  alertSpy.success.mockReset()
  alertSpy.error.mockReset()
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  client.clear()
  vi.useRealTimers()
})

describe('admin studio power page', () => {
  it('shows where the switch stands, what each position costs, and what runs now', async () => {
    const wrapper = await mountPage()

    expect(studioPower).toHaveBeenCalledTimes(1)
    expect(text(wrapper, 'studio-power-current-mode')).toBe(copy.modes.fixed.label)
    expect(text(wrapper, 'studio-power-current-note')).toContain('ברירת המחדל עד ההשקה')
    expect(wrapper.text()).toContain(copy.mode.set_by.replace('{name}', 'נועה כהן'))
    expect(text(wrapper, 'studio-power-estimate-fixed')).toContain('412')
    expect(text(wrapper, 'studio-power-estimate-auto')).toContain('95')
    expect(text(wrapper, 'studio-power-estimate-off')).toContain('0')
    expect(wrapper.get('[data-testid="studio-power-submit"]').attributes('disabled')).toBeDefined()

    expect(text(wrapper, 'studio-power-engine-state')).toBe(copy.engine_states.unmanaged)
    expect(text(wrapper, 'studio-power-engines-desired')).toBe('1')
    expect(text(wrapper, 'studio-power-engines-max')).toBe('3')
    expect(text(wrapper, 'studio-power-engines-size')).toBe('1 vCPU · 2 GB')
    expect(text(wrapper, 'studio-power-workers-size')).toBe('0.5 vCPU · 1.5 GB')
    expect(text(wrapper, 'studio-power-workers-running')).toContain(copy.unknown)
    expect(text(wrapper, 'studio-power-decision-reason')).toBe(copy.reasons.fixed)
    expect(text(wrapper, 'studio-power-change-engines')).toBe(pair(0, 1))
    expect(text(wrapper, 'studio-power-change-workers')).toBe(pair(0, 2))
    expect(text(wrapper, 'studio-power-change-source')).toContain(copy.sources.queued)
    expect(text(wrapper, 'studio-power-change-source')).toContain('ApplyStudioRunItem')
    expect(text(wrapper, 'studio-power-demand-backlog')).toContain('3')
    expect(text(wrapper, 'studio-power-open-now')).toBe(copy.hours.open_now)
    expect(text(wrapper, 'studio-power-days').split(',')).toHaveLength(5)
    expect(text(wrapper, 'studio-power-hours')).toContain('08:00–19:00')
    expect(text(wrapper, 'studio-power-hours')).toContain('Asia/Jerusalem')
    expect(wrapper.find('[data-testid="studio-power-heartbeat-late"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid^="studio-power-notice-"]').exists()).toBe(false)
  })

  it('says when the switch manages nothing here, or cannot read its setting', async () => {
    studioPower.mockResolvedValue({ data: status({ configured: false, unreadable: true, heartbeat_at: null }) })
    const wrapper = await mountPage()

    expect(text(wrapper, 'studio-power-notice-not_configured')).toBe(copy.notices.not_configured)
    expect(text(wrapper, 'studio-power-notice-unreadable')).toBe(copy.notices.unreadable)
    // Nothing runs a controller where nothing is managed, so its silence is no news.
    expect(wrapper.find('[data-testid^="studio-power-notice-heartbeat"]').exists()).toBe(false)

    await wrapper.get('input[type="radio"][value="auto"]').trigger('change')
    expect(wrapper.get('[data-testid="studio-power-submit"]').attributes('disabled')).toBeDefined()
  })

  it('warns when the controller is late', async () => {
    studioPower.mockResolvedValue({ data: status({ heartbeat_at: minutesAgo(10) }) })
    const wrapper = await mountPage()

    expect(text(wrapper, 'studio-power-notice-heartbeat_stale')).toBe(copy.notices.heartbeat_stale)
    expect(text(wrapper, 'studio-power-heartbeat-late')).toBe(copy.activity.late)
  })

  it('warns when the controller has never reported', async () => {
    studioPower.mockResolvedValue({ data: status({ heartbeat_at: null }) })
    const wrapper = await mountPage()

    expect(text(wrapper, 'studio-power-notice-heartbeat_missing')).toBe(copy.notices.heartbeat_missing)
  })

  it('asks before switching, sends the new position once, and says what it did', async () => {
    const wrapper = await mountPage()
    await wrapper.get('input[type="radio"][value="auto"]').trigger('change')

    expect((wrapper.get('[data-testid="studio-power-note"]').element as HTMLTextAreaElement).value).toBe('')
    expect(text(wrapper, 'studio-power-submit')).toBe(copy.mode.switch.replace('{mode}', copy.modes.auto.label))

    await wrapper.get('[data-testid="studio-power-form"]').trigger('submit')
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain(copy.confirm.title.replace('{mode}', copy.modes.auto.label))
    expect(dialog.text()).toContain(copy.confirm.body)
    expect(dialog.text()).toContain(copy.modes.auto.hint)
    expect(updateStudioPower).not.toHaveBeenCalled()

    const switched = status({ mode: 'auto', managed: true, engine_state: 'asleep', note: null })
    studioPower.mockResolvedValue({ data: switched })
    updateStudioPower.mockResolvedValue({
      data: {
        ...switched,
        applied: {
          at: NOW.toISOString(),
          mode: 'auto',
          from: { engines: 1, workers: 2 },
          to: { engines: 0, workers: 0 },
          reason: 'sleeping',
          source: 'admin',
        },
        apply_error: null,
      },
    })
    await wrapper.get('[data-testid="studio-power-confirm"]').trigger('click')
    await flushPromises()

    expect(updateStudioPower).toHaveBeenCalledExactlyOnceWith({ mode: 'auto', note: null })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(alertSpy.success).toHaveBeenCalledWith(copy.saved)
    const result = text(wrapper, 'studio-power-result-applied')
    expect(result).toContain(copy.result.applied)
    expect(result).toContain(pair(1, 0))
    expect(result).toContain(copy.reasons.sleeping)
    expect(text(wrapper, 'studio-power-current-mode')).toBe(copy.modes.auto.label)
    expect(text(wrapper, 'studio-power-engine-state')).toBe(copy.engine_states.asleep)
    expect(wrapper.get('[data-testid="studio-power-result-region"]').attributes('role')).toBe('status')
  })

  it('says so when the new position was saved but could not be applied at once', async () => {
    const wrapper = await mountPage()
    await wrapper.get('input[type="radio"][value="off"]').trigger('change')
    await wrapper.get('[data-testid="studio-power-form"]').trigger('submit')

    const off = status({ mode: 'off', managed: true, note: null })
    studioPower.mockResolvedValue({ data: off })
    updateStudioPower.mockResolvedValue({ data: { ...off, applied: null, apply_error: 'apply_failed' } })
    await wrapper.get('[data-testid="studio-power-confirm"]').trigger('click')
    await flushPromises()

    expect(text(wrapper, 'studio-power-result-apply_failed')).toContain(copy.result.apply_failed)
  })

  it('saves a note on the same position without asking', async () => {
    const wrapper = await mountPage()
    await wrapper.get('[data-testid="studio-power-note"]').setValue('  נשאר קבוע עד יום ראשון  ')
    expect(text(wrapper, 'studio-power-submit')).toBe(copy.mode.save_note)

    const noted = status({ note: 'נשאר קבוע עד יום ראשון' })
    studioPower.mockResolvedValue({ data: noted })
    updateStudioPower.mockResolvedValue({ data: { ...noted, applied: null, apply_error: null } })
    await wrapper.get('[data-testid="studio-power-form"]').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(updateStudioPower).toHaveBeenCalledExactlyOnceWith({ mode: 'fixed', note: 'נשאר קבוע עד יום ראשון' })
    expect(text(wrapper, 'studio-power-result-unmanaged')).toContain(copy.result.unmanaged)
  })

  it('shows the server’s own reason when a switch is refused', async () => {
    const wrapper = await mountPage()
    await wrapper.get('input[type="radio"][value="always_on"]').trigger('change')
    await wrapper.get('[data-testid="studio-power-form"]').trigger('submit')

    updateStudioPower.mockRejectedValue({ status: 503, data: { message: 'לא הצלחנו לקרוא את ההגדרה', code: 'settings_unreadable' } })
    await wrapper.get('[data-testid="studio-power-confirm"]').trigger('click')
    await flushPromises()

    expect(alertSpy.error).toHaveBeenCalledWith('לא הצלחנו לקרוא את ההגדרה')
    expect(wrapper.find('[data-testid^="studio-power-result-"]:not([data-testid="studio-power-result-region"])').exists()).toBe(false)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('explains a status that could not be read and offers to try again', async () => {
    studioPower.mockRejectedValue({ status: 500, data: { message: 'Server Error' } })
    const wrapper = await mountPage()

    const failed = wrapper.get('[data-testid="studio-power-load-failed"]')
    expect(failed.attributes('role')).toBe('alert')
    expect(failed.text()).toContain(copy.load_failed)

    studioPower.mockResolvedValue({ data: status() })
    await failed.get('button').trigger('click')
    await flushPromises()
    expect(text(wrapper, 'studio-power-current-mode')).toBe(copy.modes.fixed.label)
  })
})
