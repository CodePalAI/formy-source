// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { mount } from '@vue/test-utils'
import blocksTypes from '../../data/blocks_types.json'

/**
 * Mounts every input component a public form can put in front of a respondent.
 *
 * `phone-input-renders.spec.ts` exists because one `<script setup>` line took
 * every public form with a phone field to HTTP 500, and nothing in the
 * repository had ever rendered that component. It fixed the instance. This
 * fixes the class: `BlockRenderer` can reach twenty-odd input components, and
 * before this file only three of them were ever mounted anywhere.
 *
 * What it asserts is deliberately thin — that the component renders, at every
 * size and theme the form designer can select. That is the property the outage
 * violated, it is cheap to hold, and it is the one thing no amount of testing
 * the surrounding helpers can establish. Behaviour belongs in the focused
 * specs beside this one.
 *
 * The component list is checked against `blocks_types.json`, so a new block
 * type cannot be added without either being covered here or failing the last
 * test in this file.
 */

const stubs = {
  InputWrapper: { template: '<div class="input-wrapper-stub"><slot name="label" /><slot /><slot name="bottom_after_help" /></div>' },
  VSelect: { template: '<div class="v-select-stub" />' },
  CountryFlag: { template: '<span />' },
  USkeleton: { template: '<div />' },
  UIcon: { template: '<span />' },
  UButton: { template: '<button><slot /></button>' },
  UPopover: { template: '<div><slot /></div>' },
  UTooltip: { template: '<div><slot /></div>' },
  Loader: { template: '<span />' },
  ClientOnly: { template: '<div><slot /></div>' },
  // jsdom has no canvas, so the real pad throws inside its own resize handler
  // before this file's assertion runs. Stubbing the third-party widget leaves
  // every line of SignatureInput itself under test, which is the point.
  VueSignaturePad: { template: '<div class="signature-pad-stub" />' },
}

const mocks = { $t: (key: string) => key }

// Two of these components import `useI18n` from `vue-i18n` directly rather
// than relying on the Nuxt auto-import, and `mount()` gives them no app with
// the plugin installed. That is a property of the harness, not of the
// component, so it is stubbed rather than worked around in the source.
const i18nStub = () => ({
  t: (key: string) => key,
  locale: ref('he'),
  locales: ref(['he']),
})
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// `ImageInput` reads the app store through a Nuxt auto-import, which unimport
// does not register for a bare `mount()`. The store's real behaviour is not
// what this file is about.
vi.stubGlobal('useAppStore', () => ({
  featureBaseButtonVisible: ref(true),
  hideFeatureBaseButton: vi.fn(),
  showFeatureBaseButton: vi.fn(),
}))

const SIZES = ['xs', 'sm', 'md', 'lg'] as const
const THEMES = ['default', 'simple', 'notion', 'minimal', 'transparent'] as const

/**
 * Every entry maps a `BlockRenderer` component name to a loader and the props
 * that component needs beyond the shared ones. The names and the branching
 * that selects them are mirrored from `BlockRenderer.vue`'s `componentInfo`.
 */
