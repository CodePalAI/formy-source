import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import Statement from '~/pages/accessibility-statement.vue'
import opnformConfig from '~/opnform.config.js'

const { open } = vi.hoisted(() => ({ open: vi.fn() }))
mockNuxtImport('useSupport', () => () => ({ open }))
mockNuxtImport('useOpnSeoMeta', () => vi.fn())
mockNuxtImport('useHead', () => vi.fn())

describe('Hebrew accessibility statement', () => {
    it('opens the existing reporting flow without submitting and preserves configured alternatives', async () => {
        const wrapper = mount(Statement, {
            global: {
                stubs: {
                    UButton: defineComponent({
                        setup:
                            (_, { slots }) =>
                            () =>
                                h('button', slots.default?.()),
                    }),
                    NuxtLink: {
                        props: ['to'],
                        template: '<a :href="to"><slot /></a>',
                    },
                },
            },
        })
        expect(open).not.toHaveBeenCalled()
        await wrapper
            .get('[data-testid="accessibility-report"]')
            .trigger('click')
        expect(open).toHaveBeenCalledWith({
            topic: 'support',
            message: expect.stringContaining('פנייה בנושא נגישות'),
        })
        expect(wrapper.get('a[href^="mailto:"]').attributes('href')).toBe(
            opnformConfig.links.support_email,
        )
        expect(
            wrapper.get('a[href^="https://wa.me/"]').attributes('href'),
        ).toBe(opnformConfig.links.whatsapp)
        expect(wrapper.get('a[href^="mailto:"] bdi').text()).toContain(
            'support@',
        )
        expect(wrapper.get('#scope a').classes()).toContain('underline')
        expect(wrapper.get('#scope a bdi').text()).toBe('https://formy.co.il')
    })

    it('keeps unverified environments and operator facts explicit instead of certifying compliance', () => {
        const wrapper = mount(Statement, {
            global: { stubs: { UButton: true, NuxtLink: true } },
        })
        expect(wrapper.get('#commitment').text()).toContain(
            'אינה מהווה אישור עמידה מלא',
        )
        expect(wrapper.get('#commitment').text()).toContain('WCAG 2.0')
        expect(wrapper.get('#testing caption').text()).toContain(
            'ממתינה להשלמה',
        )
        expect(wrapper.get('#testing').text()).toContain('NVDA')
        expect(wrapper.get('#testing').text()).toContain('JAWS')
        expect(wrapper.get('#testing').text()).toContain('VoiceOver')
        expect(wrapper.get('#physical-access').text()).toContain('טרם פורסמו')
        expect(wrapper.get('#contact').text()).toContain('טרם אומתו')
        expect(wrapper.get('#limitations').text()).toContain(
            'אין כאן טענה לפטור',
        )
        expect(wrapper.get('time').attributes('datetime')).toBe('2026-09-23')
    })
})
