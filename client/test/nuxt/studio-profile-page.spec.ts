// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { computed, ref } from 'vue'
import he from '../../i18n/lang/he.json'

enableAutoUnmount(afterEach)

/**
 * The studio's organisation profile page: the admins of a workspace a
 * contract covers edit the three lists, one entry per line; everyone else
 * reads them. An empty list goes back to the default, and the emblem is
 * only named, since Formy's staff set it.
 */

const { getApi, updateApi, workspace, alertError, alertSuccess } = vi.hoisted(() => ({
  getApi: vi.fn(),
  updateApi: vi.fn(),
  workspace: { __v_isRef: true, value: null as Record<string, unknown> | null },
  alertError: vi.fn(),
  alertSuccess: vi.fn(),
}))

vi.mock('~/api/studio', () => ({
  studioApi: { profile: { get: getApi, update: updateApi } },
}))

vi.mock('~/composables/studio/useStudioGate', () => ({
  useStudioGate: () => ({
    workspace: computed(() => workspace.value),
    workspaceId: computed(() => (workspace.value?.id as number | undefined) ?? null),
  }),
}))

mockNuxtImport('useAlert', () => () => ({ success: alertSuccess, error: alertError, warning: vi.fn(), confirm: vi.fn() }))
mockNuxtImport('useChildBreadcrumbs', () => () => {})
mockNuxtImport('useOpnSeoMeta', () => () => {})

/** The real Hebrew locale file. */
function translate(key: string, params: Record<string, unknown> = {}) {
  const resolved = key.split('.').reduce<unknown>((node, segment) => (
    node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined
  ), he as unknown)
  if (typeof resolved !== 'string') return key
  return resolved.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name] ?? ''))
}

function i18nStub() {
  return { locale: ref('he'), t: translate, te: (key: string) => translate(key) !== key }
}

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import ProfilePage from '../../pages/studio/profile.vue'

const stubs = {
  UButton: {
    props: ['label', 'disabled', 'loading', 'type'],
    template: '<button :type="type ?? \'button\'" v-bind="$attrs" :disabled="disabled">{{ label }}</button>',
  },
  UTextarea: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<textarea v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UAlert: { props: ['title', 'description'], template: '<div role="note" v-bind="$attrs">{{ title }} {{ description }}</div>' },
  UBadge: { props: ['label'], template: '<span>{{ label }}</span>' },
  UIcon: true,
  USkeleton: true,
  DashboardErrorState: { props: ['title'], template: '<div data-testid="error-state">{{ title }}</div>' },
}

const DEFAULT_EXAMPLES = ['אילו טפסים עודכנו לאחרונה?', 'כמה טפסים יש בכל תיקייה?']

function profile(overrides: Record<string, unknown> = {}, canEdit = true) {
  return {
    profile: {
      examples: null,
      protected_phrases: ['חוק הביטוח הלאומי'],
      terms: ['הביטוח הלאומי', 'המוסד'],
      has_logo: true,
      logo_alt_he: 'סמל הביטוח הלאומי',
      ...overrides,
    },
    defaults: { examples: DEFAULT_EXAMPLES },
    limits: { examples: 4, protected_phrases: 30, terms: 20, length: 200 },
    can_edit: canEdit,
  }
}

let client: QueryClient

function mountPage() {
  return mount(ProfilePage as never, {
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]], stubs },
  })
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  workspace.value = { id: 7, is_admin: true, enterprise: { phase: 'active' } }
  for (const mock of [getApi, updateApi, alertError, alertSuccess]) mock.mockReset()
  getApi.mockResolvedValue(profile())
})