const CASES: Array<{
  name: string
  blockTypes: string[]
  load: () => Promise<{ default: unknown }>
  props?: Record<string, unknown>
}> = [
  { name: 'TextInput', blockTypes: ['text', 'number', 'url', 'email', 'password', 'phone_number', 'computed'], load: () => import('../../components/forms/core/TextInput.vue') },
  { name: 'TextAreaInput', blockTypes: ['text'], load: () => import('../../components/forms/core/TextAreaInput.vue') },
  { name: 'CheckboxInput', blockTypes: ['checkbox'], load: () => import('../../components/forms/core/CheckboxInput.vue') },
  { name: 'ToggleSwitchInput', blockTypes: ['checkbox', 'toggle_switch'], load: () => import('../../components/forms/core/ToggleSwitchInput.vue') },
  { name: 'FocusedToggleInput', blockTypes: ['checkbox'], load: () => import('../../components/forms/core/FocusedToggleInput.vue') },
  {
    name: 'SelectInput',
    blockTypes: ['select', 'multi_select', 'radio'],
    load: () => import('../../components/forms/core/SelectInput.vue'),
    props: { options: [{ id: 'a', name: 'אפשרות א' }, { id: 'b', name: 'אפשרות ב' }] },
  },
  {
    name: 'FlatSelectInput',
    blockTypes: ['select', 'multi_select'],
    load: () => import('../../components/forms/core/FlatSelectInput.vue'),
    props: { options: [{ id: 'a', name: 'אפשרות א' }, { id: 'b', name: 'אפשרות ב' }] },
  },
  {
    name: 'FocusedSelectorInput',
    blockTypes: ['select', 'multi_select'],
    load: () => import('../../components/forms/core/FocusedSelectorInput.vue'),
    props: { options: [{ id: 'a', name: 'אפשרות א' }, { id: 'b', name: 'אפשרות ב' }] },
  },
  { name: 'ScaleInput', blockTypes: ['scale'], load: () => import('../../components/forms/core/ScaleInput.vue') },
  { name: 'SliderInput', blockTypes: ['slider'], load: () => import('../../components/forms/core/SliderInput.vue') },
  { name: 'ColorInput', blockTypes: [], load: () => import('../../components/forms/core/ColorInput.vue') },
  { name: 'PhoneInput', blockTypes: ['phone_number'], load: () => import('../../components/forms/heavy/PhoneInput.vue') },
  { name: 'DateInput', blockTypes: ['date'], load: () => import('../../components/forms/heavy/DateInput.vue') },
  { name: 'RatingInput', blockTypes: ['rating'], load: () => import('../../components/forms/heavy/RatingInput.vue') },
  {
    name: 'MatrixInput',
    blockTypes: ['matrix'],
    load: () => import('../../components/forms/heavy/MatrixInput.vue'),
    props: { rows: ['שורה א', 'שורה ב'], columns: ['עמודה א', 'עמודה ב'] },
  },
  { name: 'FileInput', blockTypes: ['files', 'url'], load: () => import('../../components/forms/heavy/FileInput.vue') },
  { name: 'ImageInput', blockTypes: [], load: () => import('../../components/forms/heavy/ImageInput.vue') },
  { name: 'BarcodeInput', blockTypes: ['barcode', 'qrcode'], load: () => import('../../components/forms/heavy/BarcodeInput.vue') },
  // "חתימה וחותמת" adds a signature field with the company stamp required.
  { name: 'SignatureInput', blockTypes: ['signature', 'signature_stamp'], load: () => import('../../components/forms/heavy/SignatureInput.vue') },
  { name: 'MaskInput', blockTypes: ['text'], load: () => import('../../components/forms/heavy/MaskInput.vue') },
  { name: 'AudioInput', blockTypes: ['nf-audio'], load: () => import('../../components/forms/heavy/AudioInput.vue') },
  {
    name: 'RepeaterInput',
    blockTypes: ['repeater'],
    load: () => import('../../components/forms/heavy/RepeaterInput.vue'),
    // A group renders its inner fields once per entry, so this case mounts a
    // select and a number child too — the widest inner shape the field can
    // take at every size and theme.
    props: {
      field: {
        id: 'field',
        name: 'סעיפים תקציביים',
        type: 'repeater',
        min_entries: 1,
        max_entries: 5,
        repeater: {
          fields: [
            { id: 'category', name: 'סעיף תקציבי', type: 'select', select: { options: [{ name: 'א' }, { name: 'ב' }] } },
            { id: 'amount', name: 'סכום', type: 'number' },
          ],
        },
      },
    },
  },
]

beforeEach(() => {
  setActivePinia(createPinia())
  // jsdom has no layout and no media queries; several of these components call
  // both from lifecycle hooks, where a throw becomes an unhandled rejection
  // rather than a failing assertion.
  Element.prototype.scrollIntoView = vi.fn()
  if (!window.matchMedia) {
    // @ts-expect-error test shim
    window.matchMedia = () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })
  }
})

const mountCase = async (
  entry: (typeof CASES)[number],
  extra: Record<string, unknown> = {},
) => {
  const mod = await entry.load()
  return mount(mod.default as never, {
    props: { name: 'field', modelValue: null, ...(entry.props ?? {}), ...extra },
    global: {
      stubs,
      mocks,
      // `ImageInput` resolves the workspace through TanStack Query to show the
      // real upload cap. Without a client in context it throws in setup.
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
    },
  })
}

describe('every public-form input component renders', () => {
  it.each(CASES.map(c => [c.name, c] as const))('%s mounts', async (_name, entry) => {
    const wrapper = await mountCase(entry)
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  it.each(
    CASES.flatMap(c => SIZES.map(size => [`${c.name} @ ${size}`, c, size] as const)),
  )('%s mounts', async (_label, entry, size) => {
    const wrapper = await mountCase(entry, { size })
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  it.each(
    CASES.flatMap(c => THEMES.map(theme => [`${c.name} @ ${theme}`, c, theme] as const)),
  )('%s mounts', async (_label, entry, theme) => {
    const wrapper = await mountCase(entry, { theme })
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  // A required field in its error state is the state a respondent is most
  // likely to see, and the one that pulls in the error slots and classes.
  it.each(CASES.map(c => [c.name, c] as const))('%s mounts with an error', async (_name, entry) => {
    const wrapper = await mountCase(entry, { required: true, hasError: true })
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  it.each(CASES.map(c => [c.name, c] as const))('%s mounts disabled', async (_name, entry) => {
    const wrapper = await mountCase(entry, { disabled: true })
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })
})

describe('coverage', () => {
  /**
   * Block types that never reach an input component: they render inline in
   * `BlockRenderer`'s static branch, or are client-only third-party surfaces
   * (payment, rich text, code) whose mounting needs a live SDK.
   */
  const NOT_INPUT_COMPONENTS = new Set([
    'nf-text', 'nf-page-break', 'nf-divider', 'nf-image', 'nf-video', 'nf-code',
    'payment', 'rich_text', 'computed',
  ])

  it('covers every input block type the palette can add', () => {
    const covered = new Set(CASES.flatMap(c => c.blockTypes))
    const uncovered = Object.keys(blocksTypes as Record<string, unknown>)
      .filter(type => !NOT_INPUT_COMPONENTS.has(type))
      .filter(type => !covered.has(type))

    expect(uncovered).toEqual([])
  })
})
