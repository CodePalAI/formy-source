// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, reactive, ref } from 'vue'
import { createPinia, storeToRefs } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import Form from '~/composables/lib/vForm/Form'
import { useWorkingFormStore } from '~/stores/working_form'
import { useFormsList } from '~/composables/query/forms/useFormsList'
import { useForms } from '~/composables/query/forms/useForms'
import FormInformation from '~/components/open/forms/components/form-components/FormInformation.vue'

const api = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), publicDetail: vi.fn() }))
const feedback = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('~/api/forms', () => ({
  formsApi: { list: api.list, get: api.detail, publicGet: api.publicDetail },
}))
vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: { value: true } }),
}))
mockNuxtImport('useCurrentWorkspace', () => () => ({ currentId: ref(1), current: ref({ id: 1 }) }))
mockNuxtImport('useAlert', () => () => feedback)

const key = (leaf: string) => `editor.form_settings.information.${leaf}`
const wrappers: { unmount: () => void }[] = []
const clients: QueryClient[] = []

const Modal = defineComponent({
  props: ['open', 'title'],
  emits: ['update:open'],
  template: `<section v-if="open" role="dialog" :aria-label="title">
    <h2 v-if="title">{{ title }}</h2><slot name="header" /><slot name="body" />
    <button type="button" data-testid="close-copy" @click="$emit('update:open', false)">Close</button>
  </section>`,
})
const Button = defineComponent({
  props: ['label', 'disabled', 'loading'],
  template: '<button type="button" :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
})
const Alert = defineComponent({
  props: ['description', 'actions'],
  template: `<aside role="alert"><p>{{ description }}</p>
    <button v-for="action in actions" :key="action.label" type="button"
      :disabled="action.loading" @click="action.onClick()">{{ action.label }}</button>
  </aside>`,
})
const Select = defineComponent({
  props: ['name', 'modelValue', 'options', 'disabled', 'loading'],
  emits: ['update:modelValue'],
  template: `<select v-if="name === 'copy_form_id'" :name="name" :value="modelValue"
    :disabled="disabled" @change="$emit('update:modelValue', Number($event.target.value) || null)">
    <option value="">Choose</option><option v-for="item in options" :key="item.value" :value="item.value">{{ item.name }}</option>
  </select><div v-else />`,
})

const targetData = {
  id: 1, slug: 'target-form', title: 'Target form', workspace_id: 1,
  workspace: { id: 1 }, created_at: '2026-01-01', updated_at: '2026-01-02',
  share_url: '/forms/target-form', submissions_url: '/open/forms/1/submissions',
  form_pending_submission_key: 'target-pending',
  visibility: 'draft', tags: ['target-tag'], color: '#3B82F6', submit_button_text: 'Target send',
  properties: [{ id: 'target-question', type: 'text', name: 'Target question' }],
  removed_properties: [{ id: 'target-removed', type: 'text', name: 'Removed target question' }],
  settings: { nested: { label: 'Target setting' } },
  closes_at: null, is_closed: false, is_single_step: true,
  folder_id: 41, pinned_at: null, views_count: 4, submissions_count: 2,
  signing_flow_enabled: false, signing_flow_steps: [],
}
const sourceData = {
  ...targetData,
  id: 2, slug: 'source-form', title: 'Source form',
  share_url: '/forms/source-form', submissions_url: '/open/forms/2/submissions',
  form_pending_submission_key: 'source-pending',
  color: '#B45309', submit_button_text: 'Source send', tags: ['source-tag'],
  properties: [
    { id: 'source-question', type: 'text', name: 'Source question' },
    { id: 'source-break', type: 'nf-page-break', name: 'Source page break' },
    { id: 'source-second-question', type: 'text', name: 'Source second question' },
  ],
  removed_properties: [{ id: 'source-removed', type: 'text', name: 'Removed source question' }],
  settings: { nested: { label: 'Source setting' } },
  is_single_step: false, folder_id: 42, pinned_at: '2026-01-03', views_count: 100, submissions_count: 20,
  signing_flow_enabled: true, signing_flow_steps: [{ routing_order: 1, action: 'sign', label: 'Manager' }],
}
const otherSource = { ...sourceData, id: 3, slug: 'other-source', title: 'Other source', color: '#115E59' }

