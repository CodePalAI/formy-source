// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'

vi.mock('~/composables/useFeatureFlag.js', async () => {
  const { ref: vueRef } = await import('vue')
  return {
    useFeatureFlagRef: () => vueRef(true),
    useFeatureFlag: () => vueRef(true),
  }
})

const workspace = ref({ features: { ai_generation: true } })

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))

vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ isRtl: ref(true) }),
}))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  locale: ref('he'),
  // Interpolate params rather than echoing the key. The progress label counts
  // seconds through a placeholder, so a stub that drops params would make two
  // different labels look identical.
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
})
;(globalThis as unknown as Record<string, unknown>).useAppDirection = () => ({
  isRtl: ref(true),
})
;(globalThis as unknown as Record<string, unknown>).useFeatureFlagRef = () => ref(true)
;(globalThis as unknown as Record<string, unknown>).useCurrentWorkspace = () => ({ current: workspace })
;(globalThis as unknown as Record<string, unknown>).useForm = (data: Record<string, unknown>) => reactive(data)

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import CreateFormStartWorkspace from '../../components/pages/forms/create/CreateFormStartWorkspace.vue'

function mountWorkspace(props: Record<string, unknown> = {}) {
  return mount(CreateFormStartWorkspace, {
    props,
    global: {
      stubs: {
        UButton: {
          props: ['label'],
          emits: ['click'],
          template: '<button type="button" @click="$emit(\'click\')">{{ label }}<slot /></button>',
        },
        UIcon: { template: '<i />' },
        NuxtLink: { name: 'NuxtLinkStub', props: ['to'], template: '<a><slot /></a>' },
        FormImportModal: {
          name: 'FormImportModal',
          props: ['modelValue', 'defaultSource'],
          template: '<div data-testid="import-modal" />',
        },
      },
    },
  })
}

beforeEach(() => {
  workspace.value = { features: { ai_generation: true } }
  localStorage.clear()
})

describe('CreateFormStartWorkspace', () => {
  it('opens with the templates for the audience the visitor came from', async () => {
    localStorage.setItem('formy:solution-intent', JSON.stringify({
      slug: 'fitness-forms',
      at: Date.now(),
      templates: [
        { slug: 'gym-health-declaration-form-template', label: 'הצהרת בריאות למתאמן' },
        { slug: 'personal-trainer-agreement-form-template', label: 'הסכם אימון אישי' },
      ],
    }))

    const wrapper = mountWorkspace()
    await flushPromises()

    const section = wrapper.get('[data-testid="create-intent-starts"]')
    expect(section.text()).toContain('forms.create.start.intent_title')
    expect(section.text()).toContain('הצהרת בריאות למתאמן')
    expect(wrapper.find('[data-testid="create-intent-gym-health-declaration-form-template"]').exists()).toBe(true)
  })

  it('keeps a guest on the guest creation page, which needs no account', async () => {
    localStorage.setItem('formy:solution-intent', JSON.stringify({
      slug: 'fitness-forms',
      at: Date.now(),
      templates: [{ slug: 'gym-health-declaration-form-template', label: 'הצהרת בריאות למתאמן' }],
    }))

    const guest = mountWorkspace({ isGuest: true })
    const member = mountWorkspace()
    await flushPromises()

    const target = (wrapper: ReturnType<typeof mountWorkspace>) => wrapper
      .findAllComponents({ name: 'NuxtLinkStub' })
      .map(link => link.props('to'))
      .find(to => to?.query?.ref === 'forms_create_intent')

    expect(target(guest)).toEqual({ name: 'forms-create-guest', query: { template: 'gym-health-declaration-form-template', ref: 'forms_create_intent' } })
    expect(target(member)?.name).toBe('forms-create')
  })

  it('shows no audience templates to a visitor who did not come from one', async () => {
    const wrapper = mountWorkspace()
    await flushPromises()

    expect(wrapper.find('[data-testid="create-intent-starts"]').exists()).toBe(false)
  })

  it('leads with building with AI, and the blank form comes after it', () => {
    const wrapper = mountWorkspace()

    const methodOrder = wrapper.findAll('[data-testid^="create-method-"]')
      .map(node => node.attributes('data-testid'))

    expect(methodOrder.slice(0, 2)).toEqual([
      'create-method-ai',
      'create-method-blank',
    ])
    expect(wrapper.get('[data-testid="create-method-blank"]').text())
      .not.toContain('forms.create.start.default_badge')
  })

  it('carries the remembered response experience into an explicit contact start', async () => {
    const wrapper = mountWorkspace()

    await wrapper.get('[data-testid="create-method-contact"]').trigger('click')

    expect(wrapper.emitted('start')?.at(-1)).toEqual([{
      method: 'contact',
      presentationStyle: 'classic',
    }])
  })

  it('emits blank as a distinct method and exposes real template navigation', async () => {
    // Left by the preference this screen no longer keeps. It must not choose.
    window.localStorage.setItem('formy:create-form-style:v2', 'focused')
    const wrapper = mountWorkspace()

    await wrapper.get('[data-testid="create-method-blank"]').trigger('click')

    expect(wrapper.emitted('start')?.at(-1)).toEqual([{
      method: 'blank',
      presentationStyle: 'classic',
    }])
    window.localStorage.clear()
    expect(wrapper.find('[data-testid="create-method-templates"]').exists()).toBe(true)
  })

  it('shows authenticated import but removes it from the guest workspace', () => {
    const authenticated = mountWorkspace()
    const guest = mountWorkspace({ isGuest: true })

    expect(authenticated.find('[data-testid="create-method-import"]').exists()).toBe(true)
    expect(guest.find('[data-testid="create-method-import"]').exists()).toBe(false)
    expect(guest.find('[data-testid="create-method-ai"]').exists()).toBe(false)
  })

  it('opens a deep-linked import with the requested provider selected', () => {
    const wrapper = mountWorkspace({
      initialMethod: 'import',
      initialImportSource: 'tally',
    })
    const importModal = wrapper.findComponent({ name: 'FormImportModal' })

    expect(importModal.props('modelValue')).toBe(true)
    expect(importModal.props('defaultSource')).toBe('tally')
  })

  it('hands AI off to the dedicated composer instead of expanding a panel here', async () => {
    const wrapper = mountWorkspace()
    const card = wrapper.get('[data-testid="create-method-ai"]')

    // The row navigates to a screen of its own, so it must not claim to be a
    // collapsed disclosure that expands in place.
    expect(card.attributes('aria-expanded')).toBeUndefined()

    await card.trigger('click')

    expect(wrapper.emitted('ai')).toHaveLength(1)
    expect(wrapper.emitted('ai')![0][0]).toEqual({ presentationStyle: 'classic' })
    expect(wrapper.find('textarea').exists()).toBe(false)
  })

  it('hands off even when the plan excludes AI, so the composer can make the case', async () => {
    // A locked plan used to dead-end here. The composer owns that story now:
    // it explains what AI does and offers the upgrade in context.
    workspace.value = { features: { ai_generation: false } }
    const wrapper = mountWorkspace()

    await wrapper.get('[data-testid="create-method-ai"]').trigger('click')

    expect(wrapper.emitted('ai')).toHaveLength(1)
  })

  /**
   * The chooser used to sit beside a response-style picker and a live sample
   * form. Asking how answers should be *presented* before a single question
   * exists is a decision without a subject, and a fillable demo invited people
   * to fill in a form instead of building one. Both are gone, and the start
   * event carries the default rather than anything remembered.
   */
  it('offers starting points only — no style picker and nothing to fill in', () => {
    const wrapper = mountWorkspace()

    expect(wrapper.find('[data-testid="create-preview-toggle"]').exists()).toBe(false)
    expect(wrapper.findAll('input[type="radio"]')).toHaveLength(0)
    expect(wrapper.find('input, textarea').exists()).toBe(false)
  })

  it('returns to the dashboard only through the explicit back action', async () => {
    const wrapper = mountWorkspace()
    await wrapper.get('header button').trigger('click')
    expect(wrapper.emitted('cancel')).toHaveLength(1)
  })
})

