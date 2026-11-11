import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, reactive } from 'vue'
import AccessibleField from '~/components/accessibility/AccessibleField.vue'
import ModalDialog from '~/components/accessibility/ModalDialog.vue'
import SkipLink from '~/components/accessibility/SkipLink.vue'
import Errors from '~/composables/lib/vForm/Errors'

const { pageHook, removeHook } = vi.hoisted(() => ({
    pageHook: vi.fn(),
    removeHook: vi.fn(),
}))
mockNuxtImport('useNuxtApp', () => () => ({
    hook: pageHook.mockReturnValue(removeHook),
}))
enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())

describe('AccessibleField reuses the form contract', () => {
    it('connects label, helper, Hebrew error and invalid state to the actual control', async () => {
        const form = reactive({ email: '', errors: new Errors() })
        const wrapper = mount(AccessibleField, {
            props: { name: 'email', label: 'כתובת דוא"ל' },
            attrs: {
                form,
                help: 'כתובת לחזרה אליכם',
                nativeType: 'email',
                dir: 'ltr',
            },
            global: {
                stubs: { Icon: true },
                mocks: { $t: (key: string) => key },
            },
        })
        const input = wrapper.get('input')
        const id = input.attributes('id')
        expect(id).toBeTruthy()
        expect(wrapper.get('label').attributes('for')).toBe(id)
        expect(input.attributes('aria-describedby')).toBe(`${id}-help`)
        expect(wrapper.get(`[id="${id}-help"]`).text()).toContain(
            'כתובת לחזרה אליכם',
        )
        expect(input.attributes('type')).toBe('email')
        expect(input.attributes('dir')).toBe('ltr')

        form.errors.set('email', 'יש להזין כתובת דוא"ל תקינה')
        await wrapper.vm.$nextTick()
        expect(input.attributes('aria-invalid')).toBe('true')
        expect(input.attributes('aria-describedby')).toBe(
            `${id}-help ${id}-error`,
        )
        expect(wrapper.get(`[id="${id}-error"]`).attributes('aria-live')).toBe(
            'polite',
        )
        expect(wrapper.get(`[id="${id}-error"]`).text()).toContain(
            'יש להזין כתובת דוא"ל תקינה',
        )

        await input.setValue('reader@example.test')
        expect(form.email).toBe('reader@example.test')
        expect(input.attributes('aria-invalid')).toBeUndefined()
    })

    it('uses instance IDs rather than the repeated API field name', () => {
        const wrapper = mount(
            defineComponent({
                setup: () => () =>
                    h('div', [
                        h(AccessibleField, { name: 'email', label: 'ראשונה' }),
                        h(AccessibleField, { name: 'email', label: 'שנייה' }),
                        h(AccessibleField, {
                            id: 'explicit-email',
                            name: 'email',
                            label: 'שלישית',
                        }),
                    ]),
            }),
            { global: { stubs: { Icon: true } } },
        )
        const ids = wrapper
            .findAll('input')
            .map((input) => input.attributes('id'))
        expect(new Set(ids).size).toBe(3)
        expect(ids[2]).toBe('explicit-email')
    })
})

describe('ModalDialog delegates modality without losing caller behavior', () => {
    const UModal = defineComponent({
        props: [
            'open',
            'modal',
            'title',
            'description',
            'content',
            'close',
            'dismissible',
        ],
        emits: ['update:open'],
        setup:
            (_, { slots }) =>
            () =>
                h('div', slots.body?.()),
    })

    it('keeps labels, modality, guards and supplied close text', async () => {
        const wrapper = mount(ModalDialog, {
            props: {
                title: 'כותרת',
                description: 'הסבר',
                close: { 'aria-label': 'סגירת פרטים' },
            },
            attrs: { dismissible: false },
            slots: { body: '<p>תוכן</p>' },
            global: { stubs: { UModal } },
        })
        const modal = wrapper.getComponent(UModal)
        expect(modal.props()).toMatchObject({
            title: 'כותרת',
            description: 'הסבר',
            modal: true,
            dismissible: false,
            close: { 'aria-label': 'סגירת פרטים' },
        })
        expect(wrapper.text()).toContain('תוכן')
        modal.vm.$emit('update:open', true)
        await wrapper.vm.$nextTick()
        expect(wrapper.emitted('update:open')).toEqual([[true]])
        await wrapper.setProps({ close: false })
        expect(modal.props('close')).toBe(false)
    })

    it('restores external trigger focus and preserves an explicit close-focus override', async () => {
        const trigger = document.createElement('button')
        document.body.append(trigger)
        trigger.focus()
        const override = vi.fn()
        const wrapper = mount(ModalDialog, {
            props: {
                title: 'כותרת',
                description: 'הסבר',
                content: { onCloseAutoFocus: override },
            },
            global: { stubs: { UModal } },
        })
        await wrapper.setProps({ open: true })
        trigger.blur()
        const event = new Event('closeAutoFocus', { cancelable: true })
        wrapper.getComponent(UModal).props('content').onCloseAutoFocus(event)
        expect(override).toHaveBeenCalledWith(event)
        expect(event.defaultPrevented).toBe(true)
        expect(document.activeElement).toBe(trigger)
        trigger.remove()
    })

    it('honors a caller that deliberately prevents focus restoration', async () => {
        const trigger = document.createElement('button')
        document.body.append(trigger)
        trigger.focus()
        const wrapper = mount(ModalDialog, {
            props: {
                title: 'כותרת',
                description: 'הסבר',
                content: {
                    onCloseAutoFocus: (event: Event) => event.preventDefault(),
                },
            },
            global: { stubs: { UModal } },
        })
        await wrapper.setProps({ open: true })
        trigger.blur()
        wrapper
            .getComponent(UModal)
            .props('content')
            .onCloseAutoFocus(new Event('closeAutoFocus', { cancelable: true }))
        expect(document.activeElement).not.toBe(trigger)
        trigger.remove()
    })
})

describe('SkipLink targets existing landmarks', () => {
    it('exposes main bypass immediately and omits missing navigation', () => {
        const wrapper = mount(SkipLink)
        expect(wrapper.get('a').attributes('href')).toBe('#main')
        expect(wrapper.findAll('a')).toHaveLength(1)
        expect(pageHook).toHaveBeenCalledWith(
            'page:finish',
            expect.any(Function),
        )
    })

    it('refreshes navigation visibility after route changes and cleans up the hook', async () => {
        const nav = document.createElement('nav')
        nav.id = 'primary-navigation'
        document.body.append(nav)
        const rect = new DOMRect()
        const rects = Object.assign([rect], {
            item: (index: number) => (index === 0 ? rect : null),
        })
        vi.spyOn(nav, 'getClientRects').mockReturnValue(rects)
        const wrapper = mount(SkipLink)
        await wrapper.vm.$nextTick()
        expect(wrapper.findAll('a')).toHaveLength(2)
        nav.remove()
        const refresh = pageHook.mock.calls.at(-1)?.[1]
        await refresh()
        expect(wrapper.findAll('a')).toHaveLength(1)
        wrapper.unmount()
        expect(removeHook).toHaveBeenCalled()
    })
})