function rowFor(form: {
  id: number; slug: string; title: string; workspace_id: number; tags: string[]; visibility: string
  is_single_step: boolean; folder_id: number | null; pinned_at: string | null
  views_count: number; submissions_count: number
}) {
  return {
    id: form.id, slug: form.slug, title: form.title, workspace_id: form.workspace_id,
    tags: form.tags, visibility: form.visibility, is_single_step: form.is_single_step,
    folder_id: form.folder_id, pinned_at: form.pinned_at,
    views_count: form.views_count, submissions_count: form.submissions_count,
  }
}

function pageFor(data = [rowFor(targetData), rowFor(sourceData), rowFor(otherSource)], page = 1, last = 1) {
  return { data, meta: { current_page: page, last_page: last } }
}

async function mountSettings() {
  const pinia = createPinia()
  const form = reactive(new Form(structuredClone(targetData)))
  const store = useWorkingFormStore(pinia)
  store.set(form)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  })
  clients.push(client)
  const wrapper = await mountSuspended(FormInformation, {
    global: {
      plugins: [pinia, [VueQueryPlugin, { queryClient: client }]],
      mocks: { $t: (message: string) => message },
      stubs: {
        UModal: Modal, UButton: Button, UAlert: Alert, SelectInput: Select,
        VForm: { template: '<div><slot /></div>' },
        TextInput: { props: ['form', 'name'], template: '<input :name="name" :value="form[name]">' },
        FlatSelectInput: true, SettingsStatusBadge: true,
        SettingsTabHeader: { template: '<header><slot /><slot name="actions" /></header>' },
        SettingsSection: { template: '<section><slot name="actions" /><slot /></section>' },
        SettingsReveal: { props: ['show'], template: '<div v-if="show"><slot /></div>' },
      },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return { wrapper, form, client }
}

function button(fixture: Awaited<ReturnType<typeof mountSettings>>, label: string) {
  return fixture.wrapper.findAll('button').find(candidate => candidate.text() === label)!
}

async function openCopy(fixture: Awaited<ReturnType<typeof mountSettings>>) {
  await vi.waitFor(() => expect(button(fixture, key('copy_settings_cta'))).toBeDefined())
  await button(fixture, key('copy_settings_cta')).trigger('click')
}

async function selectSource(fixture: Awaited<ReturnType<typeof mountSettings>>, id = sourceData.id) {
  await fixture.wrapper.get('select[name="copy_form_id"]').setValue(String(id))
  await flushPromises()
}

async function copySource(fixture: Awaited<ReturnType<typeof mountSettings>>) {
  await openCopy(fixture)
  await selectSource(fixture)
  await vi.waitFor(() => expect(button(fixture, key('confirm_copy')).attributes('disabled')).toBeUndefined())
  await button(fixture, key('confirm_copy')).trigger('click')
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: (message: string) => message }))
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('useFormsList', useFormsList)
  vi.stubGlobal('useForms', useForms)
  Object.values(api).forEach(mock => mock.mockReset())
  Object.values(feedback).forEach(mock => mock.mockReset())
  api.list.mockResolvedValue(pageFor())
  api.detail.mockImplementation(async (slug: string) => structuredClone(slug === otherSource.slug ? otherSource : sourceData))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  vi.unstubAllGlobals()
})

