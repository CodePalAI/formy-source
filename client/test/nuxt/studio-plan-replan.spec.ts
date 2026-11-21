import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'

/**
 * «הכנת מתווה מחדש» after the library outgrew a plan asks the same request
 * again about the same forms. It once went through the library's address with
 * the request's words alone, and a request about chosen forms came back as a
 * request about the whole library.
 */
const nav = vi.hoisted(() => ({ calls: [] as unknown[] }))
mockNuxtImport('navigateTo', () => (to: unknown) => {
  nav.calls.push(to)
  return Promise.resolve()
})
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref({ email: 'dana@example.test' }) }) }))
vi.mock('~/api/studio', () => ({ studioApi: {} }))

import { usePlanReview } from '~/composables/studio/usePlanReview'
import { useStudioPendingAsk } from '~/composables/studio/useStudioPendingAsk'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import PlanLaunchPanel from '~/components/studio/plan/PlanLaunchPanel.vue'

const run = (scope: unknown) => ({
  id: 'run-1',
  instruction: 'שנו את שם הארגון לשם החדש',
  status: 'planned',
  documentCount: 40,
  plan: { rules: [], questions: [], unsupported: [] },
  scope,
})

async function review(source: unknown, options: Record<string, unknown> = {}) {
  let found: Record<string, any> = {}
  let pending: { value: unknown } = { value: null }
  const Probe = defineComponent({
    setup() {
      found = usePlanReview(() => source, { updatePlan: vi.fn(), requestPreview: vi.fn(), start: vi.fn(), refetch: vi.fn() }, options)
      pending = useStudioPendingAsk()
      pending.value = null
      return () => h('div')
    },
  })
  await mountSuspended(Probe)
  return { found, pending }
}

describe('«הכנת מתווה מחדש» keeps the request\'s forms', () => {
  it('beside the map, hands the page the request with its own forms, and goes nowhere', async () => {
    nav.calls = []
    const asked = vi.fn()
    const scope = { kind: 'answer', documentIds: ['d1', 'd2'], count: 2 }
    const { found, pending } = await review(run({ document_count: 2, filter: null }), { scope: () => scope, replan: asked })

    expect(found.replanNote.value).toBe('')
    found.replan()
    expect(asked).toHaveBeenCalledWith({ instruction: 'שנו את שם הארגון לשם החדש', scope })
    expect(nav.calls).toEqual([])
    expect(pending.value).toBeNull()
  })

  it('from the request\'s page, hands the library\'s bar the run\'s own filter', async () => {
    nav.calls = []
    const { found, pending } = await review(run({ document_count: 40, filter: { folder: 'אבטלה' } }), { workspaceId: () => 7 })

    expect(found.replanNote.value).toBe('')
    found.replan()
    expect(pending.value).toEqual({
      text: 'שנו את שם הארגון לשם החדש',
      scope: { kind: 'filter', filter: { folder: 'אבטלה' }, count: 40 },
      workspaceId: 7,
    })
    // Nothing in the address: the forms travel with the request, not after it
    expect(nav.calls).toEqual([{ name: 'studio' }])
  })

  it('from the request\'s page, hands over the forms the request named, as the API says them', async () => {
    nav.calls = []
    const { found, pending } = await review(run({ document_count: 3, filter: null, request: { document_ids: ['d1', 'd2', 'd3'] } }), { workspaceId: () => 7 })

    expect(found.replanNote.value).toBe('')
    found.replan()
    expect(pending.value).toEqual({
      text: 'שנו את שם הארגון לשם החדש',
      scope: { kind: 'selection', documentIds: ['d1', 'd2', 'd3'], count: 3 },
      workspaceId: 7,
    })
  })

  it('says the whole library for a request asked of it on purpose', async () => {
    const { found } = await review(run({ document_count: 580, filter: null, request: null }), { workspaceId: () => 7 })
    expect(found.replanNote.value).not.toBe('')
  })

  it('says the new מתווה covers the whole library when the run does not say its forms', async () => {
    nav.calls = []
    const { found, pending } = await review(run({ document_count: 12, filter: null }), { workspaceId: () => 7 })

    expect(found.replanNote.value).not.toBe('')
    found.replan()
    expect(pending.value).toMatchObject({ text: 'שנו את שם הארגון לשם החדש', scope: null })
  })

  it('says it in the box that offers the new מתווה, before its button, and only then', async () => {
    const stubs = { UIcon: true, UCheckbox: true, UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' } }
    const said = await mountSuspended(PlanLaunchPanel, { props: { stale: true, replanNote: 'המתווה החדש יכלול את כל הספרייה.', documentCount: 40, enabledRules: 1 }, global: { stubs } })
    const box = said.get('[data-testid="studio-launch-stale"]')
    expect(box.get('[data-testid="studio-launch-replan-library"]').text()).toBe('המתווה החדש יכלול את כל הספרייה.')
    expect(box.html().indexOf('studio-launch-replan-library')).toBeLessThan(box.html().indexOf('studio-launch-replan"'))

    const kept = await mountSuspended(PlanLaunchPanel, { props: { stale: true, documentCount: 40, enabledRules: 1 }, global: { stubs } })
    expect(kept.find('[data-testid="studio-launch-replan-library"]').exists()).toBe(false)
  })
})
