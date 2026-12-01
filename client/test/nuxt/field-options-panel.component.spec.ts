// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import FieldOptions from '~/components/open/forms/fields/components/FieldOptions.vue'
import BlockOptions from '~/components/open/forms/fields/components/BlockOptions.vue'

/**
 * The field settings panel, mounted for real, one field type at a time.
 *
 * The panel used to lay every type out differently: the width selector sat
 * inside "Customization" for an input and at the top for a layout block, the
 * placeholder came before the prefill on one type and after it on another, and
 * several types had no section headings at all. These assertions pin the shared
 * groups and their order, so the next type added cannot quietly grow a new
 * shape.
 *
 * The rest stand for a setting that silently did the wrong thing: a scale that
 * hung the tab, a rating that rendered five hundred stars, an "other" box the
 * renderer honoured but no control could reach.
 */

const translate = (key: string, params?: Record<string, unknown>) => (
  params ? `${key}:${Object.values(params).join(',')}` : key
)

const GROUP = '[data-field-settings-group]'

// The panel reaches for these during setup. Mocked at the module level rather
// than stubbed as globals, because Nuxt's auto-import resolves them to real
// imports at compile time.
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: { value: { max_file_size: 10 } } }),
}))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({
    isAllowed: { value: true },
    requestUpgrade: () => {},
  }),
}))

// `nf-text` renders the real rich-text editor, a client-only component that
// registers Nuxt keyboard shortcuts on setup. Stubbing it by tag name does not
// reach it — `<client-only>` resolves the inner component itself — and letting
// it mount leaks an async teardown into whichever test runs next.
vi.mock('~/components/forms/heavy/RichTextAreaInput.client.vue', () => ({
  default: { name: 'RichTextAreaInput', template: '<div />' },
}))

const form = (overrides: Record<string, unknown> = {}) => ({
  language: 'he',
  presentation_style: 'classic',
  properties: [],
  workspace: { max_file_size: 10 },
  ...overrides,
})

const mountPanel = (field: Record<string, unknown>, formOverrides = {}) => {
  const config = form(formOverrides)
  const subject = reactive(field)
  config.properties = [subject] as never

  return mount(FieldOptions, {
    props: { field: subject, form: config },
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        UIcon: true,
        UAlert: true,
        // A real <button>, so the tests can press the ones that add and remove
        // matrix axes rather than asserting against a stub tag.
        UButton: {
          props: ['label', 'ariaLabel'],
          template: '<button :aria-label="ariaLabel"><slot />{{ label }}</button>',
        },
        USwitch: {
          props: ['modelValue', 'disabled'],
          emits: ['update:modelValue'],
          template: '<button role="switch" :aria-checked="modelValue" :disabled="disabled" @click="$emit(\'update:modelValue\', !modelValue)" />',
        },
        UPopover: true,
        CountryFlag: true,
        PdfDisplayOptions: true,
        BlockMediaOptions: true,
        PaymentFieldOptions: true,
        ComputedFieldOptions: true,
        SelectOptionEditor: true,
        InputMaskOptions: true,
        ProTag: true,
        TrackClick: { template: '<span><slot /></span>' },
        MatrixInput: true,
        'date-input': true,
        'phone-input': true,
        'file-input': true,
        'rich-text-area-input': true,
        RichTextAreaInput: true,
        'select-input': true,
        'flat-select-input': true,
        OptionSelectorInput: true,
        HiddenRequiredDisabled: true,
      },
    },
  })
}

const groupIds = (wrapper: ReturnType<typeof mountPanel>) => (
  wrapper.findAll(GROUP).map(node => node.attributes('data-field-settings-group'))
)

/** The "n settings configured" pill on the collapsed Advanced group. */
const badge = (wrapper: ReturnType<typeof mountPanel>) => {
  const pill = wrapper.find('[data-field-settings-group="advanced"] span.rounded-full')
  return pill.exists() ? pill.text() : null
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  // Auto-imported composables the panel reaches for during setup. Stubbed to
  // their permissive answers so the structural assertions below are about the
  // panel, not about which plan the workspace happens to be on.
  vi.stubGlobal('useFeatureFlag', () => false)
  vi.stubGlobal('useClipboard', () => ({ copy: vi.fn() }))
})

