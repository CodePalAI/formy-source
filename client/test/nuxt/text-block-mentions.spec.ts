// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, createSSRApp, nextTick, reactive, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'
import TextBlock from '~/components/forms/core/TextBlock.vue'
import ComputedFieldOptions from '~/components/open/forms/fields/components/ComputedFieldOptions.vue'
import FormPropertyLogicRule from '~/lib/forms/FormPropertyLogicRule.js'

vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))

/**
 * A text block inside the form reads answers back to the respondent. The
 * editor's summary line ("שהיתם אצלנו …") and the score-band conclusions
 * ("… הניקוד שלך: …") are built on exactly this, and a mention that never
 * resolves shows the respondent the field's *name* where their result belongs.
 */
const fields = [
  { id: 'a', name: 'ציון א', type: 'number' },
  { id: 'b', name: 'ציון ב', type: 'number' },
  { id: 'total', name: 'סך הניקוד', type: 'computed', formula: '{a} + {b}' },
  { id: 'name', name: 'שם', type: 'text' },
]

const mention = (id: string, name: string, fallback = '') => (
  `<span mention="true" mention-field-id="${id}" mention-field-name="${name}"`
  + ` mention-fallback="${fallback}" contenteditable="false" class="mention-item">${name}</span>`
)

const textBlock = (content: string) => ({ id: 'line', type: 'nf-text', name: 'שורה', content })

function renderBlock(
  block: Record<string, unknown>,
  answers: Record<string, unknown>,
  computedValues: Record<string, unknown> = {},
  extraFields: Record<string, unknown>[] = [],
) {
  const form = reactive({ ...answers })
  const values = ref(computedValues)
  const formManager = {
    form,
    config: ref({ slug: 'mentions-in-text-blocks', properties: [...fields, ...extraFields, block] }),
    displayData: computed(() => ({ ...form, ...values.value })),
    darkMode: ref(false),
    strategy: ref({}),
  }

  return {
    form,
    values,
    wrapper: mount(BlockRenderer, { props: { block, formManager }, global: { stubs: { UIcon: true, USkeleton: true } } }),
  }
}

const text = (wrapper: ReturnType<typeof mount>) => wrapper.find('.nf-text').text().replace(/\s+/g, ' ').trim()

describe('mentions in an in-form text block', () => {
  it("reads the computed total into a score band's conclusion", async () => {
    const block = textBlock(`<p>התוצאה שלך בטווח 7–13. הניקוד שלך: ${mention('total', 'סך הניקוד')}</p>`)
    const { wrapper } = renderBlock(block, { a: 4, b: 5 }, { total: 9 })
    await nextTick()

    expect(text(wrapper)).toBe('התוצאה שלך בטווח 7–13. הניקוד שלך: 9')
    expect(text(wrapper)).not.toContain('סך הניקוד')
  })

  it('follows the answers as the respondent changes them', async () => {
    const block = textBlock(`<p>ציון א שהזנתם: ${mention('a', 'ציון א')}; סך הכול ${mention('total', 'סך הניקוד')}</p>`)
    const { wrapper, form, values } = renderBlock(block, { a: 4, b: 5 }, { total: 9 })
    await nextTick()
    expect(text(wrapper)).toBe('ציון א שהזנתם: 4; סך הכול 9')

    form.a = 10
    values.value = { total: 15 }
    await nextTick()

    expect(text(wrapper)).toBe('ציון א שהזנתם: 10; סך הכול 15')
  })

  it('shows the fallback while a field is empty, and never the field name', async () => {
    const block = textBlock(`<p>א: ${mention('a', 'ציון א', 'טרם הוזן')} ב: ${mention('b', 'ציון ב')}.</p>`)
    const { wrapper } = renderBlock(block, {})
    await nextTick()

    expect(text(wrapper)).toBe('א: טרם הוזן ב: .')
  })

  it('writes an answer into the page as text', async () => {
    const block = textBlock(`<p>שלום ${mention('name', 'שם')}</p>`)
    const { wrapper } = renderBlock(block, { name: '<img src=x onerror="window.__pwned = true">' })
    await nextTick()

    expect(wrapper.find('.nf-text img').exists()).toBe(false)
    expect(text(wrapper)).toBe('שלום <img src=x onerror="window.__pwned = true">')
  })

  it('writes a url or email answer as text, never as a link', async () => {
    const linkFields = [
      { id: 'site', name: 'אתר', type: 'url' },
      { id: 'mail', name: 'אימייל', type: 'email' },
    ]
    const block = textBlock(`<p>אתר: ${mention('site', 'אתר')} אימייל: ${mention('mail', 'אימייל')}</p>`)
    const { wrapper } = renderBlock(block, { site: 'javascript:alert(1)', mail: 'javascript:alert(1)' }, {}, linkFields)
    await nextTick()

    expect(wrapper.find('.nf-text a').exists()).toBe(false)
    expect(text(wrapper)).toBe('אתר: javascript:alert(1) אימייל: javascript:alert(1)')
  })
})

describe('a text block rendered on the server', () => {
  const props = {
    content: `<p>ציון א שהזנתם: ${mention('a', 'ציון א', 'טרם הוזן')}</p>`,
    mentionsAllowed: true,
    form: { slug: 'mentions-ssr', properties: fields },
    formData: { a: 4 },
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends the fallback, then hydrates without a mismatch and shows the answer', async () => {
    const html = await renderToString(createSSRApp(TextBlock, props))
    expect(html).toContain('טרם הוזן')
    expect(html).not.toContain('>ציון א</span>')

    const container = document.createElement('div')
    container.innerHTML = html
    document.body.appendChild(container)
    const warnings = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]

    const app = createSSRApp(TextBlock, props)
    app.mount(container)
    await nextTick()

    const mismatches = warnings.flatMap(spy => spy.mock.calls).filter(call => String(call[0]).includes('Hydration'))
    expect(mismatches).toEqual([])
    expect(container.textContent?.replace(/\s+/g, ' ').trim()).toBe('ציון א שהזנתם: 4')

    app.unmount()
    container.remove()
  })
})

describe("the computed field's summary line", () => {
  const addSummaryLine = (field: Record<string, unknown>) => {
    let properties: Record<string, unknown>[] = [field]
    const methods = (ComputedFieldOptions as { methods: Record<string, (...args: unknown[]) => unknown> }).methods
    methods.addSummaryLine.call({
      field,
      summaryLineAdded: false,
      summaryBlockId: `${field.id}-summary`,
      $t: (key: string) => (key.endsWith('.summary_sentence') ? 'שהיתם אצלנו' : key),
      escapeAttribute: methods.escapeAttribute,
      escapeText: methods.escapeText,
      workingFormStore: {
        content: { properties },
        setProperties: (next: Record<string, unknown>[]) => { properties = next },
      },
    })
    return properties.find(property => property.id === `${field.id}-summary`) as Record<string, unknown>
  }

  it('saves: its condition carries the value the API requires', () => {
    const block = addSummaryLine(fields[2])

    expect(new FormPropertyLogicRule(block).isValid()).toBe(true)
  })

  it("shows the respondent the field's value", async () => {
    const block = addSummaryLine(fields[2])
    const { wrapper } = renderBlock(block, { a: 4, b: 5 }, { total: 9 })
    await nextTick()

    expect(text(wrapper)).toBe('שהיתם אצלנו 9')
  })
})
