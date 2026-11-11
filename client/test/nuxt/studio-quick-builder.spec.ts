import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'

/**
 * The quick builder's preview and its declaration (post-demo):
 * - a preview refused as too many at once (429) is asked once more after
 *   the server's `Retry-After`, the page «מעדכנים…» meanwhile, as the API's
 *   own words promise («התצוגה המקדימה תתעדכן בעוד כמה שניות»);
 * - with a footer from a file the gender note is not printed, but it still
 *   sets the declaration's wording: the choice is offered beside the
 *   declaration.
 */
const api = vi.hoisted(() => ({ quickPreview: vi.fn() }))
vi.mock('~/api/studio', () => ({
  studioApi: { templates: { quickPreview: api.quickPreview, quickDescribe: vi.fn(), importCrop: vi.fn(), uploadAsset: vi.fn() } },
}))

// @ts-expect-error SFC import transformed by Nuxt Vitest
import TemplateQuickBuilder from '~/components/studio/templates/TemplateQuickBuilder.vue'

const stubs = {
  QuickPageStage: {
    props: ['url', 'pending', 'error', 'regions'],
    emits: ['retry'],
    template: '<div data-testid="stage" :data-pending="String(pending)" :data-error="String(error)" :data-url="url || \'\'"><button type="button" data-testid="stage-retry" @click="$emit(\'retry\')" /></div>',
  },
  QuickPageThumb: true,
  QuickImportSheet: true,
  UTextarea: { props: ['modelValue', 'placeholder'], template: '<textarea :placeholder="placeholder" :value="modelValue" />' },
}

const page = { pages: [{ page: 1, url: 'data:image/png;base64,AAAA' }], parts: [] }

function refused(seconds = '3') {
  return Object.assign(new Error('Too Many Requests'), {
    status: 429,
    data: { message: 'הרבה שינויים בבת אחת – התצוגה המקדימה תתעדכן בעוד כמה שניות.', code: 'too_many_drawings', pages: [] },
    response: { headers: new Headers({ 'Retry-After': seconds }) },
  })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the quick builder\'s preview refused as too many at once (429)', () => {
  async function builder() {
    // Mounted with no workspace (no preview yet), then given one: the preview is asked under fake timers
    const wrapper = await mountSuspended(TemplateQuickBuilder, { props: { workspaceId: null, initialFields: { org_name_he: 'המחלקה' } }, global: { stubs } })
    vi.useFakeTimers()
    await wrapper.setProps({ workspaceId: 7 })
    await flushPromises()
    return wrapper
  }

  it('asks once more after the server\'s wait, the page updating meanwhile, never an error line', async () => {
    api.quickPreview.mockReset().mockRejectedValueOnce(refused('3')).mockResolvedValueOnce(page)
    const wrapper = await builder()
    const stage = () => wrapper.get('[data-testid="stage"]')

    expect(api.quickPreview).toHaveBeenCalledTimes(1)
    expect(stage().attributes('data-error')).toBe('false')
    expect(stage().attributes('data-pending')).toBe('true')

    await vi.advanceTimersByTimeAsync(2900)
    expect(api.quickPreview).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    await flushPromises()
    expect(api.quickPreview).toHaveBeenCalledTimes(2)
    expect(stage().attributes('data-url')).toBe('data:image/png;base64,AAAA')
    expect(stage().attributes('data-error')).toBe('false')
    expect(stage().attributes('data-pending')).toBe('false')
  })

  it('says it could not update when refused again, and asks no more by itself', async () => {
    api.quickPreview.mockReset().mockRejectedValueOnce(refused('2')).mockRejectedValueOnce(refused('2'))
    const wrapper = await builder()
    await vi.advanceTimersByTimeAsync(2100)
    await flushPromises()
    expect(api.quickPreview).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="stage"]').attributes('data-error')).toBe('true')
    expect(wrapper.get('[data-testid="stage"]').attributes('data-pending')).toBe('false')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(api.quickPreview).toHaveBeenCalledTimes(2)
  })

  it('lets an earlier failure\'s line give way while it waits, and a click meanwhile asks nothing more', async () => {
    const failed = Object.assign(new Error('Internal Server Error'), { status: 500, data: { message: 'שגיאה' } })
    api.quickPreview.mockReset().mockRejectedValueOnce(failed).mockRejectedValueOnce(refused('2')).mockResolvedValueOnce(page)
    const wrapper = await builder()
    const stage = () => wrapper.get('[data-testid="stage"]')
    expect(stage().attributes('data-error')).toBe('true')

    await wrapper.get('[data-testid="stage-retry"]').trigger('click')
    await flushPromises()
    expect(api.quickPreview).toHaveBeenCalledTimes(2)
    expect(stage().attributes('data-error')).toBe('false')
    expect(stage().attributes('data-pending')).toBe('true')

    await wrapper.get('[data-testid="stage-retry"]').trigger('click')
    await flushPromises()
    expect(api.quickPreview).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(2100)
    await flushPromises()
    expect(api.quickPreview).toHaveBeenCalledTimes(3)
    expect(stage().attributes('data-url')).toBe('data:image/png;base64,AAAA')
    expect(stage().attributes('data-error')).toBe('false')
    expect(stage().attributes('data-pending')).toBe('false')
  })

  it('stops waiting when the workspace goes, and asks afresh when one is back', async () => {
    api.quickPreview.mockReset().mockRejectedValueOnce(refused('2')).mockResolvedValueOnce(page)
    const wrapper = await builder()
    const stage = () => wrapper.get('[data-testid="stage"]')
    await wrapper.setProps({ workspaceId: null })
    await vi.advanceTimersByTimeAsync(2100)
    await flushPromises()
    expect(api.quickPreview).toHaveBeenCalledTimes(1)
    expect(stage().attributes('data-pending')).toBe('false')

    await wrapper.setProps({ workspaceId: 8 })
    await flushPromises()
    expect(api.quickPreview).toHaveBeenCalledTimes(2)
    expect(api.quickPreview.mock.calls[1][0]).toBe(8)
    expect(stage().attributes('data-url')).toBe('data:image/png;base64,AAAA')
    expect(stage().attributes('data-pending')).toBe('false')
  })

  it('sends a change made during the wait with the one more ask, asking nothing before it', async () => {
    api.quickPreview.mockReset().mockRejectedValueOnce(refused('3')).mockResolvedValueOnce(page)
    const wrapper = await builder()
    const other = wrapper.findAll('input[name="studio-quick-font"]').find(input => !(input.element as HTMLInputElement).checked)!
    const chosen = (other.element as HTMLInputElement).value
    expect(api.quickPreview.mock.calls[0][1].font).not.toBe(chosen)

    await other.setValue(true)
    // The change's own wait (700 ms) passes inside the server's: nothing is asked meanwhile
    await vi.advanceTimersByTimeAsync(1500)
    expect(api.quickPreview).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1600)
    await flushPromises()
    expect(api.quickPreview).toHaveBeenCalledTimes(2)
    expect(api.quickPreview.mock.calls[1][1]).toMatchObject({ font: chosen })
  })

  it('asks nothing more once the builder is gone', async () => {
    api.quickPreview.mockReset().mockRejectedValueOnce(refused('2')).mockResolvedValueOnce(page)
    const wrapper = await builder()
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.quickPreview).toHaveBeenCalledTimes(1)
  })
})