describe('field settings panel structure', () => {
  it.each([
    ['text', { id: 'a', name: 'שם', type: 'text' }, ['general', 'field-identifier', 'field-ai-lock', 'type-text', 'display', 'advanced']],
    ['date', { id: 'a', name: 'תאריך', type: 'date' }, ['general', 'field-identifier', 'field-ai-lock', 'type-date', 'display', 'advanced']],
    ['number', { id: 'a', name: 'כמות', type: 'number' }, ['general', 'field-identifier', 'field-ai-lock', 'type-number', 'display', 'advanced']],
    ['scale', { id: 'a', name: 'סולם', type: 'scale' }, ['general', 'field-identifier', 'field-ai-lock', 'type-scale', 'display', 'advanced']],
    ['slider', { id: 'a', name: 'מחוון', type: 'slider' }, ['general', 'field-identifier', 'field-ai-lock', 'type-slider', 'display', 'advanced']],
    ['rating', { id: 'a', name: 'דירוג', type: 'rating' }, ['general', 'field-identifier', 'field-ai-lock', 'type-rating', 'display', 'advanced']],
    ['files', { id: 'a', name: 'קובץ', type: 'files' }, ['general', 'field-identifier', 'field-ai-lock', 'type-files', 'display', 'advanced']],
    ['checkbox', { id: 'a', name: 'סימון', type: 'checkbox' }, ['general', 'field-identifier', 'field-ai-lock', 'type-checkbox', 'display', 'advanced']],
    ['phone_number', { id: 'a', name: 'טלפון', type: 'phone_number' }, ['general', 'field-identifier', 'field-ai-lock', 'type-phone', 'display', 'advanced']],
    ['barcode', { id: 'a', name: 'ברקוד', type: 'barcode' }, ['general', 'field-identifier', 'field-ai-lock', 'type-barcode', 'display', 'advanced']],
  ])('lays %s out as General, ID, type, Display, Advanced — in that order', (_label, field, expected) => {
    expect(groupIds(mountPanel(field))).toEqual(expected)
  })

  it('gives a type with no settings of its own the same remaining groups', () => {
    // `email` and `rich_text` have nothing type-specific to show. They must not
    // grow an empty section, and they must not reorder the ones they do have.
    expect(groupIds(mountPanel({ id: 'a', name: 'אימייל', type: 'email' })))
      .toEqual(['general', 'field-identifier', 'field-ai-lock', 'display', 'advanced'])
  })

  it('drops Advanced entirely for a type with nothing to put in it', () => {
    // A signature has no prefill, no character cap and no generated id, so the
    // group would render as a chevron above an empty box. Its own group holds
    // the company-stamp setting.
    expect(groupIds(mountPanel({ id: 'a', name: 'חתימה', type: 'signature' })))
      .toEqual(['general', 'field-identifier', 'field-ai-lock', 'type-signature', 'display'])
  })

  it('surfaces the field ID with a copy affordance in the panel body', () => {
    // The group starts collapsed — its heading is what makes the ID findable,
    // without putting a copy box on every field for the majority who never
    // need one. Expanding is what reveals the value and the explanation.
    const wrapper = mountPanel({ id: 'field-uuid-123', name: 'שם', type: 'text' })
    const group = wrapper.find('[data-field-settings-group="field-identifier"]')

    expect(group.text()).toContain('editor.field_panel.field_identifier_integrations')
    expect(group.text()).not.toContain('editor.field_panel.field_identifier_help')

    expect(group.find('[data-testid="copy-content-value"]').text()).toContain('field-uuid-123')
    expect(group.find('[data-testid="copy-content-button"]').exists()).toBe(true)
  })

  it('sends the owner on to what the ID is actually for', () => {
    // Copying the ID answers "where is it" and nothing else. The conversation
    // behind this section asked the follow-up — what do I do with it — four
    // times in nine minutes, and the page that answers it sits under
    // Integrations, which nobody finds from inside a field's settings.
    const wrapper = mountPanel(
      { id: 'field-uuid-123', name: 'שם', type: 'text' },
      { slug: 'my-form' },
    )
    const link = wrapper.find('[data-testid="field-identifier-automation-link"]')

    expect(link.exists()).toBe(true)
    expect(link.text()).toContain('editor.field_panel.field_identifier_learn')
    // The reference is one section on a busy page; landing above it is the
    // same as not linking at all.
    expect(link.attributes('href')).toContain('/forms/my-form/show/integrations')
    expect(link.attributes('href')).toContain('#automation')
  })

  it('opens the reference in a new tab so unsaved editor work survives', () => {
    // The editor holds changes that are not committed until save. Losing a
    // half-built form to a help link would be a worse failure than the one
    // this link exists to fix.
    const wrapper = mountPanel(
      { id: 'field-uuid-123', name: 'שם', type: 'text' },
      { slug: 'my-form' },
    )

    expect(
      wrapper.find('[data-testid="field-identifier-automation-link"]').attributes('target'),
    ).toBe('_blank')
  })

  it('stays silent on a form that has no address yet', () => {
    // A form being built for the first time has no slug. Without this guard the
    // router throws `Missing required param "slug"` and takes the entire
    // settings panel down with it — verified by removing the guard, which fails
    // every structural test in this file, not just this one.
    const wrapper = mountPanel({ id: 'field-uuid-123', name: 'שם', type: 'text' })

    expect(wrapper.find('[data-testid="field-identifier-automation-link"]').exists()).toBe(false)
    // The ID itself is still worth showing — it is valid before the first save.
    expect(wrapper.find('[data-testid="copy-content-value"]').exists()).toBe(true)
  })

  it('offers a lock that keeps the AI assistant off a block', () => {
    // Written for the owner of a contract form who asked four times in one
    // message not to touch the terms, the privacy notice or the signature.
    // Asking was all they had; this is the setting that makes it stick.
    const wrapper = mountPanel({ id: 'a', name: 'אישור תנאי השירות', type: 'checkbox' })
    const group = wrapper.find('[data-field-settings-group="field-ai-lock"]')

    expect(group.exists()).toBe(true)
    expect(group.text()).toContain('editor.field_panel.ai_lock_title')
  })

  it('keeps Advanced collapsed until it is asked for', () => {
    const wrapper = mountPanel({ id: 'a', name: 'שם', type: 'text' })
    const body = wrapper.find('#field-settings-group-advanced')

    expect(body.exists()).toBe(true)
    expect(body.attributes('style')).toContain('display: none')
  })

  it('counts the settings hiding inside collapsed Advanced', () => {
    // A fresh text field carries `max_char_limit: 2000` straight from the block
    // registry. Counting it would put a "1" on every untouched field.
    const plain = mountPanel({ id: 'a', name: 'שם', type: 'text' })
    expect(badge(plain)).toBeNull()

    const configured = mountPanel({
      id: 'a', name: 'שם', type: 'text', prefill: 'דנה', max_char_limit: 40,
    })
    expect(badge(configured)).toBe('2')
  })
})

