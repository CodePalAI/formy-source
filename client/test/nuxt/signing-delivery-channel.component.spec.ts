// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import SigningFlowStepRow from '../../components/signing/SigningFlowStepRow.vue'

/**
 * Choosing how a signing request reaches its recipient.
 *
 * In Israel this is frequently the difference between a chain that moves and
 * one that stalls: managers answer WhatsApp and let email sit. The rules that
 * matter here are the ones that stop an owner silently ending up with a
 * configuration that cannot deliver — a phone channel with no number, two
 * competing sources for the same number, or a channel this deployment has no
 * provider for.
 */
// Seeded through the real Nuxt state rather than by stubbing the composable,
// so these tests exercise the same lookup path the editor uses.
const setMessagingFlags = (messaging: Record<string, unknown> | undefined) => {
  useState('featureFlags', () => ({})).value = messaging ? { messaging } : {}
}

const workspace = ref<Record<string, unknown>>({ id: 1, plan_tier: 'free' })
const openUpgrade = vi.fn()
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))

beforeEach(() => {
  workspace.value = { id: 1, plan_tier: 'lite' }
  setMessagingFlags(undefined)
  openUpgrade.mockReset()
})

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string) => key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)

const baseStep = {
  routing_order: 1,
  action: 'approve',
  assignment_mode: 'fixed',
  assigned_email: 'manager@example.com',
  delivery_channel: 'email',
  assigned_phone: null,
  assigned_phone_field_id: null,
}

const mountRow = (step: Record<string, unknown> = {}, props: Record<string, unknown> = {}) =>
  mount(SigningFlowStepRow, {
    props: {
      step: { ...baseStep, ...step },
      index: 0,
      emailFields: [{ id: 'email_field', name: 'Manager email' }],
      phoneFields: [{ id: 'phone_field', name: 'Mobile' }],
      ...props,
    },
    global: {
      stubs: {
        UFormField: { template: '<div><slot /></div>' },
        UInput: {
          props: ['modelValue', 'disabled', 'dir', 'type'],
          template: '<input :disabled="disabled" :dir="dir" :type="type" />',
        },
        USelect: {
          props: ['modelValue', 'items'],
          template: '<select />',
        },
        URadioGroup: { template: '<div />' },
        UCollapsible: { template: '<div data-advanced><slot /><slot name="content" /></div>' },
        UButton: { template: '<button><slot /></button>' },
        UAlert: {
          props: ['title', 'description'],
          template: '<div class="alert">{{ title }}</div>',
        },
        UIcon: { template: '<i />' },
        UCheckbox: {
          props: ['modelValue', 'label'],
          emits: ['update:modelValue'],
          template: '<label>{{ label }}<input type="checkbox" :aria-label="label" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" /></label>',
        },
        UTooltip: { template: '<div><slot /></div>' },
      },
      mocks: { $t: (key: string) => key },
    },
  })

