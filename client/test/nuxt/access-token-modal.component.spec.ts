// @vitest-environment nuxt
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import AccessTokenModal from '~/components/users/settings/AccessTokenModal.vue'

/**
 * The token-creation modal, mounted for real.
 *
 * It had no test at all, and it is where an owner decides what an integration
 * may do. Two of the abilities it offered granted nothing; the rest were bare
 * Hebrew labels with no explanation of what ticking them meant, and nothing
 * said that some operations are unreachable by any token no matter what is
 * ticked — which is the difference between a working integration and a
 * fortnight spent re-checking a URL that was correct all along.
 */
const { queried } = vi.hoisted(() => ({ queried: { data: null as unknown } }))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueryData: vi.fn() }),
  useQuery: () => ({ data: ref(null), isPending: ref(false), isFetching: ref(false) }),
  useMutation: (options: Record<string, unknown>) => ({ ...options, mutate: vi.fn(), mutateAsync: vi.fn() }),
}))

vi.mock('~/api/tokens', () => ({
  tokensApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), delete: vi.fn() },
}))

mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useCrisp', () => () => ({ isEnabled: false, openHelpdesk: vi.fn() }))
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(queried.data) }) }))

const mountModal = () =>
  mount(AccessTokenModal, {
    props: { modelValue: true },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        // UModal teleports its body, which puts the content out of the
        // wrapper's reach. Rendering the slots inline keeps the assertions
        // about the real form rather than about a teleport target.
        UModal: {
          template: '<div><slot name="header" /><slot name="body" /><slot name="footer" /></div>',
        },
      },
    },
  })

describe('access token modal', () => {
  it('asks for the current password, since a token outlives a password reset', () => {
    queried.data = { can_change_email: true }
    const wrapper = mountModal()
    queried.data = null

    expect(wrapper.text()).toContain('הסיסמה הנוכחית')
    expect((wrapper.vm as unknown as { tokenForm: Record<string, unknown> }).tokenForm).toHaveProperty('current_password', '')
  })

  it('does not ask an account created through Google, which has no password', () => {
    queried.data = { can_change_email: false }
    const wrapper = mountModal()
    queried.data = null

    expect(wrapper.text()).not.toContain('הסיסמה הנוכחית')
  })

  it('renders every ability with an explanation of what it does', () => {
    const text = mountModal().text()

    expect(text).toContain('ניהול אינטגרציות')
    expect(text).toContain('חיבור טפסים לשירותים חיצוניים')

    expect(text).toContain('טפסים - קריאה')
    expect(text).toContain('אינה כוללת קריאת ההגשות עצמן')
  })

  it('does not offer the abilities that grant nothing', () => {
    const text = mountModal().text()

    expect(text).not.toContain('משתמשי סביבת עבודה')
  })

  it('warns that some operations no token can reach', () => {
    // The 404-not-403 trap. Said here because there is nowhere else to say
    // it: docs.formy.co.il does not resolve, so a link would be a dead end.
    const text = mountModal().text()

    expect(text).toContain('זמינות רק מתוך הממשק')
    expect(text).toContain('״לא נמצא״')
  })

  it('starts with every offered ability selected', () => {
    // The default has to stay in step with what is offered: seeding it from
    // the full list would put a withheld ability on every new token.
    const vm = mountModal().vm as unknown as { tokenForm: { abilities: string[] } }

    expect(vm.tokenForm.abilities).toEqual([
      'manage-integrations',
      'forms-read',
      'forms-write',
      'workspaces-read',
      'workspaces-write',
    ])
  })
})
