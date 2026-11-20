import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'

/**
 * The dock's "לא שונה אוטומטית" notes are one line of text each, the phone
 * number in them isolated by Unicode controls rather than wrapped in an
 * element: Chrome dropped the פ of "בפקס" at the start of a wrapped line that
 * a <span dir="ltr"> number followed.
 */
const NOTE = 'בעוד 7 טפסים «בפקס» מופיע במשפט אחר (לדוגמה: «ניתן לשלוח את הטופס בפקס למספר 02-6709000»). לא שינינו אותם אוטומטית.'

const state = vi.hoisted(() => ({ run: null as unknown, inline: true }))
vi.mock('~/composables/studio/useStudioRun', () => ({
  useStudioRun: () => ({ run: state.run, phase: ref('review') }),
}))
vi.mock('~/composables/studio/useStudioInlineRun', () => ({
  useStudioInlineRun: () => state.inline,
}))
vi.mock('~/api/studio', () => ({ studioApi: {} }))
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref({ email: 'dana@example.test' }) }) }))

// @ts-expect-error SFC import transformed by Nuxt Vitest
import StudioPlanDock from '~/components/studio/map/StudioPlanDock.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import PlanLaunchPanel from '~/components/studio/plan/PlanLaunchPanel.vue'

const stubs = {
  UIcon: true,
  UButton: { props: ['label', 'to'], template: '<button type="button" :data-to="to ? JSON.stringify(to) : null">{{ label }}<slot /></button>' },
  USwitch: { props: ['modelValue', 'size'], template: '<input type="checkbox" role="switch" :checked="modelValue">' },
  UBadge: true,
  UCheckbox: true,
  BeforeAfterViewer: true,
  GradeBadge: true,
}

const plan = (notes: unknown[]) => ({
  id: 'run-1',
  status: 'awaiting_review',
  documentCount: 580,
  plan: { rules: [{ id: 'r1', type: 'replace_text', enabled: true, pairs: [{ find: 'בדואר, בפקס או', replace: 'בדואר או' }] }], questions: [], unsupported: notes },
})