/**
 * The same panel for layout blocks (`nf-*`), which route to BlockOptions
 * instead of FieldOptions.
 */
const mountBlockPanel = (field: Record<string, unknown>) => {
  const config = form()
  const subject = reactive(field)
  config.properties = [subject] as never

  return mount(BlockOptions, {
    props: { field: subject, form: config },
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        UIcon: true,
        UAlert: true,
        UButton: true,
        PdfDisplayOptions: true,
        BlockMediaOptions: true,
        HiddenRequiredDisabled: true,
        CodeInput: true,
        'rich-text-area-input': true,
        RichTextAreaInput: true,
        'text-input': true,
      },
    },
  })
}

describe('locking a layout block against the AI', () => {
  // The lock's own help text names terms of service, privacy policy and
  // signature declaration as what it is for. All three are layout text blocks,
  // and for those the toggle was never rendered — it lived only in
  // FieldOptions, which layout blocks do not use. The feature served none of
  // its three stated cases, which is why the owner in the incident had to ask
  // the assistant in prose to leave the terms alone.
  it.each([
    ['nf-text', 'תנאי השירות', ['general', 'field-ai-lock', 'block-content']],
    ['nf-title', 'מדיניות פרטיות', ['general', 'field-ai-lock']],
    ['nf-image', 'לוגו', ['general', 'field-ai-lock', 'block-content']],
    ['nf-divider', 'קו מפריד', ['general', 'field-ai-lock']],
    ['nf-page-break', 'מעבר עמוד', ['general', 'field-ai-lock', 'block-content']],
  ])('offers the lock on %s, in the place input fields keep it', (type, name, expected) => {
    // Position matters as much as presence: FieldOptions puts the lock near the
    // top, and an author moving between a text field and a text block should
    // not have to hunt for it in a different part of the panel.
    const wrapper = mountBlockPanel({ id: 'a', name, type })

    expect(groupIds(wrapper)).toEqual(expected)
    expect(wrapper.find('[data-field-settings-group="field-ai-lock"]').text())
      .toContain('editor.field_panel.ai_lock_title')
  })

  it('writes the flag onto the block itself, which is what the editor reads', async () => {
    // `FormChatEditor` checks `ai_locked` on the block regardless of type, so
    // the toggle only has to land the flag in the same place.
    const block = reactive({ id: 'a', name: 'תנאי השירות', type: 'nf-text' })
    const wrapper = mountBlockPanel(block)
    const toggle = wrapper.findComponent({ name: 'ToggleSwitchInput' })

    expect(toggle.exists()).toBe(true)
    toggle.vm.$emit('update:modelValue', true)
    await nextTick()

    expect(block.ai_locked).toBe(true)
  })
})

