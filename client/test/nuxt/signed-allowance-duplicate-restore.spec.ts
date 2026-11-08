// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { nextTick, ref } from 'vue'
import { translateWith } from '../support/i18n'

/*
 * Duplicating a live signature form, or restoring one from the trash, puts it
 * live without anyone pressing publish. The server states the account's
 * signed-document balance on those responses; the pages that start them say
 * so afterwards, as a bulk publish does, instead of a plain "done".
 */

const effects = vi.hoisted(() => ({
  duplicate: vi.fn(),
  restore: vi.fn(),
  announce: vi.fn(),
  notePublished: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  push: vi.fn(),
  toast: vi.fn(),
}))

const workspace = ref({ id: 7, plan_tier: 'free', is_admin: true, is_quota_owner: true, signed_submissions_used: 1, signed_submissions_limit: 5 })

mockNuxtImport('useForms', () => () => ({
  remove: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  duplicate: () => ({ mutateAsync: effects.duplicate, mutate: (vars: unknown, options: { onSuccess: (data: unknown) => void }) => effects.duplicate(vars).then(options.onSuccess), isPending: ref(false), variables: ref(null) }),
  rename: () => ({ mutate: vi.fn(), isPending: ref(false), variables: ref(null) }),
  togglePublish: () => ({ mutate: vi.fn(), isPending: ref(false), variables: ref(null) }),
}))
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref({ id: 1 }) }) }))
mockNuxtImport('useCurrentWorkspace', () => () => ({ current: workspace, workspaces: ref([workspace.value]) }))
mockNuxtImport('useFeatureFlagRef', () => () => ref(true))
mockNuxtImport('useEditorEmbedBridge', () => () => ({ emitFormDeleted: vi.fn() }))
mockNuxtImport('useRouter', () => () => ({ push: effects.push }))
mockNuxtImport('useRestoreFormMutation', () => () => ({ mutateAsync: effects.restore, isPending: ref(false) }))
mockNuxtImport('useForceDeleteFormMutation', () => () => ({ mutateAsync: vi.fn(), isPending: ref(false) }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
// Nuxt UI is not loaded under Vitest; its toast composable is a global here.
vi.stubGlobal('useToast', () => ({ add: effects.toast }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: effects.success, error: effects.error, warning: effects.warning }),
}))
vi.mock('~/composables/useSignedAllowance', () => ({
  useSignedAllowanceToasts: () => ({ announce: effects.announce }),
  useSignedAllowanceConsequence: () => ({ notePublished: effects.notePublished }),
  useSignedPublishGuard: () => ({ confirmPublish: vi.fn(() => Promise.resolve('publish')) }),
}))
vi.mock('~/composables/query/forms/useDashboardForms', () => ({
  useDashboardForms: () => ({
    forms: ref([]), counts: ref({}), isLoading: ref(false), isFetchingNextPage: ref(false),
    hasNextPage: ref(false), fetchNextPage: vi.fn(),
  }),
}))

const t = (key: string, params?: Record<string, unknown>) => translateWith('en', key, params)
vi.stubGlobal('useI18n', () => ({ t, locale: ref('en') }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t, locale: ref('en') }),
}))

// @ts-expect-error SFC import transformed by Nuxt Vitest
const ExtraMenu = (await import('../../components/pages/forms/show/ExtraMenu.vue')).default
// @ts-expect-error SFC import transformed by Nuxt Vitest
const TrashedFormCard = (await import('../../components/pages/trash/TrashedFormCard.vue')).default
// @ts-expect-error SFC import transformed by Nuxt Vitest
const HomeBackup = (await import('../../pages/home-backup.vue')).default

const allowance = { limit: 5, used: 2, remaining: 3, state: 'ok', window: 'month', resets_at: '2026-11-01T00:00:00+02:00', target_plan: 'lite' }
const signatureForm = {
  id: 43, workspace_id: 7, title: 'Consent', slug: 'consent', visibility: 'public', definition_revision: 1,
  properties: [{ id: 'sig', type: 'signature' }],
}

const stubs = {
  UModal: { template: '<div><slot /></div>' },
  UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
  UDropdownMenu: { template: '<div><slot /></div>' },
  UCheckbox: true,
  UIcon: true,
  UTooltip: { template: '<div><slot /></div>' },
  NuxtLink: { template: '<a><slot /></a>' },
  ClientOnly: { template: '<div><slot /></div>' },
  TrackClick: { template: '<div><slot /></div>' },
  DashboardHeader: true,
  DashboardToolbar: true,
  RenameFormModal: true,
  DashboardFormTable: true,
}
const global = { stubs, mocks: { $t: t } }