describe('delivery channel selection', () => {
  it('gives labelled move and remove icon controls 44px minimum touch targets', () => {
    const row = mountRow()
    for (const key of ['move_up', 'move_down', 'remove_step']) {
      const button = row.get(`[aria-label="editor.signing.${key}"]`)
      expect(button.classes()).toContain('min-h-11')
      expect(button.classes()).toContain('min-w-11')
    }
    row.unmount()
  })

  it.each([true, false])('exposes the OTP choice outside Advanced and allows changing %s', async (value) => {
    const row = mountRow({ action: 'sign', require_identity_verification: value })
    const input = row.get('[aria-label="editor.signing.require_otp"]')
    expect((input.element as HTMLInputElement).checked).toBe(value)
    expect(input.element.closest('[data-advanced]')).toBeNull()
    await input.setValue(!value)
    expect(row.emitted('update')?.[0][0]).toEqual({ require_identity_verification: !value })
    row.unmount()
  })
  it('offers every channel, including ones needing setup', () => {
    // Hiding an unconfigured channel leaves an owner comparing us against a
    // competitor that advertises WhatsApp and concluding we cannot do it.
    const options = mountRow().vm.channelOptions.map((o: { value: string }) => o.value)

    expect(options).toEqual(['email', 'whatsapp', 'sms'])
  })

  it('treats a step with no channel as email', () => {
    // The column was added to live rows, which read back null.
    expect(mountRow({ delivery_channel: null }).vm.usesPhone).toBe(false)
  })

  it('asks for a phone only on the channels that need one', () => {
    expect(mountRow({ delivery_channel: 'email' }).vm.usesPhone).toBe(false)
    expect(mountRow({ delivery_channel: 'sms' }).vm.usesPhone).toBe(true)
    expect(mountRow({ delivery_channel: 'whatsapp' }).vm.usesPhone).toBe(true)
  })

  it('clears the number when the owner goes back to email', () => {
    // Otherwise a number left over from an earlier edit reappears if they
    // change their mind again, and the server is asked to store a number for
    // a channel that does not use one.
    const row = mountRow({ delivery_channel: 'whatsapp', assigned_phone: '+972522345678' })

    row.vm.onChannelChange('email')

    expect(row.emitted('update')?.[0][0]).toEqual({
      delivery_channel: 'email',
      assigned_phone: null,
      assigned_phone_field_id: null,
    })
  })

  it('keeps the number when switching between two phone channels', () => {
    // Moving from SMS to WhatsApp is a change of pipe, not of recipient.
    const row = mountRow({ delivery_channel: 'sms', assigned_phone: '+972522345678' })

    row.vm.onChannelChange('whatsapp')

    expect(row.emitted('update')?.[0][0]).toEqual({ delivery_channel: 'whatsapp' })
  })

  it('makes the two phone sources mutually exclusive', () => {
    // A fixed number and a field would both resolve at send time, and
    // whichever won would be arbitrary.
    const row = mountRow({ delivery_channel: 'sms', assigned_phone: '+972522345678' })

    row.vm.onPhoneFieldChange('phone_field')

    expect(row.emitted('update')?.[0][0]).toEqual({
      assigned_phone_field_id: 'phone_field',
      assigned_phone: null,
    })
  })

  it('offers text fields as a phone source, matching the server', () => {
    // Hebrew forms in the wild collect mobiles in plain text constantly.
    const values = mountRow({ delivery_channel: 'sms' }).vm.phoneFieldOptions
      .map((o: { value: string | null }) => o.value)

    expect(values).toContain('phone_field')
    // Always an explicit "use a fixed number instead" escape.
    expect(values).toContain(null)
  })

  it('renders the phone input left-to-right inside an RTL editor', () => {
    // A phone number is not Hebrew text. Left to inherit RTL it renders with
    // the country code stranded on the wrong end and reads as a typo.
    const input = mountRow({ delivery_channel: 'sms' })
      .findAll('input')
      .find((i) => i.attributes('type') === 'tel')

    expect(input?.attributes('dir')).toBe('ltr')
  })
})