/**
 * Forced colors drop box shadows and backgrounds. A focus mark made only of
 * them, as the rows' and the back button's inset ring and the starting
 * points' ring were, leaves nothing there, so each has an outline in the
 * house focus token, which forced colors make Highlight.
 */
describe('CreateFormStartWorkspace focus marks', () => {
  const source = readFileSync(resolve(__dirname, '../../components/pages/forms/create/CreateFormStartWorkspace.vue'), 'utf8')
  const style = source.slice(source.indexOf('<style'))
  const rule = (selector: string, from = style) => {
    const at = from.indexOf(`${selector} {`)
    expect(at, selector).toBeGreaterThan(-1)
    return from.slice(at, from.indexOf('}', at))
  }

  it('keeps a starting point\'s ring and adds an outline that only forced colors draw', () => {
    const focus = rule('.create-method:focus-visible')
    expect(focus).toContain('outline: 2px solid transparent;')
    expect(focus).toContain('box-shadow: 0 0 0 4px var(--color-focus-ring);')
    const forced = style.slice(style.indexOf('@media (forced-colors: active)'))
    expect(rule('.create-method:focus-visible', forced)).toContain('outline-color: var(--color-focus-ring);')
  })

  it('shows a starting point\'s ring at once, easing only the hover lift', () => {
    expect(rule('.create-method:focus-visible')).toContain('transition-property: transform;')
  })

  it('marks a row and the back button with an outline inside them, in the token', () => {
    const focus = rule('.create-row:focus-visible,\n.create-start__leave:focus-visible')
    expect(focus).toContain('outline: 2px solid var(--color-focus-ring);')
    expect(focus).toContain('outline-offset: -2px;')
    expect(focus).toContain('box-shadow: none;')
  })

  it('rounds the first and last rows to the list\'s inner corners, so its clip does not cut the outline', () => {
    expect(source).toContain('class="mt-2.5 divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200 bg-white"')
    const first = rule('.create-row:first-child')
    expect(first).toContain('border-start-start-radius: calc(1rem - 1px);')
    expect(first).toContain('border-start-end-radius: calc(1rem - 1px);')
    const last = rule('.create-row:last-child')
    expect(last).toContain('border-end-start-radius: calc(1rem - 1px);')
    expect(last).toContain('border-end-end-radius: calc(1rem - 1px);')
  })

  it('draws every focus mark on the page from the token', () => {
    expect(rule('.create-intent:focus-visible')).toContain('outline: 2px solid var(--color-focus-ring);')
    expect(style).not.toMatch(/outline:\s*none/)
    expect(style).not.toMatch(/outline(-color)?:[^;]*--color-brand-/)
  })
})