const mounted: ReturnType<typeof mount>[] = []
const keep = <T extends ReturnType<typeof mount>>(wrapper: T): T => {
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => {
  Object.values(effects).forEach(effect => effect.mockReset())
  effects.push.mockResolvedValue(undefined)
  effects.announce.mockReturnValue(true)
})
afterEach(() => mounted.splice(0).forEach(wrapper => wrapper.unmount()))

describe('duplicating from the form menu', () => {
  const copy = { ...signatureForm, id: 44, slug: 'consent-copy' }

  it('says the copy is live, with the balance, instead of a plain "duplicated"', async () => {
    effects.duplicate.mockResolvedValue({ new_form: copy, message: 'Form duplicated.', signed_allowance: allowance })
    const wrapper = keep(mount(ExtraMenu, { props: { form: signatureForm }, global }))

    wrapper.vm.duplicateForm()
    await flushPromises()

    expect(effects.push).toHaveBeenCalledWith({ name: 'forms-slug-show', params: { slug: 'consent-copy' } })
    expect(effects.announce).toHaveBeenCalledExactlyOnceWith({
      payload: allowance,
      workspace: expect.objectContaining({ id: 7, is_quota_owner: true }),
      surface: 'duplicate',
      action: 'duplicate',
      successTitle: 'Form duplicated.',
    })
    expect(effects.notePublished).toHaveBeenCalledWith(44)
    expect(effects.success).not.toHaveBeenCalled()
  })

  it('keeps the plain confirmation for a copy nobody signs', async () => {
    effects.duplicate.mockResolvedValue({ new_form: { ...copy, properties: [] }, message: 'Form duplicated.' })
    const wrapper = keep(mount(ExtraMenu, { props: { form: { ...signatureForm, properties: [] } }, global }))

    wrapper.vm.duplicateForm()
    await flushPromises()

    expect(effects.announce).not.toHaveBeenCalled()
    expect(effects.success).toHaveBeenCalledWith('Form duplicated.')
  })
})

describe('duplicating from the backup dashboard', () => {
  it('says the copy is live, with the balance', async () => {
    effects.duplicate.mockResolvedValue({ new_form: { ...signatureForm, id: 45 }, signed_allowance: allowance })
    const wrapper = keep(mount(HomeBackup, { global }))

    wrapper.vm.onDuplicate(signatureForm)
    await flushPromises()

    expect(effects.announce).toHaveBeenCalledWith(expect.objectContaining({
      payload: allowance, surface: 'dashboard_backup', action: 'duplicate', successTitle: t('dashboard.toasts.duplicated'),
    }))
    expect(effects.toast).not.toHaveBeenCalled()

    effects.duplicate.mockResolvedValue({ new_form: { ...signatureForm, id: 46 } })
    wrapper.vm.onDuplicate(signatureForm)
    await flushPromises()

    expect(effects.toast).toHaveBeenCalledWith({ title: t('dashboard.toasts.duplicated'), color: 'success' })
  })
})

describe('restoring from the trash', () => {
  const trashed = { ...signatureForm, deleted_at: '2026-10-10T10:00:00+03:00' }

  it('says the form is live again, with the balance', async () => {
    effects.restore.mockResolvedValue({ ...trashed, deleted_at: null, signed_allowance: allowance })
    const wrapper = keep(mount(TrashedFormCard, { props: { form: trashed }, global }))

    await wrapper.vm.restore()
    await nextTick()

    expect(effects.restore).toHaveBeenCalledWith({ slug: 'consent', expectedRevision: 1 })
    expect(effects.announce).toHaveBeenCalledExactlyOnceWith({
      payload: allowance,
      workspace: expect.objectContaining({ id: 7 }),
      surface: 'trash_restore',
      action: 'restore',
      successTitle: t('dashboard.toasts.restored'),
    })
    expect(effects.notePublished).toHaveBeenCalledWith(43)
    expect(effects.success).not.toHaveBeenCalled()
    expect(wrapper.emitted('restored')).toHaveLength(1)
  })

  it('keeps the plain confirmation for a form nobody signs', async () => {
    effects.restore.mockResolvedValue({ ...trashed, properties: [], deleted_at: null })
    const wrapper = keep(mount(TrashedFormCard, { props: { form: { ...trashed, properties: [] } }, global }))

    await wrapper.vm.restore()

    expect(effects.announce).not.toHaveBeenCalled()
    expect(effects.success).toHaveBeenCalledWith(t('dashboard.toasts.restored'))
  })
})
