// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'

enableAutoUnmount(afterEach)

/**
 * The console's studio set-up for one customer: each linked workspace's
 * studio and profile, the profile edited there (the emblem included), one
 * profile applied to every workspace, and a house template copied to all
 * of them, each workspace's outcome listed.
 */

const workspacesApi = vi.fn()
const profileApi = vi.fn()
const updateProfileApi = vi.fn()
const applyProfileApi = vi.fn()
const templatesApi = vi.fn()
const copyTemplateApi = vi.fn()
vi.mock('~/api/backoffice', () => ({
  backofficeApi: {
    enterprise: {
      workspaces: (...args: unknown[]) => workspacesApi(...args),
      studioProfile: (...args: unknown[]) => profileApi(...args),
      updateStudioProfile: (...args: unknown[]) => updateProfileApi(...args),
      applyStudioProfile: (...args: unknown[]) => applyProfileApi(...args),
      studioTemplates: (...args: unknown[]) => templatesApi(...args),
      copyStudioTemplate: (...args: unknown[]) => copyTemplateApi(...args),
    },
  },
}))

const alertSuccess = vi.fn()
const alertError = vi.fn()
const alertWarning = vi.fn()
const alertConfirm = vi.fn()
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: alertSuccess, error: alertError, warning: alertWarning, confirm: alertConfirm }),
}))

import EnterpriseStudioPanel from '~/components/backoffice/enterprise/EnterpriseStudioPanel.vue'

function row(workspaceId: number, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id: workspaceId * 10,
    workspace_id: workspaceId,
    name,
    live: true,
    members_count: 3,
    studio: { enabled: true, profile_applied: true },
    ...overrides,
  }
}

const WORKSPACES = [
  row(11, 'אגף גבייה'),
  row(12, 'אגף גמלאות', { studio: { enabled: true, profile_applied: false } }),
  row(13, 'מחוז צפון'),
  row(14, 'סביבה שנותקה', { live: false }),
]

function profile(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      workspace_id: 11,
      profile: {
        examples: ['כמה טפסים מזכירים את חוק הביטוח הלאומי?'],
        protected_phrases: null,
        terms: ['דמי ביטוח'],
        logo: null,
        logo_alt_he: null,
        ...overrides,
      },
      defaults: { examples: ['שאלה לדוגמה'] },
      limits: { examples: 4, protected_phrases: 30, terms: 20, length: 200 },
      logos: ['builtin:btl_emblem'],
    },
  }
}

const stubs = {
  UIcon: true,
  USkeleton: true,
  NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  UCard: { template: '<section><slot name="header" /><slot /></section>' },
  UBadge: { template: '<span v-bind="$attrs"><slot /></span>' },
  UButton: {
    props: ['label', 'disabled', 'loading', 'to'],
    emits: ['click'],
    template: '<button type="button" v-bind="$attrs" :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
  },
  UAlert: { props: ['title', 'color'], template: '<div role="alert" :data-color="color">{{ title }}<slot name="actions" /></div>' },
  UModal: {
    props: ['open', 'title', 'description'],
    emits: ['update:open'],
    template: '<div v-if="open" data-testid="modal"><slot name="body" /><slot name="footer" /></div>',
  },
  UFormField: {
    props: ['label', 'error', 'description'],
    template: '<label><span class="field-label">{{ label }}</span><span v-if="description" class="field-description">{{ description }}</span><slot /><span v-if="error" class="field-error">{{ error }}</span></label>',
  },
  UInput: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: '<input v-bind="$attrs" :disabled="disabled" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
  UTextarea: {
    props: ['modelValue', 'placeholder'],
    emits: ['update:modelValue'],
    template: '<textarea v-bind="$attrs" :placeholder="placeholder" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UCheckbox: {
    props: ['modelValue', 'label'],
    emits: ['update:modelValue'],
    template: '<input type="checkbox" v-bind="$attrs" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)">',
  },
  USelect: {
    props: ['modelValue', 'items', 'disabled', 'placeholder'],
    emits: ['update:modelValue'],
    template: `<select v-bind="$attrs" :disabled="disabled" :value="modelValue === undefined ? '' : String(modelValue)"
      @change="$emit('update:modelValue', (items || []).find((item) => String(item.value) === $event.target.value)?.value)">
      <option value="">{{ placeholder }}</option>
      <option v-for="item in items" :key="item.value" :value="String(item.value)">{{ item.label }}</option>
    </select>`,
  },
}