describe('remember-on-device authoring', () => {
  const setting = '[data-setting="remember_on_device"]'

  it.each(['text', 'email', 'phone_number'])('offers browser saving beside prefill for %s fields', async (type) => {
    const field = reactive({ id: 'contact', name: 'פרטי קשר', type })
    const wrapper = mountPanel(field)
    const advanced = wrapper.find('[data-field-settings-group="advanced"]')
    expect(advanced.find(setting).exists()).toBe(true)
    expect(field).not.toHaveProperty('remember_on_device')
    expect(badge(wrapper)).toBeNull()

    await advanced.find('button[aria-expanded]').trigger('click')
    const toggle = advanced.find(`${setting} button[role="switch"]`)
    expect(toggle.attributes('aria-label')).toBe('editor.field_options.remember_on_device')
    expect(advanced.find(setting).text()).toContain('editor.field_options.remember_on_device_help')
    expect(toggle.attributes('aria-checked')).toBe('false')
    await toggle.trigger('click')
    expect(field.remember_on_device).toBe(true)
    expect(badge(wrapper)).toBe('1')
    await toggle.trigger('click')
    expect(field.remember_on_device).toBe(false)
    expect(badge(wrapper)).toBeNull()
    wrapper.unmount()
  })

  it('words the setting as remembering a choice on a single-choice field', async () => {
    const field = reactive({
      id: 'reporter', name: 'מדווח ע"י', type: 'select',
      select: { options: [{ id: 'a', name: 'דנה לוי' }] },
    })
    const wrapper = mountPanel(field)
    const advanced = wrapper.find('[data-field-settings-group="advanced"]')
    await advanced.find('button[aria-expanded]').trigger('click')
    const toggle = advanced.find(`${setting} button[role="switch"]`)
    expect(toggle.attributes('aria-label')).toBe('editor.field_options.remember_choice_on_device')
    expect(advanced.find(setting).text()).toContain('editor.field_options.remember_choice_on_device_help')
    await toggle.trigger('click')
    expect(field.remember_on_device).toBe(true)
    field.type = 'multi_select'
    await nextTick()
    expect(field.remember_on_device).toBe(false)
    expect(wrapper.find(setting).exists()).toBe(false)
    wrapper.unmount()
  })

  it.each([
    { type: 'number' },
    { type: 'multi_select' },
    { type: 'signature' },
    { type: 'text', multi_lines: true },
    { type: 'text', secret_input: true },
    { type: 'text', generates_uuid: true },
    { type: 'text', generates_auto_increment_id: true },
    { type: 'email', hidden: true },
    { type: 'phone_number', disabled: true },
    { type: 'text', pdf_display_mode: 'pdf_only' },
  ])('does not offer saving or add a default to incompatible fields: %j', (settings) => {
    const field = reactive({ id: 'contact', name: 'פרטי קשר', ...settings })
    const wrapper = mountPanel(field)
    expect(wrapper.find(setting).exists()).toBe(false)
    expect(field).not.toHaveProperty('remember_on_device')
    wrapper.unmount()
  })

  it.each([
    ['type', 'number'],
    ['multi_lines', true],
    ['secret_input', true],
    ['generates_uuid', true],
    ['generates_auto_increment_id', true],
    ['hidden', true],
    ['disabled', true],
    ['pdf_display_mode', 'pdf_only'],
  ])('clears an enabled setting when %s becomes incompatible', async (key, value) => {
    const field = reactive<Record<string, unknown>>({
      id: 'contact', name: 'פרטי קשר', type: 'text', remember_on_device: true,
    })
    const wrapper = mountPanel(field)
    expect(wrapper.find(setting).exists()).toBe(true)
    const original = field[key]
    field[key] = value
    await nextTick()
    expect(field.remember_on_device).toBe(false)
    expect(wrapper.find(setting).exists()).toBe(false)
    field[key] = original
    await nextTick()
    expect(field.remember_on_device).toBe(false)
    wrapper.unmount()
  })

  it('preserves a saved choice on mount and clears stale incompatible choices', async () => {
    const valid = reactive({ id: 'contact', name: 'שם', type: 'text', remember_on_device: true })
    const wrapper = mountPanel(valid)
    expect(valid.remember_on_device).toBe(true)
    await wrapper.setProps({
      field: reactive({ id: 'hidden', name: 'מוסתר', type: 'text', hidden: true, remember_on_device: true }),
    })
    expect(wrapper.props('field').remember_on_device).toBe(false)
    wrapper.unmount()
  })

  it('does not offer saving for a field outside the top-level form properties', async () => {
    const wrapper = mountPanel({ id: 'child', name: 'שם', type: 'text' })
    await wrapper.setProps({ form: form({ properties: [{
      id: 'group', name: 'משתתפים', type: 'repeater',
      repeater: { fields: [wrapper.props('field')] },
    }] }) })
    expect(wrapper.find(setting).exists()).toBe(false)
    expect(wrapper.props('field')).not.toHaveProperty('remember_on_device')
    wrapper.unmount()
  })
})

