// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import he from '../../i18n/lang/he.json'

/**
 * The editor's publish button, for an author whose address is not verified.
 * A quarter of the accounts that built a form and never published one had
 * never verified; until this dialog, pressing "publish" told them so in a
 * toast and turned the save state red.
 */

const mocks = vi.hoisted(() => ({
  requestCode: vi.fn(),
  confirmCode: vi.fn(),
  invalidateUser: vi.fn(),
  openUserSettings: vi.fn(),
}))

vi.mock('~/api/auth', () => ({
  authApi: {
    emailVerification: {
      requestCode: mocks.requestCode,
      confirmCode: mocks.confirmCode,
    },
  },
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ invalidateUser: mocks.invalidateUser }),
}))

vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings: mocks.openUserSettings }),
}))

const translate = (key: string, named: Record<string, unknown> = {}) => {
  const value = key.split('.').reduce<unknown>((current, part) => (
    current && typeof current === 'object' ? (current as Record<string, unknown>)[part] : undefined
  ), he)
  if (typeof value !== 'string') throw new Error(`Missing translation: ${key}`)
  return value.replace(/\{(\w+)\}/g, (_, name) => String(named[name] ?? `{${name}}`))
}

vi.stubGlobal('useI18n', () => ({ t: translate }))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import PublishVerificationDialog from '../../components/open/forms/components/PublishVerificationDialog.vue'

const stubs = {
  UModal: {
    props: ['open', 'title', 'description', 'dismissible'],
    emits: ['update:open'],
    template: `
      <section v-if="open" role="dialog">
        <h2>{{ title }}</h2>
        <p class="description">{{ description }}</p>
        <slot name="body" />
        <slot name="footer" />
      </section>
    `,
  },
  UAlert: {
    props: ['title', 'description', 'color', 'icon', 'variant'],
    template: '<div class="alert" :data-color="color"><strong>{{ title }}</strong><span>{{ description }}</span></div>',
  },
  UButton: {
    props: ['label', 'loading', 'disabled', 'type'],
    emits: ['click'],
    template: '<button :type="type || \'button\'" :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
  },
  UFormField: {
    props: ['label', 'error'],
    template: '<div><label>{{ label }}</label><slot /><span class="field-error">{{ error }}</span></div>',
  },
  UInput: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: '<input :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
  UIcon: { template: '<i />' },
}

const mounted: ReturnType<typeof mount>[] = []

function mountDialog(props: Record<string, unknown> = {}) {
  const wrapper = mount(PublishVerificationDialog, {
    props: {
      open: true,
      email: 'owner@example.test',
      verified: false,
      'onUpdate:open': (open: boolean) => wrapper.setProps({ open }),
      ...props,
    },
    global: { stubs },
  })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requestCode.mockResolvedValue({ expires_in: 900 })
  mocks.confirmCode.mockResolvedValue({})
  mocks.invalidateUser.mockResolvedValue(undefined)
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('verifying the address from the editor publish button', () => {
  it('says the draft is saved, where the code went, and sends it as it opens', async () => {
    const wrapper = mountDialog()
    await flushPromises()

    expect(wrapper.get('h2').text()).toBe('נשאר רק לאמת את המייל')
    // The address is isolated LTR, so the RTL sentence cannot split it.
    expect(wrapper.get('.description').text()).toBe('הטיוטה שמורה. שלחנו קוד בן 6 ספרות אל \u2066owner@example.test\u2069. הזינו אותו כאן והטופס יתפרסם מיד.')
    expect(mocks.requestCode).toHaveBeenCalledTimes(1)
  })

  it('shows the way to the link as three steps, with this one current', () => {
    const steps = mountDialog().findAll('[data-testid="publish-verification-steps"] li')

    expect(steps.map(step => step.attributes('data-state'))).toEqual(['done', 'current', 'next'])
    expect(steps.map(step => step.text())).toEqual([
      'הטיוטה נשמרה (הושלם)',
      'אימות המייל (השלב הנוכחי)',
      'קישור לשליחה (השלב הבא)',
    ])
    expect(steps[1].attributes('aria-current')).toBe('step')
    expect(steps[0].attributes('aria-current')).toBeUndefined()
  })

  it('hands over to the publish once the code is accepted', async () => {
    const wrapper = mountDialog()
    await wrapper.get('[data-testid="publish-verification-code"]').setValue(' 123456 ')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.confirmCode).toHaveBeenCalledWith('123456')
    expect(mocks.invalidateUser).toHaveBeenCalled()
    expect(wrapper.emitted('verified')).toHaveLength(1)
  })

  it('keeps the author on the step with the server\'s reason when the code is wrong', async () => {
    mocks.confirmCode.mockRejectedValue({ data: { message: 'הקוד שגוי. נשארו 4 ניסיונות.' } })
    const wrapper = mountDialog()
    await wrapper.get('[data-testid="publish-verification-code"]').setValue('000000')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('.field-error').text()).toBe('הקוד שגוי. נשארו 4 ניסיונות.')
    expect(wrapper.emitted('verified')).toBeUndefined()
  })

  it('does not send an empty code', async () => {
    const wrapper = mountDialog()
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.confirmCode).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="publish-verification-submit"]').attributes('disabled')).toBeDefined()
  })

  it('sends a new code on request and says to look in spam', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    await wrapper.get('[data-testid="publish-verification-resend"]').trigger('click')
    await flushPromises()

    expect(mocks.requestCode).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="publish-verification-notice"]').text()).toContain('קוד חדש נשלח')
  })

  it('tells an author who has not verified yet, instead of publishing', async () => {
    const wrapper = mountDialog()
    await wrapper.get('[data-testid="publish-verification-retry"]').trigger('click')
    await flushPromises()

    expect(mocks.invalidateUser).toHaveBeenCalled()
    expect(wrapper.emitted('verified')).toBeUndefined()
    expect(wrapper.get('[data-testid="publish-verification-notice"]').text()).toContain('המייל עדיין לא אומת')
  })

  it('publishes once when the link was opened in another tab', async () => {
    const wrapper = mountDialog()
    await wrapper.setProps({ verified: true })
    await wrapper.get('[data-testid="publish-verification-retry"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('verified')).toHaveLength(1)
  })

  it('takes a mistyped address to account settings', async () => {
    const wrapper = mountDialog()
    await wrapper.get('[data-testid="publish-verification-change-address"]').trigger('click')

    expect(mocks.openUserSettings).toHaveBeenCalledWith('account')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })
})
