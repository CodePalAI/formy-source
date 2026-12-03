// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import CashCowConnectView from '~/components/cashcow/CashCowConnectView.vue'
import CashCowStatusPanel from '~/components/cashcow/CashCowStatusPanel.vue'
import CashCowFormsTab from '~/components/cashcow/CashCowFormsTab.vue'
import CashCowConnectionPanel from '~/components/cashcow/CashCowConnectionPanel.vue'

enableAutoUnmount(afterEach)

const stubs = {
  UButton: {
    props: ['disabled', 'loading', 'type', 'to'],
    emits: ['click'],
    template: '<button :type="type || \'button\'" :disabled="disabled || loading" @click="$emit(\'click\', $event)"><slot /></button>',
  },
  UIcon: true,
  USkeleton: { template: '<div data-skeleton />' },
  UBadge: { template: '<span><slot /></span>' },
  UInput: {
    props: ['modelValue', 'id', 'maxlength', 'size', 'icon', 'placeholder'],
    emits: ['update:modelValue'],
    template: '<input :id="id" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  USwitch: {
    props: ['modelValue', 'label', 'disabled'],
    emits: ['update:modelValue'],
    template: '<label><input type="checkbox" role="switch" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}</label>',
  },
  SegmentedControl: { props: ['modelValue', 'options'], template: '<div data-segmented />' },
  CashCowStoreSketch: { template: '<figure data-sketch />' },
}

function button(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((candidate) => candidate.text().trim().startsWith(text))
}

describe('first run inside CashCow', () => {
  function link(status = 'idle') {
    return {
      status: ref(status),
      errorCode: ref(null),
      connectUrl: ref('https://formy.co.il/cashcow/connect?state=x'),
      start: vi.fn(),
      reopen: vi.fn(),
      cancel: vi.fn(() => Promise.resolve()),
    }
  }

  it('explains the three jobs and starts the link from one button', async () => {
    const flow = link()
    const wrapper = mount(CashCowConnectView, {
      props: { store: { name: 'הסדנה של נועה', url: 'https://www.noa.example' }, link: flow },
      global: { stubs },
    })

    expect(wrapper.find('h1').text()).toContain('טפסים וחתימה דיגיטלית')
    expect(wrapper.findAll('li')).toHaveLength(3)
    expect(wrapper.text()).toContain('www.noa.example')
    // A Hebrew prefix never strands from its Latin word.
    expect(wrapper.find('.whitespace-nowrap').text()).toBe('ו-PDF')

    await button(wrapper, 'חיבור ל-Formy')!.trigger('click')
    expect(flow.start).toHaveBeenCalledOnce()
  })

  it('offers a second way in when the browser blocks the window', async () => {
    const flow = link('blocked')
    const wrapper = mount(CashCowConnectView, { props: { store: null, link: flow }, global: { stubs } })

    expect(wrapper.text()).toContain('הדפדפן לא פתח את החלון')
    expect((wrapper.find('#cc-connect-url').element as HTMLInputElement).value).toContain('/cashcow/connect')

    await button(wrapper, 'פתיחת החיבור בחלון חדש')!.trigger('click')
    expect(flow.reopen).toHaveBeenCalledOnce()
  })
})

describe('when the page cannot go on', () => {
  it.each([
    ['launch_missing', 'פתחו את Formy מתוך קאשקאו'],
    ['session_expired', 'עבר זמן מאז שפתחתם את הדף'],
    ['access_refused', 'קאשקאו לא אישרה גישה לחנות'],
    ['unavailable', 'החיבור ל-Formy לא זמין כרגע'],
    ['network', 'לא הצלחנו לטעון את הדף'],
  ])('says what happened and what to do: %s', (code, title) => {
    const wrapper = mount(CashCowStatusPanel, { props: { code }, global: { stubs } })
    expect(wrapper.find('h1').text()).toBe(title)
    expect(wrapper.attributes('role')).toBe('alert')
  })

  it('retries in place when retrying can help', async () => {
    const wrapper = mount(CashCowStatusPanel, { props: { code: 'network' }, global: { stubs } })
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
  })
})