describe('settings that used to have no control at all', () => {
  it('offers the "other" option outside the paid rich option editor', () => {
    // The renderer reads `allow_other` unconditionally, but the only switch for
    // it lived in an editor behind both a feature flag and a plan gate.
    const wrapper = mountPanel({
      id: 'a', name: 'בחירה', type: 'select', select: { options: [{ id: '1', name: 'א' }] },
    })

    expect(wrapper.find('[data-setting="allow_other"]').exists()).toBe(true)
  })

  it('offers numeric bounds on a number field', () => {
    const wrapper = mountPanel({ id: 'a', name: 'כמות', type: 'number' })
    const group = wrapper.find('[data-field-settings-group="type-number"]')

    expect(group.find('input[name="min_value"]').exists()).toBe(true)
    expect(group.find('input[name="max_value"]').exists()).toBe(true)
  })

  it.each([
    ['scale', 'type-scale'],
    ['slider', 'type-slider'],
  ])('offers endpoint captions on a %s, which is what makes it a Likert question', (type, group) => {
    const wrapper = mountPanel({ id: 'a', name: 'שדה', type })
    const section = wrapper.find(`[data-field-settings-group="${group}"]`)

    expect(section.find('input[name="min_label"]').exists()).toBe(true)
    expect(section.find('input[name="max_label"]').exists()).toBe(true)
  })

  it('warns when only one end is captioned', () => {
    // A lone caption reads as a label for the whole question rather than for
    // the end it sits under, so the respondent still cannot tell the ends apart.
    const wrapper = mountPanel({
      id: 'a', name: 'סולם', type: 'scale',
      scale_min_value: 1, scale_max_value: 5, scale_step_value: 1,
      min_label: 'גרוע',
    })

    expect(wrapper.text()).toContain('editor.field_options.endpoint_labels.lopsided')
  })

  it('gives the phone field a section of its own instead of burying it', () => {
    const wrapper = mountPanel({ id: 'a', name: 'טלפון', type: 'phone_number' })

    expect(wrapper.find('[data-field-settings-group="type-phone"] [data-setting="use_simple_text_input"]').exists()).toBe(true)
  })
})