describe('the declaration\'s wording with a footer from a file', () => {
  const placeholder = (wrapper: { get: (selector: string) => { attributes: (name: string) => string | undefined } }) => wrapper.get('[data-testid="studio-template-quick-declaration"]').attributes('placeholder')

  it('offers it beside the declaration, and the choice sets the usual declaration\'s words', async () => {
    api.quickPreview.mockReset().mockResolvedValue(page)
    const wrapper = await mountSuspended(TemplateQuickBuilder, {
      props: { workspaceId: null, initialFields: { org_name_he: 'המחלקה', footer_image_asset_id: 'asset-1', footer_image_name: 'תבנית.pdf', gender_note: true } },
      global: { stubs },
    })
    const wording = wrapper.get('[data-testid="studio-template-quick-declaration-wording"]')
    const masculine = wording.get('[data-testid="studio-template-quick-declaration-wording-masculine"]')
    const inclusive = wording.get('[data-testid="studio-template-quick-declaration-wording-inclusive"]')
    expect((masculine.element as HTMLInputElement).checked).toBe(true)
    expect(placeholder(wrapper)).toBe('studio.templates.builder.declaration_default_m')
    expect(wording.text()).toContain('studio.templates.builder.declaration_wording_hint')
    // Its legend is its own, not the declaration's box's label
    expect(wording.get('legend').text()).toBe('studio.templates.builder.declaration_wording')

    await inclusive.setValue(true)
    expect((inclusive.element as HTMLInputElement).checked).toBe(true)
    expect(placeholder(wrapper)).toBe('studio.templates.builder.declaration_default')
    // The footer's own switch stays hidden: the note is not printed over a file's footer
    expect(wrapper.find('[data-testid="studio-template-quick-gender-note"]').exists()).toBe(false)
  })

  it('keeps the switch in the footer for a built footer, and offers nothing over a declaration of one\'s own', async () => {
    api.quickPreview.mockReset().mockResolvedValue(page)
    const built = await mountSuspended(TemplateQuickBuilder, { props: { workspaceId: null, initialFields: { org_name_he: 'המחלקה' } }, global: { stubs } })
    expect(built.find('[data-testid="studio-template-quick-declaration-wording"]').exists()).toBe(false)
    expect(built.find('[data-testid="studio-template-quick-gender-note"]').exists()).toBe(true)

    const own = await mountSuspended(TemplateQuickBuilder, {
      props: { workspaceId: null, initialFields: { org_name_he: 'המחלקה', footer_image_asset_id: 'asset-1', declaration_he: 'אני מאשר את הפרטים.' } },
      global: { stubs },
    })
    expect(own.find('[data-testid="studio-template-quick-declaration-wording"]').exists()).toBe(false)
  })
})
