// @vitest-environment nuxt
import { beforeEach, describe, expect, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt test project.
import CreateMethodStep from '../../components/pages/forms/create/wizard/CreateMethodStep.vue'

/**
 * A visitor who arrived on a template link has already chosen how to start.
 * On a phone the template row sat third, below the fold, under AI and blank,
 * on the screen where most first sessions ended.
 */
const template = { slug: 'gym-health-declaration-form-template', name: 'הצהרת בריאות למתאמנים', short_description: 'שאלון בריאות וחתימה' }

async function rowOrder(props: Record<string, unknown>) {
  const wrapper = await mountSuspended(CreateMethodStep, { props })
  return wrapper.findAll('button.method').map(button => ({
    id: button.attributes('data-testid'),
    lead: button.classes().includes('method--lead'),
  }))
}

describe('creation method order', () => {
  it('leads with the template the visitor arrived with, as the recommendation', async () => {
    const rows = await rowOrder({ aiAvailable: true, template, templateState: 'ready' })

    expect(rows.map(row => row.id)).toEqual(['create-method-predefined', 'create-method-ai', 'create-method-document', 'create-method-blank'])
    expect(rows[0].lead).toBe(true)
    expect(rows[1].lead).toBe(false)
  })

  it('keeps the template first while it is still loading', async () => {
    const rows = await rowOrder({ aiAvailable: true, template: null, templateState: 'pending' })

    expect(rows[0].id).toBe('create-method-predefined')
  })

  it('keeps AI first for a visit that brought no template', async () => {
    const rows = await rowOrder({ aiAvailable: true, template: null, templateState: 'none' })

    expect(rows.map(row => row.id)).toEqual(['create-method-ai', 'create-method-document', 'create-method-blank', 'create-method-predefined'])
    expect(rows[0].lead).toBe(true)
  })
})

/**
 * Someone who read an audience page (fitness, real estate, schools) before
 * signing up used to land on this screen with that context gone.
 */
describe('templates for the audience the visitor came from', () => {
  beforeEach(() => localStorage.clear())

  function rememberFitness() {
    localStorage.setItem('formy:solution-intent', JSON.stringify({
      slug: 'fitness-forms',
      at: Date.now(),
      templates: [
        { slug: 'gym-health-declaration-form-template', label: 'הצהרת בריאות למתאמן' },
        { slug: 'personal-trainer-agreement-form-template', label: 'הסכם אימון אישי' },
      ],
    }))
  }

  it('offers them as a line of links under the ways to start', async () => {
    rememberFitness()
    const wrapper = await mountSuspended(CreateMethodStep, { props: { aiAvailable: true, template: null, templateState: 'none' } })
    await flushPromises()

    const line = wrapper.get('[data-testid="create-intent-starts"]')
    expect(line.text()).toContain('הצהרת בריאות למתאמן')
    expect(line.text()).toContain('הסכם אימון אישי')
    expect(line.get('[data-testid="create-intent-gym-health-declaration-form-template"]').attributes('href'))
      .toBe('/forms/create?template=gym-health-declaration-form-template&ref=forms_create_intent')
    expect(wrapper.findAll('button.method')).toHaveLength(4)
  })

  it('stays out of the way of a visit that already brought a template', async () => {
    rememberFitness()
    const wrapper = await mountSuspended(CreateMethodStep, { props: { aiAvailable: true, template, templateState: 'ready' } })
    await flushPromises()

    expect(wrapper.find('[data-testid="create-intent-starts"]').exists()).toBe(false)
  })

  it('shows nothing without a remembered audience', async () => {
    const wrapper = await mountSuspended(CreateMethodStep, { props: { aiAvailable: true, template: null, templateState: 'none' } })
    await flushPromises()

    expect(wrapper.find('[data-testid="create-intent-starts"]').exists()).toBe(false)
  })
})

/**
 * "I have an existing form" opens the file picker on the first click, checks
 * the file where the row is, and hands a readable one to the page.
 */
describe('starting from an existing document', () => {
  async function mountStep(props: Record<string, unknown> = {}) {
    return mountSuspended(CreateMethodStep, { props: { aiAvailable: true, templateState: 'none', ...props } })
  }

  function choose(wrapper: Awaited<ReturnType<typeof mountStep>>, file: File) {
    const input = wrapper.get('[data-testid="create-method-document-input"]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    return input.trigger('change')
  }

  it('hands a spreadsheet to the page', async () => {
    const wrapper = await mountStep()
    const file = new File(['name,phone'], 'intake.xlsx', { type: 'application/octet-stream' })

    await choose(wrapper, file)

    expect(wrapper.emitted('document')?.[0]).toEqual([file])
    expect(wrapper.emitted('choose')).toBeUndefined()
  })

  it('refuses a file it cannot read beside the row, before anything uploads', async () => {
    const wrapper = await mountStep()

    await choose(wrapper, new File(['x'], 'form.pages', { type: 'application/x-iwork-pages-sffpages' }))

    expect(wrapper.emitted('document')).toBeUndefined()
    expect(wrapper.get('[data-testid="create-method-document-error"]').text()).toMatch(/PDF|document_unsupported/)
  })

  it('is closed with the AI row when generation is not available', async () => {
    const wrapper = await mountStep({ aiAvailable: false })

    expect(wrapper.get('[data-testid="create-method-document"]').attributes('disabled')).toBeDefined()
  })
})
