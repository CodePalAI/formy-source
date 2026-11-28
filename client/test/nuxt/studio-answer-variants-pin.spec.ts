import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import AnswerVariants from '~/components/studio/map/AnswerVariants.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import StudioAnswerLine from '~/components/studio/map/StudioAnswerLine.vue'

/**
 * FR1-01: what «שינוי בטפסים האלה…» acts on no longer depends on the window's
 * width. Beside the map (1280) the forms that mix wordings were pressed on
 * their own, under the answer (1024) nothing was, while their chip looked
 * pressed. Now nothing is pressed for the person at either width, and a press
 * keeps a wording's forms lit for the answer's actions, at both.
 */
const message = {
  id: 'msg-1',
  kind: 'question',
  documentIds: ['d1', 'd2', 'd3', 'd4'],
  variants: [
    { text: 'מספר זהות', count: 9, documents: 3, documentIds: ['d1', 'd2', 'd3'] },
    { text: 'ת.ז.', count: 2, documents: 2, documentIds: ['d3', 'd4'] },
  ],
  mixed: { count: 1, documentIds: ['d3'] },
}

describe('the wordings answer beside the map', () => {
  it('presses nothing on its own, and a press keeps the mixed forms for the actions', async () => {
    const wrapper = await mountSuspended(AnswerVariants, { props: { message }, global: { stubs: { UIcon: true } } })
    expect(wrapper.emitted('pin')).toBeUndefined()
    const mixed = wrapper.get('[data-testid="studio-answer-variant-mixed"]')
    expect(mixed.attributes('aria-pressed')).toBe('false')

    await mixed.trigger('click')
    expect(mixed.attributes('aria-pressed')).toBe('true')
    expect(wrapper.emitted('pin')?.at(-1)).toEqual([['d3']])
    await mixed.trigger('click')
    expect(wrapper.emitted('pin')?.at(-1)).toEqual([null])
  })
})

describe('the wordings answer under the map\'s top line (below 1280)', () => {
  const turn = { id: 'turn-1', phase: 'answered', message }

  it('shows its chips unpressed, and a press keeps that wording\'s forms for the actions', async () => {
    const wrapper = await mountSuspended(StudioAnswerLine, { props: { turn }, shallow: true })
    const mixed = wrapper.get('[data-testid="studio-answer-variant-chip-mixed"]')
    expect(mixed.attributes('aria-pressed')).toBe('false')
    expect(wrapper.emitted('pin-group')).toBeUndefined()

    await wrapper.get('[data-testid="studio-answer-variant-chip-1"]').trigger('click')
    expect(wrapper.get('[data-testid="studio-answer-variant-chip-1"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.emitted('pin-group')?.at(-1)).toEqual([['d3', 'd4']])
    // The pointer leaving keeps the pressed chip's forms lit, as the column does
    await wrapper.get('[data-testid="studio-answer-variant-chip-1"]').trigger('pointerleave')
    expect(wrapper.emitted('preview')?.at(-1)).toEqual([['d3', 'd4']])

    await wrapper.get('[data-testid="studio-answer-variant-chip-1"]').trigger('click')
    expect(wrapper.emitted('pin-group')?.at(-1)).toEqual([null])
  })
})

describe('a wording with no forms, and crossing 1280', () => {
  const empty = { ...message, id: 'msg-2', mixed: { count: 0, documentIds: [] }, variants: [...message.variants, { text: 'ת"ז', count: 0, documents: 0, documentIds: [] }] }

  it('offers no mixed chip or row with no forms, and never presses an empty wording', async () => {
    const line = await mountSuspended(StudioAnswerLine, { props: { turn: { id: 'turn-2', phase: 'answered', message: empty } }, shallow: true })
    expect(line.find('[data-testid="studio-answer-variant-chip-mixed"]').exists()).toBe(false)
    const none = line.get('[data-testid="studio-answer-variant-chip-2"]')
    expect(none.attributes('disabled')).toBeDefined()
    await none.trigger('click')
    expect(line.emitted('pin-group')).toBeUndefined()

    const column = await mountSuspended(AnswerVariants, { props: { message: empty }, global: { stubs: { UIcon: true } } })
    expect(column.find('[data-testid="studio-answer-variant-mixed"]').exists()).toBe(false)
    await column.get('[data-testid="studio-answer-variant-2"]').trigger('click')
    expect(column.emitted('pin')).toBeUndefined()
  })

  it('lets go of a pressed chip when the wordings move beside the map, and starts unpressed back under it', async () => {
    const line = await mountSuspended(StudioAnswerLine, { props: { turn: { id: 'turn-1', phase: 'answered', message }, variantsDocked: false }, shallow: true })
    await line.get('[data-testid="studio-answer-variant-chip-0"]').trigger('click')
    expect(line.emitted('pin-group')?.at(-1)).toEqual([['d1', 'd2', 'd3']])

    await line.setProps({ variantsDocked: true })
    expect(line.emitted('pin-group')?.at(-1)).toEqual([null])
    expect(line.emitted('preview')?.at(-1)).toEqual([null])

    await line.setProps({ variantsDocked: false })
    expect(line.get('[data-testid="studio-answer-variant-chip-0"]').attributes('aria-pressed')).toBe('false')
  })

  it('lets go of a pressed row when the column goes (below 1280)', async () => {
    const column = await mountSuspended(AnswerVariants, { props: { message }, global: { stubs: { UIcon: true } } })
    await column.get('[data-testid="studio-answer-variant-0"]').trigger('click')
    expect(column.emitted('pin')?.at(-1)).toEqual([['d1', 'd2', 'd3']])
    column.unmount()
    expect(column.emitted('pin')?.at(-1)).toEqual([null])
  })
})

describe('the wordings answer under the answer, read as every answer is (N-01, P3-a)', () => {
  it('leads with the forms it found, and offers the forms that mix wordings first', async () => {
    const asked = { ...message, id: 'msg-3', count: 4, query: { variants_of: ['מספר זהות', 'ת.ז.'], all: [], any: [], filters: {} } }
    const line = await mountSuspended(StudioAnswerLine, { props: { turn: { id: 'turn-3', phase: 'answered', message: asked } }, shallow: true })
    expect(line.get('.answer-headline').text().startsWith('studio.answer.wordings_found')).toBe(true)
    const chips = line.findAll('.answer-variants > li')
    expect(chips[0].find('[data-testid="studio-answer-variant-chip-mixed"]').exists()).toBe(true)
    expect(chips[1].find('[data-testid="studio-answer-variant-chip-0"]').exists()).toBe(true)
  })
})