describe('controls that moved into shared rows', () => {
  // Scale/slider bounds and multi-select counts were three and two loose
  // inputs; they are now one row each. These pin that the inputs still exist
  // under the same names, so a saved field keeps loading into the same keys.
  it.each([
    ['scale', 'type-scale', ['scale_min_value', 'scale_max_value', 'scale_step_value']],
    ['slider', 'type-slider', ['slider_min_value', 'slider_max_value', 'slider_step_value']],
  ])('keeps the %s bounds addressable', (type, group, names) => {
    const wrapper = mountPanel({ id: 'a', name: 'שדה', type })

    names.forEach((name) => {
      expect(
        wrapper.find(`[data-field-settings-group="${group}"] input[name="${name}"]`).exists(),
        `${name} is missing`,
      ).toBe(true)
    })
  })

  it('keeps the multi-select selection counts addressable', () => {
    const wrapper = mountPanel({
      id: 'a', name: 'בחירה', type: 'multi_select',
      multi_select: { options: [{ id: '1', name: 'א' }] },
    })

    expect(wrapper.find('input[name="min_selection"]').exists()).toBe(true)
    expect(wrapper.find('input[name="max_selection"]').exists()).toBe(true)
  })

  it('offers the selection counts only where more than one pick is possible', () => {
    const wrapper = mountPanel({
      id: 'a', name: 'בחירה', type: 'select',
      select: { options: [{ id: '1', name: 'א' }] },
    })

    expect(wrapper.find('input[name="min_selection"]').exists()).toBe(false)
  })
})

describe('matrix rows and columns', () => {
  it('writes edits onto the field itself', async () => {
    // The panel used to hold a shallow copy and emit a replacement the parent
    // applied with `field = $event` — a write to a prop, which Vue refuses.
    const field = reactive({ id: 'a', name: 'מטריצה', type: 'matrix', rows: [], columns: [] })
    const wrapper = mountPanel(field)

    const addRow = wrapper.findAll('button').find(node => node.text().includes('matrix_add_row'))
    expect(addRow).toBeDefined()
    await addRow!.trigger('click')

    expect(field.rows).toHaveLength(1)
  })

  it('rebuilds the answer map so it never keys a row that is gone', async () => {
    // `selection_data` is keyed by row label. It was assigned to the discarded
    // copy, so it never reached the saved field at all.
    const field = reactive({
      id: 'a', name: 'מטריצה', type: 'matrix',
      rows: ['ראשונה'], columns: ['כן'], selection_data: { 'ראשונה': '' },
    })
    const wrapper = mountPanel(field)

    const remove = wrapper.find('[data-field-settings-group="type-matrix"] button[aria-label]')
    await remove.trigger('click')

    expect(field.rows).toHaveLength(0)
    expect(field.selection_data).toEqual({})
  })

  it('says so when an axis is empty, which renders an empty box on the form', () => {
    const wrapper = mountPanel({ id: 'a', name: 'מטריצה', type: 'matrix', rows: [], columns: [] })

    expect(wrapper.text()).toContain('editor.field_options.matrix_no_rows')
  })

  it('does not seed matrix axes onto every other field type', () => {
    // The matrix panel's `v-if` sits on its own root element, so its setup runs
    // for whatever field is selected. Unguarded, it put empty `rows`/`columns`
    // onto every text, date and select field the author so much as clicked, and
    // the editor autosaved them.
    const field = reactive({ id: 'a', name: 'שם', type: 'text' })
    mountPanel(field)

    expect(field).not.toHaveProperty('rows')
    expect(field).not.toHaveProperty('columns')
  })
})