let client: QueryClient

function mountPanel(contract: Record<string, unknown> | null = { id: 9, status: 'active', features: { document_studio: true } }) {
  return mount(EnterpriseStudioPanel as never, {
    props: { customer: { id: 3, slug: 'btl', name: 'הביטוח הלאומי' }, contract, stepUpRequired: false },
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]], stubs },
  })
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  for (const mock of [workspacesApi, profileApi, updateProfileApi, applyProfileApi, templatesApi, copyTemplateApi, alertSuccess, alertError, alertWarning, alertConfirm]) {
    mock.mockReset()
  }
  workspacesApi.mockResolvedValue({ data: WORKSPACES })
})

describe('EnterpriseStudioPanel', () => {
  it('lists each linked workspace with its studio and profile, and leaves out an unlinked one', async () => {
    const wrapper = mountPanel()
    await flushPromises()

    expect(workspacesApi).toHaveBeenCalledWith('btl', expect.anything())
    expect(wrapper.find('[data-testid="enterprise-studio-workspace-11"]').text()).toContain('admin.backoffice.enterprise.studio.profile_applied')
    expect(wrapper.find('[data-testid="enterprise-studio-workspace-12"]').text()).toContain('admin.backoffice.enterprise.studio.profile_missing')
    expect(wrapper.find('[data-testid="enterprise-studio-workspace-14"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-studio-apply"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-studio-template-copy"]').exists()).toBe(true)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('says when the contract leaves the studio off, and offers nothing to spread with one workspace', async () => {
    workspacesApi.mockResolvedValue({ data: [row(11, 'אגף גבייה')] })
    const wrapper = mountPanel({ id: 9, status: 'active', features: { document_studio: false } })
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('admin.backoffice.enterprise.studio.feature_off')
    expect(wrapper.find('[data-testid="enterprise-studio-apply"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-studio-template-copy"]').exists()).toBe(false)
  })

  it('edits one workspace\'s profile and sends only what changed', async () => {
    profileApi.mockResolvedValue(profile())
    updateProfileApi.mockResolvedValue(profile({ terms: ['דמי ביטוח', 'גמלת ילדים'] }))
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-studio-edit-11"]').trigger('click')
    await flushPromises()

    expect(profileApi).toHaveBeenCalledWith('btl', 11, expect.anything())
    const terms = wrapper.get('[data-testid="enterprise-studio-profile-terms"]')
    expect((terms.element as HTMLTextAreaElement).value).toBe('דמי ביטוח')
    // Nothing changed yet: nothing to save.
    expect(wrapper.get('[data-testid="enterprise-studio-profile-save"]').attributes('disabled')).toBeDefined()
    // The generic examples show where a workspace has none of its own.
    expect(wrapper.get('[data-testid="enterprise-studio-profile-examples"]').attributes('placeholder')).toBe('שאלה לדוגמה')

    await terms.setValue('דמי ביטוח\n  גמלת ילדים \n\n')
    await wrapper.get('[data-testid="enterprise-studio-profile-save"]').trigger('click')
    await flushPromises()

    expect(updateProfileApi).toHaveBeenCalledWith('btl', 11, { terms: ['דמי ביטוח', 'גמלת ילדים'] })
    expect(alertSuccess).toHaveBeenCalledWith('admin.backoffice.enterprise.studio.profile.saved')
    expect(wrapper.find('[data-testid="modal"]').exists()).toBe(false)
  })

  it('sets the emblem with its alt text, and clears both together', async () => {
    profileApi.mockResolvedValue(profile())
    updateProfileApi.mockResolvedValue(profile({ logo: 'builtin:btl_emblem', logo_alt_he: 'סמל המוסד' }))
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.get('[data-testid="enterprise-studio-edit-11"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="enterprise-studio-profile-logo-alt"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="enterprise-studio-profile-logo"]').setValue('builtin:btl_emblem')
    await wrapper.get('[data-testid="enterprise-studio-profile-logo-alt"]').setValue(' סמל המוסד ')
    await wrapper.get('[data-testid="enterprise-studio-profile-save"]').trigger('click')
    await flushPromises()
    expect(updateProfileApi).toHaveBeenLastCalledWith('btl', 11, { logo: 'builtin:btl_emblem', logo_alt_he: 'סמל המוסד' })

    profileApi.mockResolvedValue(profile({ logo: 'builtin:btl_emblem', logo_alt_he: 'סמל המוסד' }))
    await client.invalidateQueries()
    await wrapper.get('[data-testid="enterprise-studio-edit-11"]').trigger('click')
    await flushPromises()
    expect((wrapper.get('[data-testid="enterprise-studio-profile-logo-alt"]').element as HTMLInputElement).value).toBe('סמל המוסד')

    await wrapper.get('[data-testid="enterprise-studio-profile-logo"]').setValue('__none')
    await wrapper.get('[data-testid="enterprise-studio-profile-save"]').trigger('click')
    await flushPromises()
    expect(updateProfileApi).toHaveBeenLastCalledWith('btl', 11, { logo: null, logo_alt_he: null })
  })

  it('holds back a list longer than the profile keeps, and shows a refusal from the server', async () => {
    profileApi.mockResolvedValue(profile({ protected_phrases: [] }))
    updateProfileApi.mockRejectedValue({ data: { message: 'invalid', errors: { terms: ['השורה ארוכה מדי.'] } } })
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.get('[data-testid="enterprise-studio-edit-12"]').trigger('click')
    await flushPromises()

    // Protection switched off from the command line is said so.
    expect(wrapper.text()).toContain('admin.backoffice.enterprise.studio.profile.protection_off')

    await wrapper.get('[data-testid="enterprise-studio-profile-examples"]').setValue('א\nב\nג\nד\nה')
    expect(wrapper.text()).toContain('studio.profile.errors.too_many')
    expect(wrapper.get('[data-testid="enterprise-studio-profile-save"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="enterprise-studio-profile-examples"]').setValue('א')
    await wrapper.get('[data-testid="enterprise-studio-profile-save"]').trigger('click')
    await flushPromises()

    expect(updateProfileApi).toHaveBeenCalledWith('btl', 12, { examples: ['א'] })
    expect(wrapper.find('[data-testid="modal"]').text()).toContain('השורה ארוכה מדי.')
    expect(alertSuccess).not.toHaveBeenCalled()
  })

  it('applies one workspace\'s profile to the others after saying how many', async () => {
    applyProfileApi.mockResolvedValueOnce({ data: { changed_workspace_ids: [12, 13] } })
    applyProfileApi.mockResolvedValueOnce({ data: { changed_workspace_ids: [] } })
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.get('[data-testid="enterprise-studio-apply"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="enterprise-studio-apply-source"]').setValue('11')
    await wrapper.get('[data-testid="enterprise-studio-apply"]').trigger('click')

    expect(alertConfirm).toHaveBeenCalledWith('admin.backoffice.enterprise.studio.apply.confirm', expect.any(Function))
    expect(applyProfileApi).not.toHaveBeenCalled()
    await alertConfirm.mock.calls[0][1]()
    await flushPromises()

    expect(applyProfileApi).toHaveBeenCalledWith('btl', { source_workspace_id: 11 })
    expect(alertSuccess).toHaveBeenLastCalledWith('admin.backoffice.enterprise.studio.apply.done')

    await wrapper.get('[data-testid="enterprise-studio-apply"]').trigger('click')
    await alertConfirm.mock.calls[1][1]()
    await flushPromises()
    expect(alertSuccess).toHaveBeenLastCalledWith('admin.backoffice.enterprise.studio.apply.unchanged')
  })

  it('copies a template to every workspace and lists what happened in each', async () => {
    templatesApi.mockResolvedValue({
      data: [
        { id: 70, name: 'נוסח שבור', kind: 'word', status: 'failed', is_default: false },
        { id: 71, name: 'תבנית הבית', kind: 'word', status: 'ready', is_default: true },
        { id: 72, name: 'מכתב', kind: 'quick', status: 'ready', is_default: false },
      ],
    })
    copyTemplateApi.mockResolvedValue({
      data: [
        { workspace_id: 11, outcome: 'source' },
        { workspace_id: 12, outcome: 'created' },
        { workspace_id: 13, outcome: 'full' },
      ],
    })
    const wrapper = mountPanel()
    await flushPromises()

    expect(templatesApi).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="enterprise-studio-template-source"]').setValue('11')
    await flushPromises()

    expect(templatesApi).toHaveBeenCalledWith('btl', 11, expect.anything())
    const options = wrapper.findAll('[data-testid="enterprise-studio-template-id"] option').map((option) => option.attributes('value'))
    // A template that failed to read is not offered; the first one is chosen.
    expect(options).toEqual(['', '71', '72'])
    expect((wrapper.get('[data-testid="enterprise-studio-template-id"]').element as HTMLSelectElement).value).toBe('71')

    await wrapper.get('[data-testid="enterprise-studio-template-default"]').setValue(false)
    await wrapper.get('[data-testid="enterprise-studio-template-copy"]').trigger('click')
    expect(alertConfirm).toHaveBeenCalledWith('admin.backoffice.enterprise.studio.template.confirm', expect.any(Function))
    await alertConfirm.mock.calls[0][1]()
    await flushPromises()

    expect(copyTemplateApi).toHaveBeenCalledWith('btl', { source_workspace_id: 11, template_id: 71, make_default: false })
    expect(wrapper.get('[data-testid="enterprise-studio-template-result-12"]').text()).toContain('admin.backoffice.enterprise.studio.template.outcomes.created')
    expect(wrapper.get('[data-testid="enterprise-studio-template-result-13"]').text()).toContain('מחוז צפון')
    expect(wrapper.get('[data-testid="enterprise-studio-template-result-13"]').text()).toContain('admin.backoffice.enterprise.studio.template.outcomes.full')
    // A workspace with no room is a warning, not a success.
    expect(alertWarning).toHaveBeenCalledWith('admin.backoffice.enterprise.studio.template.full_warning')
    expect(alertSuccess).not.toHaveBeenCalled()
  })

  it('shows the Hebrew and Arabic names the profile keeps, read-only, and never sends them back', async () => {
    const equivalents = [{ he: 'גמלת ילדים', ar: 'مخصصات الأولاد' }, { he: 'דמי אבטלה', ar: 'مخصصات البطالة' }]
    profileApi.mockResolvedValue({ data: { ...profile().data, equivalents } })
    updateProfileApi.mockResolvedValue({ data: { ...profile({ terms: ['דמי ביטוח', 'קצבת זקנה'] }).data, equivalents } })
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.get('[data-testid="enterprise-studio-edit-11"]').trigger('click')
    await flushPromises()

    const section = wrapper.get('[data-testid="enterprise-studio-profile-equivalents"]')
    expect(section.findAll('li')).toHaveLength(2)
    expect(section.get('li bdi[lang="he"]').text()).toBe('גמלת ילדים')
    expect(section.get('li bdi[lang="ar"]').text()).toBe('مخصصات الأولاد')
    expect(section.findAll('input, textarea, select')).toHaveLength(0)

    await wrapper.get('[data-testid="enterprise-studio-profile-terms"]').setValue('דמי ביטוח\nקצבת זקנה')
    await wrapper.get('[data-testid="enterprise-studio-profile-save"]').trigger('click')
    await flushPromises()
    expect(updateProfileApi).toHaveBeenCalledWith('btl', 11, { terms: ['דמי ביטוח', 'קצבת זקנה'] })
  })

  it('shows no names section for a profile that keeps none', async () => {
    profileApi.mockResolvedValue({ data: { ...profile().data, equivalents: [] } })
    const wrapper = mountPanel()
    await flushPromises()
    await wrapper.get('[data-testid="enterprise-studio-edit-11"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="enterprise-studio-profile-terms"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-studio-profile-equivalents"]').exists()).toBe(false)
  })

  it('says a template list that failed to load failed, rather than that the workspace has none', async () => {
    templatesApi.mockRejectedValueOnce({ status: 500 })
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-studio-template-source"]').setValue('11')
    await flushPromises()
    const select = wrapper.get('[data-testid="enterprise-studio-template-id"]')
    expect(select.get('option').text()).toBe('admin.backoffice.enterprise.errors.load')
    expect(select.attributes('disabled')).toBeDefined()

    templatesApi.mockResolvedValueOnce({ data: [] })
    await wrapper.get('[data-testid="enterprise-studio-template-source"]').setValue('12')
    await flushPromises()
    expect(wrapper.get('[data-testid="enterprise-studio-template-id"] option').text()).toBe('admin.backoffice.enterprise.studio.template.none')
  })

  it('says the linked workspaces failed to load, instead of an empty list', async () => {
    workspacesApi.mockRejectedValue({ status: 500 })
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('admin.backoffice.enterprise.errors.load')
    expect(wrapper.find('[data-testid="enterprise-studio-apply"]').exists()).toBe(false)
  })
})