describe('when the provider is not configured', () => {
  it('warns rather than silently falling back to email', () => {
    setMessagingFlags({ whatsapp: false, sms: false })

    const row = mountRow({ delivery_channel: 'whatsapp', assigned_phone: '+972522345678' })

    expect(row.vm.channelNeedsSetup).toBe(true)
    expect(row.find('.alert').exists()).toBe(true)

    setMessagingFlags(undefined)
  })

  describe('phone-delivery plan discovery', () => {
    it.each(['sms', 'whatsapp'])('keeps configured %s selectable but opens Lite pricing without changing the step', channel => {
      workspace.value = { id: 1, plan_tier: 'free' }
      useState('featureFlags').value = { billing: { enabled: true }, messaging: { whatsapp: true, sms: true } }
      const row = mountRow()
      const option = row.vm.channelOptions.find((item: { value: string }) => item.value === channel)
      const event = { preventDefault: vi.fn() }
      option.onSelect(event)
      row.vm.onChannelChange(channel)
      expect(event.preventDefault).toHaveBeenCalledOnce()
      expect(row.emitted('update')).toBeUndefined()
      expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'phone_delivery', target_plan: 'lite' }), expect.any(Object))
    })

    it('still allows phone channels already included in the plan', () => {
      useState('featureFlags').value = { billing: { enabled: true }, messaging: { whatsapp: true, sms: true } }
      workspace.value = { id: 1, plan_tier: 'lite' }
      const row = mountRow()
      row.vm.onChannelChange('whatsapp')
      expect(row.emitted('update')?.[0][0]).toEqual({ delivery_channel: 'whatsapp' })
      expect(openUpgrade).not.toHaveBeenCalled()
    })

    it('previews saved phone details after downgrade without accepting changes, while email remains available', () => {
      useState('featureFlags').value = { billing: { enabled: true }, messaging: { whatsapp: true, sms: true } }
      workspace.value = { id: 1, plan_tier: 'free' }
      const row = mountRow({ delivery_channel: 'sms', assigned_phone: '+972522345678' })
      expect(row.find('[inert] input[type="tel"]').exists()).toBe(true)
      row.vm.onPhoneFieldChange('phone_field')
      expect(row.emitted('update')).toBeUndefined()
      expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'lite' }), expect.any(Object))

      row.vm.onChannelChange('email')
      expect(row.emitted('update')?.[0][0]).toMatchObject({ delivery_channel: 'email', assigned_phone: null })
    })

    it('does not sell a plan as a solution to missing messaging-provider setup', () => {
      workspace.value = { id: 1, plan_tier: 'free' }
      useState('featureFlags').value = { billing: { enabled: true }, messaging: { whatsapp: false, sms: false } }
      const row = mountRow()
      row.vm.onChannelChange('sms')
      expect(row.emitted('update')?.[0][0]).toEqual({ delivery_channel: 'sms' })
      expect(openUpgrade).not.toHaveBeenCalled()
    })
  })

  it('says nothing when the channel works', () => {
    setMessagingFlags({ whatsapp: true, sms: true })

    const row = mountRow({ delivery_channel: 'whatsapp', assigned_phone: '+972522345678' })

    expect(row.vm.channelNeedsSetup).toBe(false)

    setMessagingFlags(undefined)
  })

  it('assumes available while the flag payload is still in flight', () => {
    setMessagingFlags(undefined)

    // Defaulting to unavailable would flash a warning on every page load and
    // then retract it, which reads as a broken feature.
    expect(mountRow({ delivery_channel: 'sms' }).vm.channelNeedsSetup).toBe(false)
  })

  it('trusts an enterprise contract that opens a channel for this workspace alone', () => {
    // The deployment's flags answer for everyone; the contract's workspace
    // payload answers for the workspaces it covers.
    setMessagingFlags({ whatsapp: false, sms: false })
    const covered = { id: 1, plan_tier: 'enterprise', enterprise: { channels: { whatsapp: true, sms: false } } }
    const phone = { assigned_phone: '+972522345678' }

    expect(mountRow({ delivery_channel: 'whatsapp', ...phone }, { workspace: covered }).vm.channelNeedsSetup).toBe(false)
    expect(mountRow({ delivery_channel: 'sms', ...phone }, { workspace: covered }).vm.channelNeedsSetup).toBe(true)
    expect(mountRow({ delivery_channel: 'whatsapp', ...phone }, { workspace: { id: 2, plan_tier: 'lite' } }).vm.channelNeedsSetup).toBe(true)

    setMessagingFlags(undefined)
  })

  it('never warns about email, which needs no provider', () => {
    setMessagingFlags({ whatsapp: false, sms: false })

    expect(mountRow({ delivery_channel: 'email' }).vm.channelNeedsSetup).toBe(false)

    setMessagingFlags(undefined)
  })

  it.each(['sms', 'whatsapp'])('honours an excluded %s channel even while rollout flags are on', channel => {
    setMessagingFlags({ whatsapp: true, sms: true })
    const covered = {
      id: 1,
      plan_tier: 'enterprise',
      features: { phone_delivery: false, sms: false, whatsapp: false },
      enterprise: { channels: { whatsapp: false, sms: false } },
    }
    const row = mountRow({ delivery_channel: channel }, { workspace: covered })

    expect(row.vm.channelAvailability).toEqual({ email: true, sms: false, whatsapp: false })
    expect(row.vm.channelNeedsSetup).toBe(true)
    row.vm.onChannelChange('email')
    expect(row.emitted('update')?.[0][0]).toMatchObject({ delivery_channel: 'email' })
    expect(openUpgrade).not.toHaveBeenCalled()
    row.unmount()
  })

  it('preserves rollout fallback for legacy contract payloads without channel answers', () => {
    setMessagingFlags({ whatsapp: false, sms: true })
    const row = mountRow({}, { workspace: { id: 1, plan_tier: 'enterprise', enterprise: {} } })

    expect(row.vm.channelAvailability).toEqual({ email: true, sms: true, whatsapp: false })
    row.unmount()
  })

  it('preserves rollout for legacy false channel values without a projected exclusion', () => {
    setMessagingFlags({ whatsapp: true, sms: true })
    const row = mountRow({}, {
      workspace: { id: 1, plan_tier: 'enterprise', enterprise: { channels: { whatsapp: false, sms: false } } },
    })

    expect(row.vm.channelAvailability).toEqual({ email: true, sms: true, whatsapp: true })
    row.unmount()
  })
})
