// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref, shallowRef, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { translateHe as translate } from '../support/i18n'
import FormProgressbar from '../../components/open/forms/FormProgressbar.vue'

/**
 * The progress bar computed a percentage and then rendered it as nothing but a
 * coloured width: no `role`, no `aria-valuenow`, no accessible name, no text.
 * Six other progress bars in this codebase — billing, password strength, the
 * AI generation overlay, chat attachment upload — are all marked up correctly.
 * The one a respondent sees while filling in a form was the only one that was
 * not, which is the surface where it matters most.
 *
 * Focused mode already announces step changes through a live region in
 * `OpenFormFocused`, so the gap there was narrower: you were told when you
 * moved, but could never go back and *ask* where you were. Classic mode had
 * nothing at all, and classic is the default.
 *
 * The two modes measure different things, so `aria-valuetext` says different
 * things. Focused paginates — the fact you want is which question of how many.
 * Classic is one page — the fact you want is how many required questions are
 * still unanswered, because that, not the percentage, is what stands between
 * you and a successful submit.
 *
 * These tests interpolate the real `he.json` strings rather than a stub, so a
 * placeholder the component does not supply shows up as a literal `{completed}`
 * in the assertion instead of passing silently. vue-i18n does not raise on an
 * unmatched placeholder; it renders the braces to the user.
 */

function i18nStub() {
  return { locale: { __v_isRef: true, value: 'he' }, t: translate }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)

type ManagerOptions = {
  presentationStyle?: 'classic' | 'focused'
  properties?: Array<{ id: string, required?: boolean }>
  pageCount?: number
  currentPage?: number
  isSubmitted?: boolean
  data?: Record<string, unknown>
}

function createManager(options: ManagerOptions = {}) {
  const {
    presentationStyle = 'classic',
    properties = [{ id: 'a', required: true }, { id: 'b', required: true }],
    pageCount = 1,
    currentPage = 0,
    isSubmitted = false,
    data = {},
  } = options

  const formData = reactive({ ...data })
  const state = reactive({ currentPage, isSubmitted })

  return {
    formData,
    state,
    manager: {
      config: ref({
        show_progress_bar: true,
        presentation_style: presentationStyle,
        properties,
        color: '#000000',
      }),
      form: { data: () => formData },
      // shallowRef, matching useFormManager: a plain `ref` would unwrap the
      // nested pageCount ref and the component's `.pageCount.value` would
      // silently read undefined, testing a shape the app never produces.
      structure: shallowRef({ pageCount: ref(pageCount) }),
      state,
    },
  }
}

function mountBar(options: ManagerOptions = {}) {
  const { manager, formData, state } = createManager(options)
  const wrapper = mount(FormProgressbar, { props: { formManager: manager } })
  return { wrapper, formData, state }
}

function bar(wrapper: ReturnType<typeof mount>) {
  return wrapper.get('[role="progressbar"]')
}