describe('studio profile page', () => {
  it('shows each list one entry per line, the defaults behind an empty one and the emblem by name', async () => {
    const wrapper = mountPage()
    await flushPromises()

    expect(getApi).toHaveBeenCalledWith(7, expect.objectContaining({ signal: expect.anything() }))
    expect((wrapper.get('[data-testid="studio-profile-terms-input"]').element as HTMLTextAreaElement).value)
      .toBe('הביטוח הלאומי\nהמוסד')
    expect(wrapper.get('[data-testid="studio-profile-terms-count"]').text()).toBe('2 מתוך 20')

    // No examples of its own: the request bar shows the general ones, and says so.
    const examples = wrapper.get('[data-testid="studio-profile-examples"]').text()
    expect(examples).toContain(he.studio.profile.lists.examples.empty)
    for (const example of DEFAULT_EXAMPLES) expect(examples).toContain(example)

    const emblem = wrapper.get('[data-testid="studio-profile-emblem"]').text()
    expect(emblem).toContain(he.studio.profile.emblem.set)
    expect(emblem).toContain('סמל הביטוח הלאומי')

    // Nothing changed yet: nothing to save.
    expect(wrapper.get('[data-testid="studio-profile-save"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="studio-profile-read-only"]').exists()).toBe(false)
  })

  it('saves only the lists that changed, trimmed and without blank lines, and refreshes the request bar', async () => {
    const examplesKey = ['studio', 7, 'examples']
    client.setQueryData(examplesKey, { examples: [], source: 'default' })
    updateApi.mockImplementation((_id, changes) => Promise.resolve(profile({ examples: changes.examples })))
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[data-testid="studio-profile-examples-input"]').setValue('  סכמו לי את טופס 8003  \n\nאילו טפסים מזכירים פקס?\n')
    expect(wrapper.find('[data-testid="studio-profile-dirty"]').exists()).toBe(true)
    await wrapper.get('[data-testid="studio-profile-form"]').trigger('submit')
    await flushPromises()

    expect(updateApi).toHaveBeenCalledWith(7, { examples: ['סכמו לי את טופס 8003', 'אילו טפסים מזכירים פקס?'] })
    expect(alertSuccess).toHaveBeenCalledWith(he.studio.profile.saved)
    expect(client.getQueryState(examplesKey)?.isInvalidated).toBe(true)
    expect(wrapper.find('[data-testid="studio-profile-dirty"]').exists()).toBe(false)
    expect((wrapper.get('[data-testid="studio-profile-examples-input"]').element as HTMLTextAreaElement).value)
      .toBe('סכמו לי את טופס 8003\nאילו טפסים מזכירים פקס?')
  })

  it('sends an emptied list as empty, which puts the default back', async () => {
    updateApi.mockResolvedValue(profile({ terms: [] }))
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[data-testid="studio-profile-terms-input"]').setValue('\n  \n')
    await wrapper.get('[data-testid="studio-profile-form"]').trigger('submit')
    await flushPromises()

    expect(updateApi).toHaveBeenCalledWith(7, { terms: [] })
    expect(wrapper.get('[data-testid="studio-profile-terms"]').text()).toContain(he.studio.profile.lists.terms.empty)
  })

  it('holds a list over its limits back, and says which line is too long', async () => {
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[data-testid="studio-profile-examples-input"]').setValue('א\nב\nג\nד\nה')
    expect(wrapper.get('[data-testid="studio-profile-examples-error"]').text()).toBe('ברשימה הזו יכולים להיות עד 4 פריטים.')
    expect(wrapper.get('[data-testid="studio-profile-save"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="studio-profile-examples-input"]').setValue(`א\n${'ב'.repeat(201)}`)
    expect(wrapper.get('[data-testid="studio-profile-examples-error"]').text()).toBe('שורה 2 ארוכה מדי: עד 200 תווים בשורה.')
    expect(wrapper.get('[data-testid="studio-profile-save"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="studio-profile-form"]').trigger('submit')
    expect(updateApi).not.toHaveBeenCalled()
  })

  it('puts the server\'s message on the list it is about', async () => {
    updateApi.mockRejectedValue(Object.assign(new Error('invalid'), {
      status: 422,
      data: { message: 'invalid', errors: { 'terms.0': ['כל פריט ברשימה "שמות שנספרים תמיד" יכול להכיל עד 200 תווים.'] } },
    }))
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[data-testid="studio-profile-terms-input"]').setValue('שם חדש')
    await wrapper.get('[data-testid="studio-profile-form"]').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="studio-profile-terms-error"]').text()).toContain('שמות שנספרים תמיד')
    expect(alertError).not.toHaveBeenCalled()

    // Typing again clears it.
    await wrapper.get('[data-testid="studio-profile-terms-input"]').setValue('שם אחר')
    expect(wrapper.find('[data-testid="studio-profile-terms-error"]').exists()).toBe(false)
  })

  it('says it could not save, in Hebrew, when the server answers in framework English', async () => {
    updateApi.mockRejectedValue(Object.assign(new Error('broken'), {
      status: 422,
      data: { message: 'The terms.0 field must be a string.', errors: { 'terms.0': ['The terms.0 field must be a string.'] } },
    }))
    const wrapper = mountPage()
    await flushPromises()

    await wrapper.get('[data-testid="studio-profile-terms-input"]').setValue('שם חדש')
    await wrapper.get('[data-testid="studio-profile-form"]').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-profile-terms-error"]').exists()).toBe(false)
    expect(alertError).toHaveBeenCalledWith(he.studio.profile.save_failed)
  })

  it('reads the lists without a way to change them where the profile is not editable', async () => {
    getApi.mockResolvedValue(profile({ has_logo: false, logo_alt_he: null }, false))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.get('[data-testid="studio-profile-read-only"]').text()).toContain(he.studio.profile.read_only.body)
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-profile-save"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="studio-profile-terms-list"]').text()).toContain('המוסד')
    expect(wrapper.get('[data-testid="studio-profile-emblem"]').text()).toContain(he.studio.profile.emblem.not_set)
  })

  it('says protection is off when the phrases are stored as an empty list', async () => {
    getApi.mockResolvedValue(profile({ protected_phrases: [] }))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.get('[data-testid="studio-profile-protected_phrases-empty"]').text()).toBe(he.studio.profile.lists.protected_phrases.off)
  })

  it('offers a retry when the profile cannot be read', async () => {
    // A refusal is not retried, so the page answers at once.
    getApi.mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.get('[data-testid="error-state"]').text()).toBe(he.studio.profile.load_error)
  })
})
