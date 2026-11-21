// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { mount, type VueWrapper } from '@vue/test-utils'
import SigningTimeline from '../../components/signing/SigningTimeline.vue'
import hebrew from '../../i18n/lang/he.json'

/**
 * What the owner sees of a round where some people shared a mailbox and some
 * optional slots were left empty.
 */
vi.mock('~/api/signing', () => ({ signingApi: { flow: {} } }))
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))

const translate = (key: string, params: Record<string, unknown> = {}) => {
  const value = key.split('.').reduce<unknown>((node, part) =>
    node && typeof node === 'object' ? Reflect.get(node, part) : undefined, hebrew)
  if (typeof value !== 'string') return key
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { value: 'he' } }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { value: 'he' } }))

const wrappers: VueWrapper[] = []

const reviewed = { formId: 42, formRevision: 3, submissionId: 7, revision: 5, etag: '"submission-42-7-v5"' }

function render(signing: Record<string, unknown>, submissionVersion: typeof reviewed | null = null) {
  const wrapper = mount(SigningTimeline, {
    props: { formId: 42, submissionId: 7, submissionVersion, canManage: true, signing },
    global: {
      mocks: { $t: translate },
      stubs: {
        UButton: { template: '<button><slot /></button>' },
        UAlert: true,
        UInput: true,
        UModal: true,
        UIcon: true,
        UFormField: { template: '<div><slot /></div>' },
        SigningStatusBadge: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

const rows = (wrapper: VueWrapper) => wrapper.findAll('li').map(row => row.text())

afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

describe('skipped optional steps on the timeline', () => {
  const signing = {
    status: 'in_progress',
    participants: [
      { id: 1, label: 'בעלים 1', email: 'one@example.test', status: 'completed', action: 'sign', routing_order: 1, decision: 'approved' },
      { id: 3, label: 'מנהל', email: 'manager@example.test', status: 'pending', action: 'approve', routing_order: 3 },
    ],
    skipped_steps: [
      { step_id: 12, label: 'בעלים 2', routing_order: 2, action: 'sign', reason: 'optional_field_empty' },
    ],
  }

  it('shows each skipped slot in its place in the order, saying why', () => {
    const wrapper = render(signing)
    const text = rows(wrapper)
    const skippedAt = text.findIndex(row => row.includes('בעלים 2'))
    expect(skippedAt).toBeGreaterThan(text.findIndex(row => row.includes('בעלים 1')))
    expect(skippedAt).toBeLessThan(text.findIndex(row => row.includes('מנהל')))
    expect(text[skippedAt]).toContain('דולג — לא הוזנה כתובת לחותם')
  })

  it('offers nothing to do on a skipped slot, since nobody was sent a link', () => {
    const wrapper = render(signing, reviewed)
    const manager = wrapper.findAll('li').find(row => row.text().includes('מנהל'))!
    expect(manager.findAll('button').length).toBeGreaterThan(0)
    const skipped = wrapper.findAll('li').find(row => row.text().includes('בעלים 2'))!
    expect(skipped.findAll('button')).toHaveLength(0)
    expect(skipped.text()).not.toContain('@')
  })

  it('keeps a round with no skipped steps exactly as it was', () => {
    const wrapper = render({ ...signing, skipped_steps: undefined })
    expect(wrapper.text()).not.toContain('דולג')
    expect(rows(wrapper).filter(row => row.includes('בעלים'))).toHaveLength(1)
  })
})

describe('signers who share a mailbox on the timeline', () => {
  const signing = {
    status: 'in_progress',
    participants: [
      {
        id: 1, label: 'בעלים 1', email: 'family@example.test', status: 'completed', action: 'sign', routing_order: 1,
        decision: 'approved', shared_email: true,
        identity_statement: { typed_name: 'דנה כהן', expected_name: 'דנה כהן', matches_expected: true },
      },
      {
        id: 2, label: 'בעלים 2', email: 'family@example.test', status: 'completed', action: 'sign', routing_order: 2,
        decision: 'approved', shared_email: true,
        identity_statement: { typed_name: 'יוסי לוי', expected_name: 'יוסף כהן', matches_expected: false },
      },
      { id: 3, label: 'מנהל', email: 'manager@example.test', status: 'pending', action: 'approve', routing_order: 3 },
    ],
  }

  it('marks the people on a shared mailbox in words, not only a colour', () => {
    const wrapper = render(signing)
    const badges = wrapper.findAll('[data-testid="signing-timeline-shared-email"]')
    expect(badges).toHaveLength(2)
    badges.forEach(badge => expect(badge.text()).toBe('מייל משותף'))
    const manager = wrapper.findAll('li').find(row => row.text().includes('מנהל'))!
    expect(manager.find('[data-testid="signing-timeline-shared-email"]').exists()).toBe(false)
  })

  it('shows the name each of them typed, and flags one that differs from the step', () => {
    const wrapper = render(signing)
    const statements = wrapper.findAll('[data-testid="signing-timeline-identity-statement"]')
    expect(statements).toHaveLength(2)

    expect(statements[0].text()).toContain('השם שהחותם הקליד בהצהרה:')
    expect(statements[0].get('bdi').text()).toBe('דנה כהן')
    expect(statements[0].text()).not.toContain('שונה מהשם שהוגדר לשלב')

    expect(statements[1].get('bdi').text()).toBe('יוסי לוי')
    expect(statements[1].text()).toContain('שונה מהשם שהוגדר לשלב')
  })
})
