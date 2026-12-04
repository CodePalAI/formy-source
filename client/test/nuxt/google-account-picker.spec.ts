import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import GoogleAccountPicker from '../../components/open/integrations/components/GoogleAccountPicker.vue'

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 1, plan_tier: 'free' }) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled',
}))
beforeEach(() => vi.stubGlobal('useI18n', () => ({ t: (key: string) => key })))
afterEach(() => vi.unstubAllGlobals())

const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file'

const SIGN_IN_ONLY = {
  id: 7,
  provider: 'google',
  email: 'gv811810@gmail.com',
  scopes: ['openid', 'profile', 'email'],
}

const FULLY_CONNECTED = {
  id: 9,
  provider: 'google',
  email: 'billing@example.com',
  scopes: ['openid', 'profile', 'email', DRIVE_FILE],
}

// `mockNuxtImport` hoists, so the factory can only close over hoisted values.
// It reads `holder.list` when the component calls `providers()`, by which time
// the real ref below has been attached.
const { connect, refetch, holder } = vi.hoisted(() => ({
  connect: vi.fn(() => Promise.resolve()),
  refetch: vi.fn(),
  holder: {} as { list?: { value: any[] }, errored?: { value: boolean } },
}))

mockNuxtImport('useOAuth', () => () => ({
  providers: () => ({
    data: holder.list,
    isLoading: ref(false),
    isError: holder.errored,
    isFetching: ref(false),
    refetch,
  }),
  googleDrivePermissionFileScope: DRIVE_FILE,
  canUseGoogleFiles: (provider: any) =>
    Boolean(provider) && (provider.scopes || []).includes(DRIVE_FILE),
  connect,
}))

const providerList = ref<any[]>([])
const providersErrored = ref(false)
holder.list = providerList
holder.errored = providersErrored

function stubOAuth(providers: any[]) {
  providerList.value = providers
  providersErrored.value = false

  return providerList
}

const flatSelectStub = defineComponent({
  name: 'FlatSelectInput',
  props: { options: { type: Array, default: () => [] }, label: { type: String, default: '' } },
  template: '<div data-test="picker"><span v-for="o in options" :key="o.id" data-test="option">{{ o.email }}</span><slot name="help" /></div>',
})

function mountPicker(integrationData: Record<string, any>) {
  return mount(GoogleAccountPicker, {
    props: { integrationData, label: 'Account' },
    global: {
      stubs: {
        Icon: true,
        FlatSelectInput: flatSelectStub,
        InputHelp: { template: '<div><slot /></div>' },
        UAlert: {
          props: ['title', 'description'],
          template: '<div data-test="alert"><p>{{ title }}</p><p>{{ description }}</p><slot name="actions" /></div>',
        },
        UButton: {
          props: ['label'],
          template: '<button data-test="button" @click="$emit(\'click\', $event)">{{ label }}</button>',
        },
        USkeleton: { template: '<div data-test="skeleton" />' },
      },
      mocks: { $t: (key: string, params: any) => (params ? `${key}:${JSON.stringify(params)}` : key) },
    },
  })
}