describe('form information copy settings', () => {
  it('loads the private full source instead of claiming success after copying a lightweight row', async () => {
    const fixture = await mountSettings()
    await copySource(fixture)
    expect(fixture.form).toMatchObject({
      color: sourceData.color, submit_button_text: sourceData.submit_button_text, settings: sourceData.settings, tags: sourceData.tags,
    })
    expect(api.detail).toHaveBeenCalledWith(sourceData.slug, {})
    expect(api.publicDetail).not.toHaveBeenCalled()
    expect(feedback.success).toHaveBeenCalledWith(key('copy_success'))
  })

  it('preserves target identity, questions, organisation, derived status and separate signing-flow state', async () => {
    const fixture = await mountSettings()
    await copySource(fixture)
    expect(fixture.form).toMatchObject({
      id: targetData.id, slug: targetData.slug, title: targetData.title,
      workspace_id: targetData.workspace_id, workspace: targetData.workspace,
      share_url: targetData.share_url, submissions_url: targetData.submissions_url,
      form_pending_submission_key: targetData.form_pending_submission_key,
      created_at: targetData.created_at, updated_at: targetData.updated_at,
      properties: targetData.properties, removed_properties: targetData.removed_properties,
      folder_id: targetData.folder_id, pinned_at: targetData.pinned_at, is_single_step: targetData.is_single_step,
      views_count: targetData.views_count, submissions_count: targetData.submissions_count,
      signing_flow_enabled: targetData.signing_flow_enabled, signing_flow_steps: targetData.signing_flow_steps,
    })
  })

  it('deep-clones copied settings without changing the source cache', async () => {
    const fixture = await mountSettings()
    await copySource(fixture)
    expect(fixture.form.settings).toEqual(sourceData.settings)
    fixture.form.settings.nested.label = 'Destination edit'
    expect(fixture.client.getQueryData(['forms', 'private', 'slug', sourceData.slug])).toMatchObject({
      settings: sourceData.settings,
    })
  })

  it('loads later source pages and their tag options', async () => {
    api.list.mockImplementation(async (_id: number, { params }: { params: { page: number } }) =>
      params.page === 1 ? pageFor([rowFor(targetData)], 1, 2) : pageFor([rowFor(sourceData)], 2, 2))
    const fixture = await mountSettings()
    await openCopy(fixture)
    expect(fixture.wrapper.get('select[name="copy_form_id"]').text()).toContain(sourceData.title)
    expect(api.list).toHaveBeenCalledWith(1, {
      params: { page: 2 },
      signal: expect.objectContaining({ aborted: false }),
    })
    const tags = fixture.wrapper.findAllComponents(Select).find(select => select.props('name') === 'tags')!
    expect(tags.props('options')).toContainEqual({ name: 'source-tag', value: 'source-tag' })
  })

  it('does not offer copying when the only form is the current target', async () => {
    api.list.mockResolvedValue(pageFor([rowFor(targetData)]))
    const fixture = await mountSettings()
    expect(button(fixture, key('copy_settings_cta'))).toBeUndefined()
    expect(api.detail).not.toHaveBeenCalled()
  })

  it('reports a missing selection without mutating the target', async () => {
    const fixture = await mountSettings()
    await openCopy(fixture)
    await button(fixture, key('confirm_copy')).trigger('click')
    expect(feedback.error).toHaveBeenCalledWith(key('select_copy_form_error'))
    expect(fixture.form).toMatchObject(targetData)
    expect(feedback.success).not.toHaveBeenCalled()
  })

  it('provides the copy modal title through its semantic title prop', async () => {
    const fixture = await mountSettings()
    await openCopy(fixture)
    expect(fixture.wrapper.get('[role="dialog"]').attributes('aria-label')).toBe(key('copy_modal_title'))
  })

  it('does not apply anything while the selected full source is still loading', async () => {
    let finish!: (value: typeof sourceData) => void
    api.detail.mockReturnValue(new Promise<typeof sourceData>(resolve => { finish = resolve }))
    const fixture = await mountSettings()
    await openCopy(fixture)
    await selectSource(fixture)
    try {
      expect(button(fixture, key('confirm_copy')).attributes('disabled')).toBeDefined()
      await button(fixture, key('confirm_copy')).trigger('click')
      expect(fixture.form).toMatchObject(targetData)
      expect(feedback.success).not.toHaveBeenCalled()
    } finally {
      finish(sourceData)
      await flushPromises()
    }
    await button(fixture, key('confirm_copy')).trigger('click')
    expect(fixture.form.submit_button_text).toBe(sourceData.submit_button_text)
  })

  it('keeps a canceled copy from applying when its source finishes loading', async () => {
    let finish!: (value: typeof sourceData) => void
    api.detail.mockReturnValue(new Promise<typeof sourceData>(resolve => { finish = resolve }))
    const fixture = await mountSettings()
    await openCopy(fixture)
    await selectSource(fixture)
    await fixture.wrapper.get('[data-testid="close-copy"]').trigger('click')
    finish(sourceData)
    await flushPromises()
    expect(fixture.form).toMatchObject(targetData)
    expect(feedback.success).not.toHaveBeenCalled()
  })

  it('does not substitute a late previous source for the newly selected source', async () => {
    let finish!: (value: typeof sourceData) => void
    const delayed = new Promise<typeof sourceData>(resolve => { finish = resolve })
    api.detail.mockImplementation((slug: string) => slug === sourceData.slug ? delayed : Promise.resolve(otherSource))
    const fixture = await mountSettings()
    await openCopy(fixture)
    await selectSource(fixture)
    await selectSource(fixture, otherSource.id)
    finish(sourceData)
    await flushPromises()
    await button(fixture, key('confirm_copy')).trigger('click')
    expect(fixture.form.color).toBe(otherSource.color)
  })

  it('shows a failed source inside the modal and supports retry without false success', async () => {
    api.detail.mockRejectedValueOnce(new Error('Controlled full-source failure'))
    const fixture = await mountSettings()
    await openCopy(fixture)
    await selectSource(fixture)
    await vi.waitFor(() => expect(fixture.wrapper.get('[role="dialog"]').text()).toContain(key('copy_load_error')))
    expect(button(fixture, key('confirm_copy')).attributes('disabled')).toBeDefined()
    expect(fixture.form).toMatchObject(targetData)
    expect(feedback.success).not.toHaveBeenCalled()
    await button(fixture, 'common.retry').trigger('click')
    await flushPromises()
    await button(fixture, key('confirm_copy')).trigger('click')
    expect(fixture.form.submit_button_text).toBe(sourceData.submit_button_text)
  })

  it('surfaces list failures while leaving current form settings usable and retryable', async () => {
    api.list.mockRejectedValueOnce(new Error('Controlled source-list failure'))
    const fixture = await mountSettings()
    await vi.waitFor(() => expect(fixture.wrapper.get('[role="alert"]').text()).toContain(key('forms_load_error')))
    expect(fixture.wrapper.get<HTMLInputElement>('input[name="title"]').element.value).toBe(targetData.title)
    await button(fixture, 'common.retry').trigger('click')
    await flushPromises()
    await openCopy(fixture)
    expect(fixture.wrapper.get('select[name="copy_form_id"]').text()).toContain(sourceData.title)
  })

  it('recovers an unavailable later page without hiding the already loaded source options', async () => {
    let failLaterPage = true
    api.list.mockImplementation(async (_id: number, { params }: { params: { page: number } }) => {
      if (params.page === 1) return pageFor([rowFor(targetData), rowFor(otherSource)], 1, 2)
      if (failLaterPage) throw new Error('Controlled later-page failure')
      return pageFor([rowFor(sourceData)], 2, 2)
    })
    const fixture = await mountSettings()
    await openCopy(fixture)
    await vi.waitFor(() => expect(fixture.wrapper.get('[role="dialog"]').text()).toContain(key('forms_load_error')))
    expect(fixture.wrapper.get('select[name="copy_form_id"]').text()).toContain(otherSource.title)
    failLaterPage = false
    await button(fixture, 'common.retry').trigger('click')
    await vi.waitFor(() => expect(fixture.wrapper.get('select[name="copy_form_id"]').text()).toContain(sourceData.title))
    expect(fixture.wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('rejects a mismatched full-source response instead of applying another form', async () => {
    api.detail.mockResolvedValue(otherSource)
    const fixture = await mountSettings()
    await openCopy(fixture)
    await selectSource(fixture)
    expect(fixture.wrapper.get('[role="alert"]').text()).toContain(key('copy_load_error'))
    expect(button(fixture, key('confirm_copy')).attributes('disabled')).toBeDefined()
    expect(fixture.form).toMatchObject(targetData)
    expect(feedback.success).not.toHaveBeenCalled()
  })
})
