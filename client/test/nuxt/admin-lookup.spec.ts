// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'

import { backofficeCapabilities } from '~/lib/backoffice/access.js'
import LookupSearch from '~/components/backoffice/lookup/LookupSearch.vue'
import LookupConfirm from '~/components/backoffice/lookup/LookupConfirm.vue'
import LookupPanel from '~/components/backoffice/lookup/LookupPanel.vue'
import LookupSummary from '~/components/backoffice/lookup/LookupSummary.vue'
import BackofficeTrialHistory from '~/components/backoffice/BackofficeTrialHistory.vue'

/**
 * The lookup tab is the only console tab a moderator can open, which makes it
 * the one place where a permissions mistake hands admin-only data to a lower
 * privileged role — and the one place where an action that is offered but
 * always rejected wastes a customer's time on the phone.
 */
function i18nStub() {
  return { locale: { __v_isRef: true, value: 'he' }, t: (key: string) => key }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

const stubs = {
  UIcon: { props: ['name'], template: '<i />' },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UButton: {
    props: ['loading', 'disabled', 'type'],
    template: '<button :disabled="disabled" :type="type || \'button\'" v-bind="$attrs"><slot /></button>',
  },
  USkeleton: { template: '<div class="skeleton" />' },
  UInput: {
    // `size`/`icon` are Nuxt UI props; swallow them so the stub does not try to
    // set them on a raw <input>.
    props: ['modelValue', 'size', 'icon', 'color', 'variant'],
    emits: ['update:modelValue'],
    template: '<input :value="modelValue" v-bind="$attrs" @input="$emit(\'update:modelValue\', $event.target.value)" >',
  },
  UTextarea: {
    props: ['modelValue', 'size', 'color', 'variant'],
    emits: ['update:modelValue'],
    template: '<textarea :value="modelValue" v-bind="$attrs" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UModal: {
    name: 'UModal',
    props: ['open'],
    emits: ['update:open'],
    template: '<div v-if="open" class="modal"><slot name="body" /></div>',
  },
}

const candidates = [
  { id: 4, name: 'דנה בן-דוד', email: 'dana@example.test', is_admin: false, is_blocked: false, is_verified: true, workspaces_count: 1, created_at: '2026-01-02T00:00:00+00:00' },
  { id: 5, name: 'Dana Cohen', email: 'dana.cohen@example.test', is_admin: false, is_blocked: true, is_verified: false, workspaces_count: 0, created_at: '2026-01-03T00:00:00+00:00' },
  { id: 1, name: 'E2E Admin', email: 'e2e@example.test', is_admin: true, is_blocked: false, is_verified: true, workspaces_count: 2, created_at: '2026-01-01T00:00:00+00:00' },
]

describe('backoffice capabilities', () => {
  it('gives an admin everything', () => {
    expect(backofficeCapabilities({ admin: true })).toEqual({
      isAdmin: true,
      isModerator: true,
      canViewBackoffice: true,
      canLookupUsers: true,
      canRunSupportActions: true,
      canFollowAdminLinks: true,
    })
  })

  it('gives a moderator the support desk but not the console', () => {
    const capabilities = backofficeCapabilities({ admin: false, moderator: true })
    expect(capabilities.isAdmin).toBe(false)
    expect(capabilities.canLookupUsers).toBe(true)
    expect(capabilities.canRunSupportActions).toBe(true)
    // Deep links into an admin-only tab would 403 on arrival.
    expect(capabilities.canViewBackoffice).toBe(false)
    expect(capabilities.canFollowAdminLinks).toBe(false)
  })

  it('treats an admin as a moderator even when the flag is not serialized', () => {
    // `User::getModeratorAttribute()` returns true for admins server-side, but
    // the serialized user does not always carry the flag.
    expect(backofficeCapabilities({ admin: true }).isModerator).toBe(true)
  })

  it('grants nothing to an ordinary user, or while the auth query is in flight', () => {
    for (const user of [{ admin: false, moderator: false }, null, undefined]) {
      const capabilities = backofficeCapabilities(user)
      expect(capabilities.canLookupUsers).toBe(false)
      expect(capabilities.canRunSupportActions).toBe(false)
      expect(capabilities.canViewBackoffice).toBe(false)
    }
  })
})

describe('lookup search chooser', () => {
  function mountSearch(props = {}) {
    return mount(LookupSearch, {
      props: { modelValue: 'dana', query: 'dana', results: candidates, total: 3, searched: true, ...props },
      global: { stubs },
    })
  }

  it('presents every candidate instead of silently picking the first', async () => {
    const wrapper = mountSearch()
    await nextTick()
    expect(wrapper.findAll('[data-testid="lookup-result"]')).toHaveLength(3)
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('emits the chosen candidate, not the first one', async () => {
    const wrapper = mountSearch()
    await wrapper.findAll('[data-testid="lookup-result"]')[1].trigger('click')
    expect(wrapper.emitted('select')?.[0]?.[0]).toMatchObject({ id: 5 })
  })

  it('disables an admin row and says why, because fetch-user refuses it', async () => {
    const wrapper = mountSearch()
    const adminRow = wrapper.findAll('[data-testid="lookup-result"]')[2]
    expect(adminRow.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('admin_not_openable')

    await adminRow.trigger('click')
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('announces the result count to assistive technology', async () => {
    const wrapper = mountSearch()
    const status = wrapper.find('[data-testid="lookup-search-status"]')
    expect(status.attributes('role')).toBe('status')
    expect(status.attributes('aria-live')).toBe('polite')
    expect(status.text()).toContain('status_results')
  })

  it('renders a calm empty state rather than an error when nothing matched', async () => {
    const wrapper = mountSearch({ results: [], total: 0 })
    expect(wrapper.find('[data-testid="lookup-search-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="lookup-search-error"]').exists()).toBe(false)
  })

  it('keeps emails and ids left-to-right inside the RTL layout', async () => {
    const wrapper = mountSearch()
    const ltr = wrapper.findAll('[dir="ltr"]').map((node) => node.text())
    expect(ltr.some((text) => text.includes('dana@example.test'))).toBe(true)
    expect(ltr.some((text) => text.includes('#4'))).toBe(true)
  })
})

describe('lookup confirmation dialog', () => {
  function mountConfirm(props = {}) {
    return mount(LookupConfirm, {
      props: {
        open: true,
        title: 'block',
        subject: 'Dana (dana@example.test)',
        consequence: 'they lose access',
        confirmLabel: 'block',
        ...props,
      },
      global: { stubs },
    })
  }

  it('names the account and the consequence', () => {
    const wrapper = mountConfirm()
    expect(wrapper.text()).toContain('Dana (dana@example.test)')
    expect(wrapper.text()).toContain('they lose access')
  })

  it('refuses to submit without a reason when one is required', async () => {
    const wrapper = mountConfirm({ requireReason: true, reasonLabel: 'reason' })
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(wrapper.text()).toContain('confirm_reason_required')

    await wrapper.find('[data-testid="lookup-confirm-reason"]').setValue('fraud report')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('confirm')?.[0]?.[0]).toBe('fraud report')
  })

  it('cannot be submitted twice while the request is in flight', async () => {
    const wrapper = mountConfirm({ busy: true })
    await wrapper.find('form').trigger('submit')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(wrapper.find('[data-testid="lookup-confirm-submit"]').attributes('disabled')).toBeDefined()
  })

  it('stays open and shows the server message when the action failed', async () => {
    const wrapper = mountConfirm({ error: 'Subscription not found' })
    expect(wrapper.find('[data-testid="lookup-confirm-error"]').text()).toBe('Subscription not found')
    expect(wrapper.find('[data-testid="lookup-confirm-error"]').attributes('role')).toBe('alert')
  })

  it('will not close itself while a request is running', async () => {
    const wrapper = mountConfirm({ busy: true })
    // Escape and the backdrop both arrive as `update:open=false`.
    await wrapper.findComponent({ name: 'UModal' }).vm.$emit('update:open', false)
    await flushPromises()
    expect(wrapper.emitted('update:open')).toBeUndefined()
  })

  it('closes on request when nothing is running', async () => {
    const wrapper = mountConfirm()
    await wrapper.findComponent({ name: 'UModal' }).vm.$emit('update:open', false)
    expect(wrapper.emitted('update:open')?.[0]?.[0]).toBe(false)
  })

  it('clears the previous reason when reopened for a different action', async () => {
    const open = ref(true)
    const wrapper = mount(LookupConfirm, {
      props: { open: open.value, requireReason: true, subject: 'Dana' },
      global: { stubs },
    })
    await wrapper.find('[data-testid="lookup-confirm-reason"]').setValue('first reason')
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect((wrapper.find('[data-testid="lookup-confirm-reason"]').element as HTMLTextAreaElement).value).toBe('')
  })
})

describe('lookup panel states', () => {
  function mountPanel(props = {}) {
    return mount(LookupPanel, {
      props: { title: 'billing', icon: 'i-heroicons-credit-card', reloadable: true, ...props },
      global: { stubs },
      slots: { default: '<p class="body">content</p>' },
    })
  }

  it('keeps a failure inside its own panel so the rest of the profile survives', () => {
    const wrapper = mountPanel({ error: 'Billing provider timeout' })
    expect(wrapper.find('[data-testid="lookup-panel-error"]').text()).toContain('Billing provider timeout')
    expect(wrapper.find('.body').exists()).toBe(false)
    // A transport failure is worth retrying.
    expect(wrapper.findAll('button').length).toBeGreaterThan(0)
  })

  it('offers no retry at all when the operator simply lacks the permission', () => {
    const wrapper = mountPanel({ error: 'This action is unauthorized.', permissionDenied: true })
    // A 403 will answer 403 again; a retry button is a false promise.
    expect(wrapper.findAll('button')).toHaveLength(0)
    expect(wrapper.find('[data-testid="lookup-panel-error"]').exists()).toBe(true)
  })

  it('separates "nothing here" from "something broke"', () => {
    const empty = mountPanel({ isEmpty: true, emptyLabel: 'no subscriptions' })
    expect(empty.find('[data-testid="lookup-panel-empty"]').text()).toBe('no subscriptions')
    expect(empty.find('[data-testid="lookup-panel-error"]').exists()).toBe(false)
  })

  it('marks itself busy while loading so assistive tech does not read stale numbers', () => {
    const wrapper = mountPanel({ isLoading: true })
    expect(wrapper.find('[data-testid="lookup-panel"]').attributes('aria-busy')).toBe('true')
    expect(wrapper.find('[data-testid="lookup-panel-loading"]').exists()).toBe(true)
  })
})

describe('lookup trial context', () => {
  const trial = {
    kind: 'app_trial',
    tier: 'basic',
    started_at: '2026-09-01T10:00:00+03:00',
    ends_at: '2026-09-15T10:00:00+03:00',
    days_left: 5,
    reminder_sent_at: null,
    ended_email_sent_at: null,
    outcome: 'active',
    converted_at: null,
    form: { id: 77, slug: 'consent-form', title: 'Consent', deleted: false },
  }
  const linkStub = { NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } }

  it('marks a trial beside the plan so a Basic trial does not read as a Basic customer', () => {
    const wrapper = mount(LookupSummary, {
      props: {
        user: { id: 4, name: 'Dana', email: 'dana@example.test', email_verified_at: '2026-01-01T00:00:00Z' },
        context: { plan_tier: 'basic', billing_source: 'app_trial', trial },
      },
      global: { stubs },
    })

    // The stub `t` resolves nothing, so the label falls back to the humanised source.
    expect(wrapper.find('[data-testid="lookup-badge-billing-source"]').text()).toContain('App trial')
  })

  it('shows no source badge for a paying customer', () => {
    const wrapper = mount(LookupSummary, {
      props: {
        user: { id: 4, name: 'Dana', email: 'dana@example.test', email_verified_at: '2026-01-01T00:00:00Z' },
        context: { plan_tier: 'pro', billing_source: 'paid', trial: { ...trial, outcome: 'converted', days_left: null } },
      },
      global: { stubs },
    })

    expect(wrapper.find('[data-testid="lookup-badge-billing-source"]').exists()).toBe(false)
  })

  it('names the form that started the trial, and links it only for roles that can open it', () => {
    const linked = mount(BackofficeTrialHistory, {
      props: { trial, canOpenForm: true },
      global: { stubs: { ...stubs, ...linkStub } },
    })
    expect(linked.get('[data-testid="user-detail-trial-form-link"]').attributes('href')).toBe('/admin/forms/consent-form')

    const plain = mount(BackofficeTrialHistory, {
      props: { trial, canOpenForm: false },
      global: { stubs: { ...stubs, ...linkStub } },
    })
    expect(plain.find('[data-testid="user-detail-trial-form-link"]').exists()).toBe(false)
    expect(plain.get('[data-testid="user-detail-trial-form"]').text()).toContain('Consent')
  })

  it('leaves our email rows off a Paddle trial, which Paddle emails itself', () => {
    const wrapper = mount(BackofficeTrialHistory, {
      props: { trial: { ...trial, kind: 'paddle_trial', form: null } },
      global: { stubs: { ...stubs, ...linkStub } },
    })

    expect(wrapper.find('[data-testid="user-detail-trial-reminder"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="user-detail-trial-form"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('admin.backoffice.billing.trial_paddle_emails')
  })
})