describe('GoogleAccountPicker', () => {
  it('selects the only usable account as soon as an initially pending list arrives', async () => {
    providerList.value = undefined as any
    const data = { oauth_id: null }
    const wrapper = mountPicker(data)
    expect(data.oauth_id).toBeNull()
    providerList.value = [FULLY_CONNECTED]
    await nextTick()
    expect(data.oauth_id).toBe(9)
    expect(wrapper.text()).toContain('auto_selected')
    wrapper.unmount()
  })

  it('does not guess between multiple usable accounts', () => {
    stubOAuth([FULLY_CONNECTED, { ...FULLY_CONNECTED, id: 10, email: 'second@example.test' }])
    const data = { oauth_id: null }
    const wrapper = mountPicker(data)
    expect(data.oauth_id).toBeNull()
    expect(wrapper.findAll('[data-test="option"]')).toHaveLength(2)
    wrapper.unmount()
  })

  it('does not auto-select stale cached accounts after a failed refresh', () => {
    stubOAuth([FULLY_CONNECTED])
    providersErrored.value = true
    const data = { oauth_id: null }
    const wrapper = mountPicker(data)
    expect(data.oauth_id).toBeNull()
    wrapper.unmount()
  })

  it('explains, in visible text, why a sign-in-only account cannot be used', () => {
    stubOAuth([SIGN_IN_ONLY])

    const wrapper = mountPicker({ oauth_id: null })
    const alert = wrapper.find('[data-test="alert"]')

    expect(alert.exists()).toBe(true)
    // The account that cannot be used is named, so the notice is not a riddle.
    expect(alert.text()).toContain('gv811810@gmail.com')
  })

  it('never offers an account that cannot write files', () => {
    stubOAuth([SIGN_IN_ONLY, FULLY_CONNECTED])

    const data = { oauth_id: null }
    const wrapper = mountPicker(data)
    expect(data.oauth_id).toBe(FULLY_CONNECTED.id)
    expect(wrapper.find('[data-test="picker"]').exists()).toBe(false)
    expect(wrapper.text()).toContain(FULLY_CONNECTED.email)
  })

  it('offers reconnection rather than a dead disabled row', async () => {
    stubOAuth([SIGN_IN_ONLY])
    connect.mockClear()

    await mountPicker({ oauth_id: null }).find('[data-test="alert"] button').trigger('click')

    // Ask for drive.file in an auto-closing popup, preserving the setup draft.
    expect(connect).toHaveBeenCalledWith('google', true, true, true)
  })

  it('clears a selection that has lost its permission, so the field cannot look answered', async () => {
    const data = stubOAuth([FULLY_CONNECTED])
    const integrationData: Record<string, any> = { oauth_id: 9 }

    mountPicker(integrationData)
    expect(integrationData.oauth_id).toBe(9)

    data.value = [{ ...FULLY_CONNECTED, scopes: ['openid', 'profile', 'email'] }]
    await nextTick()

    expect(integrationData.oauth_id).toBe(null)
  })

  it('does not interrupt with a warning when a working account is already available', () => {
    stubOAuth([SIGN_IN_ONLY, FULLY_CONNECTED])

    const wrapper = mountPicker({ oauth_id: null })

    // Not stuck: the unusable account is explained under the field, not above it.
    expect(wrapper.find('[data-test="alert"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('reconnect_inline')
  })

  it('does not wipe a saved account while the provider list is still loading', async () => {
    // The regression this guards: an existing integration opens, the query has
    // not answered yet, and "no usable accounts" gets read as "the saved one is
    // gone" — silently clearing what the author already chose.
    providerList.value = undefined as any
    const integrationData: Record<string, any> = { oauth_id: 9 }

    mountPicker(integrationData)
    expect(integrationData.oauth_id).toBe(9)

    providerList.value = [FULLY_CONNECTED]
    await nextTick()

    expect(integrationData.oauth_id).toBe(9)
  })

  it('shows nothing conclusive until the account list has actually arrived', () => {
    providerList.value = undefined as any

    const wrapper = mountPicker({ oauth_id: null })

    // Saying "connect an account" to somebody who has one is a lie we would be
    // telling on every page load.
    expect(wrapper.find('[data-test="skeleton"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="button"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="alert"]').exists()).toBe(false)
  })

  it('keeps a saved account whose id arrived as a string', async () => {
    // `form_integrations.oauth_id` is a string column, so the API returns "9"
    // while provider ids are numbers. A strict comparison reads every saved
    // integration as pointing at an account that no longer exists.
    stubOAuth([FULLY_CONNECTED])
    const integrationData: Record<string, any> = { oauth_id: '9' }

    mountPicker(integrationData)
    await nextTick()

    expect(integrationData.oauth_id).toBe('9')
  })

  it('still clears a revoked account when its id arrived as a string', async () => {
    // The coercion has to work in both directions: without it the lookup misses
    // and a revoked account stays selected, so the field looks answered and the
    // save fails against an account that can no longer do the work.
    stubOAuth([{ ...FULLY_CONNECTED, scopes: ['openid', 'profile', 'email'] }])
    const integrationData: Record<string, any> = { oauth_id: '9' }

    mountPicker(integrationData)
    await nextTick()

    expect(integrationData.oauth_id).toBe(null)
  })

  it('leaves alone an account it cannot see, because it belongs to a colleague', async () => {
    // `/oauth/providers` lists only the current user's accounts, while the API
    // accepts any account in the workspace. Absence here is not revocation.
    stubOAuth([FULLY_CONNECTED])
    const integrationData: Record<string, any> = { oauth_id: 4242 }

    mountPicker(integrationData)
    await nextTick()

    expect(integrationData.oauth_id).toBe(4242)
  })

  it('offers a way forward when the account list fails to load', async () => {
    providerList.value = undefined as any
    providersErrored.value = true

    const wrapper = mountPicker({ oauth_id: null })
    await nextTick()

    // A failed query settles with no data; waiting on it strands the panel.
    expect(wrapper.find('[data-test="skeleton"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="button"]').exists()).toBe(true)
  })

  it('offers a retry rather than a connect button when the list fails to load', async () => {
    // Falling through to "connect an account" would tell an author with three
    // of them that they have none, and offer a popup that cannot fix a failed
    // GET. This branch had no coverage at all.
    providerList.value = undefined as any
    providersErrored.value = true
    refetch.mockClear()

    const wrapper = mountPicker({ oauth_id: null })
    await nextTick()

    const alert = wrapper.find('[data-test="alert"]')
    expect(alert.exists()).toBe(true)
    expect(wrapper.find('[data-test="skeleton"]').exists()).toBe(false)

    await alert.find('button').trigger('click')
    expect(refetch).toHaveBeenCalled()
  })

  it('asks for a first connection when no Google account exists at all', () => {
    stubOAuth([])

    const wrapper = mountPicker({ oauth_id: null })

    expect(wrapper.find('[data-test="alert"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="picker"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="button"]').text()).toContain('connect')
  })
})