describe('forms on the store', () => {
  function app(responses: Record<string, unknown> = {}) {
    const placements: any[] = []
    const api = {
      get: vi.fn((path: string) => {
        if (path === '/placements') return Promise.resolve({ placements: [...placements] })
        if (path === '/forms') return Promise.resolve({
          forms: [
            { id: 11, title: 'בקשה להצעת מחיר', visibility: 'public', is_closed: false, edit_url: '#' },
            { id: 12, title: 'טיוטה', visibility: 'draft', is_closed: false, edit_url: '#' },
          ],
          create_url: 'https://formy.co.il/forms/create',
        })
        if (path === '/catalog/products') return Promise.resolve({ available: true, products: [] })
        return Promise.resolve(responses[path] || {})
      }),
      post: vi.fn((_path: string, body: any) => {
        const saved = { id: 1, status: body.status, mode: body.mode, pages: body.pages, appearance: body.appearance, form: { id: body.form_id, title: 'בקשה להצעת מחיר', slug: 'quote' }, live: body.status === 'active' }
        placements.push(saved)
        return Promise.resolve({ placement: saved })
      }),
      put: vi.fn((_path: string, body: any) => Promise.resolve({ placement: { ...placements[0], status: body.status, live: body.status === 'active' } })),
      delete: vi.fn(() => Promise.resolve({ deleted: true })),
    }
    return { api, store: ref({ name: 'הסדנה', url: 'https://www.noa.example' }), fail: vi.fn() }
  }

  it('walks from an empty store to a saved, visible form', async () => {
    const instance = app()
    const wrapper = mount(CashCowFormsTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    expect(wrapper.text()).toContain('עוד אין טפסים בחנות')
    await button(wrapper, 'הוספת טופס לחנות')!.trigger('click')
    await flushPromises()

    // A draft form cannot be chosen, and says why.
    const radios = wrapper.findAll('input[type="radio"][name]').filter((input) => input.attributes('value') === '12')
    expect(radios[0].attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('הטופס עוד לא מפורסם.')

    await button(wrapper, 'הוספה לחנות')!.trigger('submit')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toContain('בחרו טופס.')

    await wrapper.findAll('input[type="radio"]').find((input) => input.attributes('value') === '11')!.setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(instance.api.post).toHaveBeenCalledWith('/placements', expect.objectContaining({ form_id: 11, mode: 'button', status: 'active' }))
    expect(wrapper.text()).toContain('טופס אחד מוצג בחנות.')
    expect(wrapper.text()).toContain('כפתור צף · בכל האתר')
  })

  it('removes a form only after saying what stays', async () => {
    const instance = app()
    instance.api.get.mockImplementation((path: string) => path === '/placements'
      ? Promise.resolve({ placements: [{ id: 5, status: 'active', live: true, mode: 'popup', pages: { scope: 'all' }, form: { id: 11, title: 'יצירת קשר', slug: 'contact' } }] })
      : Promise.resolve({ forms: [], create_url: null }))
    const wrapper = mount(CashCowFormsTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    await button(wrapper, 'הסרה')!.trigger('click')
    expect(wrapper.text()).toContain('הטופס עצמו והתשובות נשארים ב-Formy')
    await wrapper.findAll('button').filter((candidate) => candidate.text().trim() === 'הסרה')[1].trigger('click')
    await flushPromises()

    expect(instance.api.delete).toHaveBeenCalledWith('/placements/5')
  })
})

describe('the connection itself', () => {
  it('asks before disconnecting and lists what stops and what stays', async () => {
    const instance = {
      api: { disconnect: vi.fn(() => Promise.resolve({ session: { token: 't' }, state: { connection: null } })) },
      adopt: vi.fn(),
      fail: vi.fn(),
    }
    const wrapper = mount(CashCowConnectionPanel, {
      props: { app: instance, connection: { workspace: { id: 1, name: 'העסק שלי' }, linked_at: '2026-10-16T09:00:00Z', linked_by: 'נועה', plan: { tier: 'free' } } },
      global: { stubs },
    })

    expect(wrapper.text()).toContain('העסק שלי')
    expect(wrapper.text()).toContain('חינמי')
    await button(wrapper, 'ניתוק החנות מ-Formy')!.trigger('click')
    expect(wrapper.text()).toContain('הטפסים יוסרו מהחנות תוך דקה.')

    await button(wrapper, 'ניתוק')!.trigger('click')
    await flushPromises()
    expect(instance.api.disconnect).toHaveBeenCalledOnce()
    expect(instance.adopt).toHaveBeenCalledWith({ session: { token: 't' }, state: { connection: null } })
  })
})
