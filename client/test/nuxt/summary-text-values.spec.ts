// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'

enableAutoUnmount(afterEach)
const summaryValuesMocks = vi.hoisted(() => ({
  fieldValues: vi.fn(),
  error: vi.fn(),
}))

vi.mock('~/composables/query/forms/useFormSummary', () => ({
  useFormSummary: () => ({ fieldValues: summaryValuesMocks.fieldValues }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: summaryValuesMocks.error }),
}))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import TextListSummary from '~/components/open/forms/components/summary/TextListSummary.vue'

type ValuesPage = {
  values: Array<{ value: string; submission_id: number; file_name?: string }>
  next_offset: number
  has_more: boolean
  total_count: number
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function field(value = 'First answer'): { id: string; type: string; carries_uploads?: boolean; data: ValuesPage } {
  return {
    id: 'answer',
    type: 'text',
    data: {
      values: [{ value, submission_id: 1 }],
      next_offset: 1,
      has_more: true,
      total_count: 2,
    },
  }
}

const lastPage = (value = 'Next answer'): ValuesPage => ({
  values: [{ value, submission_id: 2 }],
  next_offset: 2,
  has_more: false,
  total_count: 2,
})

function mountValues(initialField = field()) {
  const i18n = createI18n({ legacy: false, locale: 'he', messages: { he } })
  vi.stubGlobal('useI18n', () => i18n.global)
  vi.stubGlobal('useAlert', () => ({ error: summaryValuesMocks.error }))
  return shallowMount(TextListSummary, {
    attrs: { dir: 'rtl' },
    props: {
      field: initialField,
      form: { id: 42, workspace_id: 7, slug: 'summary-form' },
      filters: { status: 'completed' },
    },
    global: {
      plugins: [i18n],
      stubs: {
        UIcon: true,
        UDropdownMenu: { template: '<div />' },
        UButton: {
          props: ['loading'],
          emits: ['click'],
          template: '<button :disabled="loading" @click="$emit(\'click\')"><slot /></button>',
        },
      },
    },
  })
}

beforeEach(() => {
  summaryValuesMocks.fieldValues.mockReset().mockRejectedValue(new Error('Unexpected values request'))
  summaryValuesMocks.error.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('summary text values', () => {
  it.each(['files', 'url'])('shows the real upload name and a file-specific loading label for %s fields', (type) => {
    const storedName = 'דוח (סופי)_00000000-0000-4000-8000-000000000001.pdf'
    const url = `https://example.test/open/forms/42/submissions/file/${Buffer.from(storedName).toString('base64url')}?signature=example`
    const initial = field()
    const wrapper = mountValues({
      ...initial,
      type,
      carries_uploads: true,
      data: { ...initial.data, values: [{ value: url, file_name: storedName, submission_id: 1 }] },
    })

    expect(wrapper.get('a').text()).toBe('דוח (סופי).pdf')
    expect(wrapper.get('a').attributes('href')).toBe(url)
    expect(wrapper.get('button').text()).toBe('טעינת הקובץ הנוסף')
  })

  it('keeps plain URL answers and their response labels unchanged', () => {
    const initial = field('https://example.test')
    const wrapper = mountValues({ ...initial, type: 'url', carries_uploads: false })
    expect(wrapper.get('a').text()).toBe('https://example.test')
    expect(wrapper.get('a').attributes('href')).toBe('https://example.test')
    expect(wrapper.get('a').attributes('rel')).toBe('noopener noreferrer nofollow')
    expect(wrapper.get('button').text()).toBe('טעינת התגובה הנוספת')
  })

  it('links a bare host to the destination it shows', () => {
    const initial = field('www.example.com')
    const wrapper = mountValues({ ...initial, type: 'url', carries_uploads: false })
    expect(wrapper.get('a').attributes('href')).toBe('https://www.example.com')
    expect(wrapper.get('a').text()).toBe('https://www.example.com')
  })

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<p>fake</p>',
    'vbscript:msgbox(1)',
    'https://formy.co.il@evil.com',
    'example.com:8080/a',
  ])('shows a URL answer the email would not link as text: %j', (value) => {
    const initial = field(value)
    const wrapper = mountValues({ ...initial, type: 'url', carries_uploads: false })
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('[href]').exists()).toBe(false)
    expect(wrapper.get('span.break-words').text()).toBe(value.trim())
  })

  it('links an email answer to the address it shows', () => {
    const wrapper = mountValues({ ...field('dana+forms@example.com'), type: 'email' })
    expect(wrapper.get('a').attributes('href')).toBe('mailto:dana%2Bforms@example.com')
    expect(wrapper.get('a').text()).toBe('dana+forms@example.com')
  })

  it.each([
    'dana@example.com?cc=boss@example.com',
    'dana@example.com&body=fake',
    'dana@example.com\r\nBcc: x@evil.com',
    'javascript:alert(1)//@example.com',
    'not an address',
  ])('shows an email answer the email would not link as text: %j', (value) => {
    const wrapper = mountValues({ ...field(value), type: 'email' })
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('[href]').exists()).toBe(false)
    expect(wrapper.get('span.break-words').text()).toBe(value)
  })

  it('preserves readable filenames from legacy unencoded URLs', () => {
    const initial = field('https://example.test/legacy_00000000-0000-4000-8000-000000000001.pdf?signature=example')
    const wrapper = mountValues({ ...initial, type: 'files' })
    expect(wrapper.get('a').text()).toBe('legacy.pdf')
  })

  it.each(['An English answer.', 'תשובה בעברית.'])('lets each answer resolve its own direction: %s', (value) => {
    const wrapper = mountValues(field(value))
    const answer = wrapper.get('span.break-words')
    expect(answer.element.closest('[dir="auto"]')?.textContent?.trim()).toBe(value)
  })

  it('appends the next page for the same result set', async () => {
    summaryValuesMocks.fieldValues.mockResolvedValueOnce(lastPage())
    const wrapper = mountValues()
    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(summaryValuesMocks.fieldValues).toHaveBeenCalledExactlyOnceWith(7, 42, 'answer', 1, { status: 'completed' })
    expect(wrapper.text()).toContain('First answer')
    expect(wrapper.text()).toContain('Next answer')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it.each(['data', 'filters', 'field', 'form'])('discards a delayed value page after the %s changes', async (change) => {
    const pending = deferred<ValuesPage>()
    summaryValuesMocks.fieldValues.mockReturnValueOnce(pending.promise)
    const initialField = field()
    const wrapper = mountValues(initialField)
    await wrapper.get('button').trigger('click')

    if (change === 'data') await wrapper.setProps({ field: field('Fresh first answer') })
    if (change === 'filters') await wrapper.setProps({ filters: { status: 'partial' } })
    if (change === 'field') await wrapper.setProps({ field: { ...initialField, id: 'different-answer' } })
    if (change === 'form') await wrapper.setProps({ form: { id: 84, workspace_id: 8, slug: 'another-form' } })
    pending.resolve(lastPage('Obsolete answer'))
    await flushPromises()

    expect(wrapper.text()).not.toContain('Obsolete answer')
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
  })

  it('keeps a newer page request pending when an older request finishes', async () => {
    const oldRequest = deferred<ValuesPage>()
    const currentRequest = deferred<ValuesPage>()
    summaryValuesMocks.fieldValues.mockReturnValueOnce(oldRequest.promise).mockReturnValueOnce(currentRequest.promise)
    const wrapper = mountValues()

    try {
      await wrapper.get('button').trigger('click')
      await wrapper.setProps({ field: field('Fresh first answer') })
      expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
      await wrapper.get('button').trigger('click')
      expect(summaryValuesMocks.fieldValues).toHaveBeenCalledTimes(2)

      oldRequest.resolve(lastPage('Obsolete answer'))
      await flushPromises()
      expect(wrapper.get('button').attributes('disabled')).toBeDefined()
      expect(wrapper.text()).not.toContain('Obsolete answer')

      currentRequest.resolve(lastPage('Fresh next answer'))
      await flushPromises()
      expect(wrapper.text()).toContain('Fresh next answer')
      expect(wrapper.find('button').exists()).toBe(false)
    } finally {
      oldRequest.resolve(lastPage())
      currentRequest.resolve(lastPage())
      await flushPromises()
    }
  })

  it('does not show a stale request error after leaving the summary', async () => {
    const pending = deferred<ValuesPage>()
    summaryValuesMocks.fieldValues.mockReturnValueOnce(pending.promise)
    const wrapper = mountValues()
    await wrapper.get('button').trigger('click')
    wrapper.unmount()
    pending.reject(new Error('A request from the previous page failed'))
    await flushPromises()

    expect(summaryValuesMocks.error).not.toHaveBeenCalled()
  })

  it('still reports a current request failure and allows retry', async () => {
    summaryValuesMocks.fieldValues.mockRejectedValueOnce(new Error('Temporary values outage'))
    const wrapper = mountValues()
    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(summaryValuesMocks.error).toHaveBeenCalledExactlyOnceWith(he.forms.stats.summary.load_more_error)
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('First answer')
  })
})
