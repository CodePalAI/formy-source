import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import PlanPreview from '~/components/studio/plan/PlanPreview.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import AskComposerModal from '~/components/studio/AskComposerModal.vue'

const stubs = {
  UIcon: true,
  UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
  USkeleton: true,
}

describe('the words of a one-form request', () => {
  it('the check says one form, two, or three samples, as the scope has', async () => {
    const one = await mountSuspended(PlanPreview, { props: { documentCount: 1 }, global: { stubs } })
    expect(one.text()).toContain('studio.plan.preview.body_one')
    const two = await mountSuspended(PlanPreview, { props: { documentCount: 2 }, global: { stubs } })
    expect(two.text()).toContain('studio.plan.preview.body_two')
    const many = await mountSuspended(PlanPreview, { props: { documentCount: 40 }, global: { stubs } })
    expect(many.text()).toContain('studio.plan.preview.body')
    expect(many.text()).not.toContain('body_one')
    // While it runs, as many skeleton cards as forms checked
    const running = await mountSuspended(PlanPreview, { props: { documentCount: 1, running: true }, global: { stubs } })
    expect(running.findAll('[aria-busy="true"] > div')).toHaveLength(1)
  })

  it('the composer asks what to change in the form, for one', async () => {
    const modalStub = { props: ['title'], template: '<div data-testid="modal">{{ title }}<slot name="body" /><slot name="footer" /></div>' }
    const one = await mountSuspended(AskComposerModal, { props: { open: true, scope: { kind: 'selected', count: 1, documentIds: ['d1'] } }, global: { stubs: { ...stubs, UModal: modalStub, UFormField: true, UTextarea: true } } })
    expect(one.find('[data-testid="modal"]').text()).toContain('studio.ask.title_one')
    const many = await mountSuspended(AskComposerModal, { props: { open: true, scope: { kind: 'all', count: 12 } }, global: { stubs: { ...stubs, UModal: modalStub, UFormField: true, UTextarea: true } } })
    expect(many.find('[data-testid="modal"]').text()).toContain('studio.ask.title')
    expect(many.find('[data-testid="modal"]').text()).not.toContain('title_one')
  })
})