describe('opening a field never rewrites what it already had', () => {
  it('leaves a long but valid scale exactly as it was published', async () => {
    // A 0–100 step-1 scale is valid, merely long. Widening its step on mount
    // rewrote the live form to 0, 6, 12 … and stranded every answer in between
    // — and the editor autosaves, so clicking the field was enough to ship it.
    const field = reactive({
      id: 'a', name: 'סולם', type: 'scale',
      scale_min_value: 0, scale_max_value: 100, scale_step_value: 1,
    })
    mountPanel(field)
    await nextTick()

    expect(field.scale_step_value).toBe(1)
    expect(field.scale_max_value).toBe(100)
  })

  it('survives a click into a box and straight back out again', async () => {
    // `blur` is focus loss, not an edit. Gating the repair on it alone meant
    // clicking into "min" to read the value and clicking away rewrote the step.
    const field = reactive({
      id: 'a', name: 'סולם', type: 'scale',
      scale_min_value: 0, scale_max_value: 100, scale_step_value: 1,
    })
    const wrapper = mountPanel(field)

    await wrapper.find('input[name="scale_min_value"]').trigger('blur')

    expect(field.scale_step_value).toBe(1)
    expect(field.scale_max_value).toBe(100)
  })

  it('still widens the step once the author edits the range themselves', async () => {
    const field = reactive({
      id: 'a', name: 'סולם', type: 'scale',
      scale_min_value: 0, scale_max_value: 10, scale_step_value: 1,
    })
    const wrapper = mountPanel(field)

    const max = wrapper.find('input[name="scale_max_value"]')
    await max.setValue('100')
    await max.trigger('blur')

    expect(field.scale_step_value).toBeGreaterThan(1)
  })

  it('leaves a slider that starts at zero alone', async () => {
    // `0` is both a valid lower bound and the default one, but it is falsy, so
    // the old guard treated every zero-based slider as unconfigured and reset
    // all three bounds — turning a 0–1000 step-10 slider into 0–50 step-1.
    const field = reactive({
      id: 'a', name: 'מחוון', type: 'slider',
      slider_min_value: 0, slider_max_value: 1000, slider_step_value: 10,
    })
    mountPanel(field)
    await nextTick()

    expect(field.slider_max_value).toBe(1000)
    expect(field.slider_step_value).toBe(10)
  })

  it('still seeds a scale that has no bounds at all', async () => {
    const field = reactive({ id: 'a', name: 'סולם', type: 'scale' })
    mountPanel(field)
    await nextTick()

    expect(Number(field.scale_min_value)).toBe(1)
    expect(Number(field.scale_max_value)).toBe(5)
  })

  it('repairs a scale that the renderer genuinely cannot draw', async () => {
    const field = reactive({
      id: 'a', name: 'סולם', type: 'scale',
      scale_min_value: 5, scale_max_value: 1, scale_step_value: 0,
    })
    mountPanel(field)
    await nextTick()

    expect(Number(field.scale_step_value)).toBeGreaterThan(0)
    expect(Number(field.scale_max_value)).toBeGreaterThan(Number(field.scale_min_value))
  })
})

