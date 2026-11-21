import { describe, expect, it, vi } from 'vitest'
import { reactive, ref, nextTick } from 'vue'
import { useFormManager } from '../../lib/forms/composables/useFormManager'

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))

// The payment composable pulls in the Stripe helper, which imports `useI18n`
// from `#imports` — unavailable in the test build. Nothing here touches
// payments.
vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))

/**
 * The editor preview keeps one form manager alive while the author edits the
 * structure. Deleting a page break shrinks the page count under a preview that
 * may be sitting on a later page — the manager has to follow, or the preview
 * renders an empty page with no way back.
 */
const pageBreak = (id: string) => ({ id, type: 'nf-page-break', name: 'Page Break' })
const textField = (id: string) => ({ id, type: 'text', name: id })

const setup = () => {
  const config = reactive({
    id: 1,
    definition_revision: 1,
    slug: 'paged-form',
    properties: [
      textField('a'),
      pageBreak('pb_1'),
      textField('b'),
      pageBreak('pb_2'),
      textField('c'),
    ],
  })
  const manager = useFormManager(config)
  return { config, manager }
}

describe('page count changes while a form is mounted', () => {
  it('clamps the current page when a page break is deleted', async () => {
    const { config, manager } = setup()
    await manager.initialize({ eagerStructure: true })

    manager.state.currentPage = 2
    expect(manager.structure.value.pageCount.value).toBe(3)

    // Author deletes the last page break, in place, the way the editor does.
    config.properties.splice(3, 1)
    await nextTick()

    expect(manager.structure.value.pageCount.value).toBe(2)
    expect(manager.state.currentPage).toBe(1)
    expect(manager.structure.value.getPageFields(manager.state.currentPage).length)
      .toBeGreaterThan(0)
  })

  it('leaves a still-valid page alone', async () => {
    const { config, manager } = setup()
    await manager.initialize({ eagerStructure: true })

    manager.state.currentPage = 1
    config.properties.push(textField('d'))
    await nextTick()

    expect(manager.state.currentPage).toBe(1)
  })

  it('uses classic page structure for PDF-backed forms even if a stale draft still says focused', async () => {
    const config = reactive({
      slug: 'pdf-backed',
      presentation_style: 'focused',
      properties: [textField('a'), textField('b')],
      document_template: { source_id: 'original' } as object | null,
    })
    const manager = useFormManager(config, 'preview')
    await manager.initialize({ eagerStructure: true })
    expect(manager.structure.value.pageCount.value).toBe(1)
    expect(manager.structure.value.getPageFields(0)).toHaveLength(2)
    config.document_template = null
    await nextTick()
    expect(manager.structure.value.pageCount.value).toBe(2)
  })
})