describe('form progress is available to people who cannot see the bar', () => {
  it('exposes a progressbar role at all, which it previously did not', () => {
    const { wrapper } = mountBar()

    expect(wrapper.find('[role="progressbar"]').exists()).toBe(true)
  })

  it('names what it is measuring, so the value is not an orphan number', () => {
    const { wrapper } = mountBar()

    expect(bar(wrapper).attributes('aria-label')).toBe(translate('forms.progress.label'))
    expect(bar(wrapper).attributes('aria-label')).toBeTruthy()
  })

  it('bounds the value, so a screen reader can compute a percentage', () => {
    const { wrapper } = mountBar()

    expect(bar(wrapper).attributes('aria-valuemin')).toBe('0')
    expect(bar(wrapper).attributes('aria-valuemax')).toBe('100')
  })

  it('counts required questions in classic mode, not a bare percentage', async () => {
    const { wrapper, formData } = mountBar({
      properties: [
        { id: 'a', required: true },
        { id: 'b', required: true },
        { id: 'c', required: true },
        { id: 'd', required: false },
      ],
    })

    expect(bar(wrapper).attributes('aria-valuetext')).toBe(
      translate('forms.progress.required_answered', { completed: 0, total: 3 }),
    )

    formData.a = 'filled'
    formData.d = 'optional, so it must not move the count'
    await nextTick()

    expect(bar(wrapper).attributes('aria-valuetext')).toBe(
      translate('forms.progress.required_answered', { completed: 1, total: 3 }),
    )
  })

  it('leaves no unresolved placeholder in the sentence a respondent hears', () => {
    const { wrapper } = mountBar()
    const spoken = `${bar(wrapper).attributes('aria-label')} ${bar(wrapper).attributes('aria-valuetext')}`

    // vue-i18n renders an unmatched placeholder literally rather than raising,
    // so `{completed}` reaching a screen reader is a silent, shipped defect.
    expect(spoken).not.toMatch(/[{}]/)
  })

  it('reuses the step sentence in focused mode so the two accounts agree', async () => {
    const { wrapper, state } = mountBar({
      presentationStyle: 'focused',
      pageCount: 5,
      currentPage: 0,
    })

    expect(bar(wrapper).attributes('aria-valuetext')).toBe(
      translate('forms.focused_step_announcement', { current: 1, total: 5 }),
    )

    state.currentPage = 2
    await nextTick()

    expect(bar(wrapper).attributes('aria-valuetext')).toBe(
      translate('forms.focused_step_announcement', { current: 3, total: 5 }),
    )
  })

  it('reads as finished once submitted, even when it submitted early', async () => {
    // Deliberately not the last page. Conditional logic can end a form before
    // its final page, and `formProgress` already hard-returns 100 on submit —
    // so without the submitted branch the bar would announce "100" and read
    // out "question 2 of 4" at the same time. Parking on the last page would
    // hide the bug, because Math.min already lands on the right number there.
    const { wrapper, state } = mountBar({
      presentationStyle: 'focused',
      pageCount: 4,
      currentPage: 1,
    })

    state.isSubmitted = true
    await nextTick()

    expect(bar(wrapper).attributes('aria-valuenow')).toBe('100')
    expect(bar(wrapper).attributes('aria-valuetext')).toBe(
      translate('forms.focused_step_announcement', { current: 4, total: 4 }),
    )
  })

  it('never lets the announced value disagree with the drawn width', async () => {
    const { wrapper, formData } = mountBar({
      properties: [
        { id: 'a', required: true },
        { id: 'b', required: true },
        { id: 'c', required: true },
        { id: 'd', required: true },
      ],
    })

    const readBoth = () => ({
      announced: bar(wrapper).attributes('aria-valuenow'),
      drawn: (bar(wrapper).element.firstElementChild as HTMLElement).style.width,
    })

    for (const id of ['a', 'b', 'c', 'd']) {
      const { announced, drawn } = readBoth()
      expect(drawn).toBe(`${announced}%`)

      formData[id] = 'filled'
      await nextTick()
    }

    const final = readBoth()
    expect(final.announced).toBe('100')
    expect(final.drawn).toBe('100%')
  })

  it('stays hidden when a classic form has no required questions to count', () => {
    // A bar pinned at 100% from the first paint reads as broken, and a
    // progressbar reporting a meaningless 100 is worse for a screen reader
    // than no progressbar at all.
    const { wrapper } = mountBar({
      properties: [{ id: 'a', required: false }],
    })

    expect(wrapper.find('[role="progressbar"]').exists()).toBe(false)
  })
})

describe('a classic form that branches past a page', () => {
  it('reaches 100% once every question on the route is answered', async () => {
    const { useFormStructure } = await import('../../lib/forms/composables/useFormStructure.js')
    const properties = [
      { id: 'kind', name: 'kind', type: 'text', required: true },
      {
        id: 'b1', name: 'b1', type: 'nf-page-break',
        logic: {
          actions: ['skip-to-page'],
          skipTo: 'b2',
          conditions: {
            operatorIdentifier: 'and',
            children: [{
              identifier: 'kind',
              value: { property_meta: { id: 'kind', type: 'text' }, operator: 'equals', value: 'company' },
            }],
          },
        },
      },
      { id: 'id-number', name: 'id-number', type: 'text', required: true },
      { id: 'b2', name: 'b2', type: 'nf-page-break' },
      { id: 'company-number', name: 'company-number', type: 'text', required: true },
    ]
    const { manager, formData, state } = createManager({ properties })
    manager.structure = shallowRef(useFormStructure(
      manager.config,
      state,
      computed(() => ({ ...formData })),
      { getState: () => ({ hidden: false, hiddenIndicator: false }) },
    ))
    const wrapper = mount(FormProgressbar, { props: { formManager: manager } })

    formData.kind = 'company'
    formData['company-number'] = '51-123456-7'
    await nextTick()

    // The private-person page was jumped over: never shown, never enforced.
    expect(bar(wrapper).attributes('aria-valuenow')).toBe('100')
    expect(bar(wrapper).attributes('aria-valuetext')).toBe(
      translate('forms.progress.required_answered', { completed: 2, total: 2 }),
    )
  })
})