describe('focused-mode checkbox style', () => {
  it('writes the flags the renderer actually reads', async () => {
    // BlockRenderer picks the component from `use_focused_toggle` /
    // `use_toggle_switch`; `focused_checkbox_style` alone changes nothing.
    const field = reactive({
      id: 'a', name: 'סימון', type: 'checkbox', focused_checkbox_style: 'focused_toggle',
    })
    const wrapper = mountPanel(field, { presentation_style: 'focused' })

    const selector = wrapper.findComponent({ name: 'flat-select-input' })
    expect(selector.exists()).toBe(true)

    selector.vm.$emit('update:model-value', 'toggle_switch')
    await nextTick()

    expect(field.use_toggle_switch).toBe(true)
    expect(field.use_focused_toggle).toBe(false)
  })
})

describe('values the panel used to let through', () => {
  it('clamps a rating well below the point where stars stop fitting', async () => {
    const field = reactive({ id: 'a', name: 'דירוג', type: 'rating', rating_max_value: 5 })
    const wrapper = mountPanel(field)
    const input = wrapper.find('input[name="rating_max_value"]')

    await input.setValue('500')
    await input.trigger('blur')

    expect(field.rating_max_value).toBe(10)
  })

  it('refuses an upload cap above what the workspace allows', async () => {
    const field = reactive({ id: 'a', name: 'קובץ', type: 'files', max_file_size: 5 })
    const wrapper = mountPanel(field)
    const input = wrapper.find('input[name="max_file_size"]')

    await input.setValue('4000')
    await input.trigger('blur')

    expect(field.max_file_size).toBe(10)
  })

  it('repairs a scale step that would never terminate', async () => {
    const field = reactive({
      id: 'a', name: 'סולם', type: 'scale',
      scale_min_value: 1, scale_max_value: 5, scale_step_value: 1,
    })
    const wrapper = mountPanel(field)
    const step = wrapper.find('input[name="scale_step_value"]')

    await step.setValue('-1')
    await step.trigger('blur')

    expect(field.scale_step_value).toBeGreaterThan(0)
  })

  it('repairs a scale whose maximum sits below its minimum', async () => {
    const field = reactive({
      id: 'a', name: 'סולם', type: 'scale',
      scale_min_value: 1, scale_max_value: 5, scale_step_value: 1,
    })
    const wrapper = mountPanel(field)
    const max = wrapper.find('input[name="scale_max_value"]')

    await max.setValue('-3')
    await max.trigger('blur')

    expect(Number(field.scale_max_value)).toBeGreaterThan(Number(field.scale_min_value))
  })

  it('names the contradiction when a selection floor sits above its ceiling', async () => {
    const field = reactive({
      id: 'a', name: 'בחירה', type: 'multi_select',
      multi_select: { options: [{ id: '1', name: 'א' }, { id: '2', name: 'ב' }] },
      min_selection: 2, max_selection: 1,
    })
    const wrapper = mountPanel(field)

    expect(wrapper.text()).toContain('editor.field_options.selection_inverted')
  })

  it('warns when two options share a label, which merges them in the results', () => {
    const wrapper = mountPanel({
      id: 'a', name: 'בחירה', type: 'select',
      select: { options: [{ id: '1', name: 'כן' }, { id: '2', name: 'כן' }] },
    })

    expect(wrapper.text()).toContain('editor.field_options.duplicate_option_warning:כן')
  })

  it('warns when a barcode field has no decoder to scan with', () => {
    const wrapper = mountPanel({ id: 'a', name: 'ברקוד', type: 'barcode', decoders: [] })

    expect(wrapper.text()).toContain('editor.field_options.decoders_empty_warning')
  })
})

describe('the panel never writes a value the field did not ask for', () => {
  it('leaves a freshly opened field free of a stray state key', () => {
    // `HiddenRequiredDisabled` renders a single form input that declares `form`
    // itself. Passing the field down as `form` made the control persist its own
    // `field_state` key onto every block it was opened on.
    const field = reactive({ id: 'a', name: 'שם', type: 'text' })
    mountPanel(field)

    expect(field).not.toHaveProperty('field_state')
  })
})
