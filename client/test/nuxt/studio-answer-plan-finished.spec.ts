import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'

const state = vi.hoisted(() => ({ status: 'completed' }))

vi.mock('~/composables/studio/useStudioRun', () => ({
  useStudioRun: () => ({
    run: ref({ id: 'run-1', status: state.status, documentCount: 580, counts: { awaiting_review: 16 }, plan: { rules: [{ id: 'r1', enabled: true }] } }),
    phase: ref('finished'),
  }),
}))

// @ts-expect-error SFC import transformed by Nuxt Vitest
import AnswerPlan from '~/components/studio/map/AnswerPlan.vue'

/**
 * The finished line over the map: an undone change says «השינוי בוטל», never
 * «השינוי הסתיים», and has no forms waiting.
 */
const stubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
}

describe('AnswerPlan, a finished change', () => {
  it('says it finished, with what waits', async () => {
    state.status = 'completed'
    const wrapper = await mountSuspended(AnswerPlan, { props: { workspaceId: 1, runId: 'run-1', inline: true }, global: { stubs } })
    expect(wrapper.find('[role="status"]').text()).toBe('studio.run_banner.finished')
    expect(wrapper.find('[data-testid="studio-answer-plan-awaiting"]').exists()).toBe(true)
  })

  it('says an undone change was undone, with nothing waiting', async () => {
    state.status = 'rolled_back'
    const wrapper = await mountSuspended(AnswerPlan, { props: { workspaceId: 1, runId: 'run-1', inline: true }, global: { stubs } })
    expect(wrapper.find('[role="status"]').text()).toBe('studio.results.title.rolled_back')
    expect(wrapper.find('[data-testid="studio-answer-plan-awaiting"]').exists()).toBe(false)
  })
})