describe('StudioPlanDock', () => {
  it('writes each note as one text node, its number isolated in the text', async () => {
    state.inline = true
    state.run = ref(plan([
      { text: NOTE, documentIds: ['d1', 'd2'] },
      { text: NOTE, documentIds: null },
    ]))
    const wrapper = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })

    const lines = [
      wrapper.find('[data-testid="studio-plan-dock-note-0"] .dock-rule-headline'),
      wrapper.find('.dock-note-text > span'),
    ]
    for (const line of lines) {
      expect(line.exists()).toBe(true)
      expect(line.element.children).toHaveLength(0)
      expect(line.element.textContent).toContain('בפקס למספר \u206602\u2060-\u20606709000\u2069')
    }
  })

  it('carries the change the whole way beside the map: a switch per change, the preview and the start', async () => {
    state.inline = true
    state.run = ref(plan([]))
    const wrapper = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })

    expect(wrapper.find('[data-testid="studio-plan-dock-toggle-r1"]').exists()).toBe(true)
    // One next step at a time: until a fresh check exists, the check is the only action, the run said under it.
    expect(wrapper.find('[data-testid="studio-launch-preview-run"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-launch-after-check"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-launch-cta"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-launch-notify"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-plan-dock-open"]').exists()).toBe(false)
    // Beside the map the answer line says the numbers; the dock does not repeat them.
    expect(wrapper.find('[data-testid="studio-plan-dock-facts"]').exists()).toBe(false)
  })

  it('waits for the person\'s own legal-name choice, nothing chosen for them', async () => {
    state.inline = true
    state.run = ref({
      ...plan([]),
      plan: {
        ...plan([]).plan,
        questions: [{ id: 'legal_contexts', kind: 'choice', text: 'מה עושים בשם המשפטי?', blocking: true, default: 'review', answer: null, options: [{ value: 'review', label: 'לסמן לבדיקה' }, { value: 'keep', label: 'להשאיר' }, { value: 'replace', label: 'להחליף' }] }],
      },
    })
    const wrapper = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })

    expect(wrapper.findAll('[data-testid="studio-policy-card"] input[type="radio"]:checked')).toHaveLength(0)
    expect(wrapper.find('[data-testid="studio-launch-blocker"]').text()).toContain('studio.plan.launch.blocked.legal')
    // While the choice is missing, its link is the whole foot: no check, no run, no email.
    expect(wrapper.find('[data-testid="studio-launch-preview-run"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-launch-cta"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-launch-notify"]').exists()).toBe(false)
  })

  it('asks no legal question by default: no card, nothing waits, one quiet line', async () => {
    state.inline = true
    state.run = ref({
      ...plan([]),
      plan: {
        rules: [{ id: 'r1', type: 'rename_entity', enabled: true, find: 'המוסד', replace: 'הביטוח', legalContexts: 'replace' }],
        questions: [],
        unsupported: [],
      },
    })
    const wrapper = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })

    expect(wrapper.find('[data-testid="studio-policy-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-launch-blocker"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-launch-preview-run"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="studio-plan-dock-legal-included"]')).toHaveLength(1)
  })

  it('marks an Arabic row whose name was found automatically, with the server\'s note, and follows the note once it is edited', async () => {
    state.inline = true
    const found = {
      id: 'r1-ar', type: 'rename_entity', language: 'ar', enabled: true, locked: false, lookedUp: true,
      find: 'مؤسسة التأمين الوطني', replace: 'التأمين الوطني',
      note: 'השם בערבית נמצא אוטומטית בטפסים, והנוסח החדש בערבית הוצע אוטומטית. כדאי לבדוק את שניהם לפני ההפעלה.',
    }
    state.run = ref({ ...plan([]), plan: { rules: [found], questions: [], unsupported: [], arabicWrite: true } })
    const proposed = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })
    expect(proposed.find('[data-testid="studio-plan-dock-looked-up"]').text()).toBe('studio.plan.arabic.looked_up_mark')
    expect(proposed.find('[data-testid="studio-plan-dock-arabic-proposed-note"]').text()).toContain('כדאי לבדוק את שניהם לפני ההפעלה')

    // The person wrote their own Arabic: the server's answer carries its second note, and the row says it
    state.run.value = { ...plan([]), plan: { rules: [{ ...found, replace: 'التأمين الوطني الجديد', note: 'השם בערבית נמצא אוטומטית בטפסים. כדאי לבדוק אותו לפני ההפעלה.' }], questions: [], unsupported: [], arabicWrite: true } }
    await proposed.vm.$nextTick()
    expect(proposed.find('[data-testid="studio-plan-dock-arabic-proposed-note"]').text()).toBe('השם בערבית נמצא אוטומטית בטפסים. כדאי לבדוק אותו לפני ההפעלה.')
    expect(proposed.find('[data-testid="studio-plan-dock-looked-up"]').exists()).toBe(true)

    // A row whose Arabic came from elsewhere has no mark
    state.run.value = { ...plan([]), plan: { rules: [{ ...found, lookedUp: false }], questions: [], unsupported: [], arabicWrite: true } }
    await proposed.vm.$nextTick()
    expect(proposed.find('[data-testid="studio-plan-dock-looked-up"]').exists()).toBe(false)
  })

  it('gives a rename its own Arabic row: counted and said, left off until the engine writes Arabic', async () => {
    state.inline = true
    const arabic = { id: 'r1-ar', type: 'rename_entity', language: 'ar', enabled: false, find: 'مؤسسة التأمين الوطني', replace: 'التأمين الوطني', note: 'בערבית נמצאו 140 מופעים ב-106 טפסים. הם עדיין לא ישתנו אוטומטית.' }
    state.run = ref({ ...plan([]), plan: { rules: [arabic], questions: [], unsupported: [], arabicWrite: false } })
    const locked = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })
    expect(locked.find('[data-testid="studio-plan-dock-rule-r1-ar"]').text()).toContain('studio.plan.arabic.prefix')
    expect(locked.find('[data-testid="studio-plan-dock-arabic-note"]').text()).toContain('הם עדיין לא ישתנו אוטומטית')
    expect(locked.find('[data-testid="studio-plan-dock-arabic-edit"]').exists()).toBe(false)

    state.run = ref({ ...plan([]), plan: { rules: [{ ...arabic, enabled: true, note: 'הנוסח החדש בערבית הוצע אוטומטית. כדאי לוודא אותו לפני האישור.' }], questions: [], unsupported: [], arabicWrite: true } })
    const writes = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })
    expect(writes.find('[data-testid="studio-plan-dock-arabic-note"]').exists()).toBe(false)
    expect(writes.find('[data-testid="studio-plan-dock-arabic-edit"]').exists()).toBe(true)
    // The model's wording, proposed: its note asks to check it, beside the way to change it
    expect(writes.find('[data-testid="studio-plan-dock-arabic-proposed-note"]').text()).toContain('כדאי לוודא אותו לפני האישור')

    // The engine writes Arabic, but the new wording is empty: locked, with the way to write it
    const waiting = { ...arabic, enabled: false, replace: '', locked: true, note: 'בערבית נמצאו 140 מופעים ב-106 טפסים. כדי לשנות גם אותם, כתבו כאן את הנוסח החדש בערבית.' }
    state.run = ref({ ...plan([]), plan: { rules: [waiting], questions: [], unsupported: [], arabicWrite: true } })
    const empty = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })
    expect(empty.find('[data-testid="studio-plan-dock-toggle-r1-ar"]').attributes('disabled')).toBeDefined()
    expect(empty.find('[data-testid="studio-plan-dock-arabic-edit"]').exists()).toBe(true)
    expect(empty.find('[data-testid="studio-plan-dock-arabic-write-note"]').text()).toContain('כתבו כאן את הנוסח החדש')
    // Its wording alone: no counts, and the note the only instruction
    const emptyRow = empty.find('[data-testid="studio-plan-dock-rule-r1-ar"]')
    expect(emptyRow.find('.dock-rule-totals').exists()).toBe(false)
    expect(emptyRow.text()).not.toContain('studio.plan.arabic.empty')
    expect(emptyRow.text()).not.toContain('studio.dock.off')

    // On a phone's sheet (no switch, no note), the same row says it is off
    state.inline = false
    const sheet = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1', sheet: true }, global: { stubs } })
    expect(sheet.find('[data-testid="studio-plan-dock-rule-r1-ar"]').text()).toContain('studio.dock.off')
    state.inline = true

    // Its wording saved: unlocked, switchable, and still off
    const written = { ...arabic, enabled: false, replace: 'التأمين الوطني', locked: false, note: null }
    state.run = ref({ ...plan([]), plan: { rules: [written], questions: [], unsupported: [], arabicWrite: true } })
    const saved = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })
    expect(saved.find('[data-testid="studio-plan-dock-toggle-r1-ar"]').attributes('disabled')).toBeUndefined()
    expect(saved.find('[data-testid="studio-plan-dock-arabic-write-note"]').exists()).toBe(false)
  })

  it('switched off, is the plan alone, its button the way to the request\'s page', async () => {
    state.inline = false
    state.run = ref(plan([]))
    const wrapper = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1' }, global: { stubs } })

    expect(wrapper.find('[data-testid="studio-launch-cta"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-plan-dock-toggle-r1"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-plan-dock-open"]').attributes('data-to')).toContain('studio-runs-id')
  })

  it('asks a stale plan again about the request\'s own forms, through the page, saying nothing more', async () => {
    state.inline = true
    state.run = ref({ ...plan([]), instruction: 'החליפו את הלוגו ללוגו החדש' })
    const scope = { kind: 'selection', documentIds: ['d1', 'd2'], count: 2 }
    const wrapper = await mountSuspended(StudioPlanDock, { props: { runId: 'run-1', scope }, global: { stubs } })

    const launch = wrapper.findComponent(PlanLaunchPanel)
    expect(launch.props('replanNote')).toBe('')
    launch.vm.$emit('replan')
    expect(wrapper.emitted('replan')?.[0]?.[0]).toEqual({ instruction: 'החליפו את הלוגו ללוגו החדש', scope })
  })
})
