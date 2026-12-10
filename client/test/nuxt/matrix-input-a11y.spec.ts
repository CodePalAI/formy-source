import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import MatrixInput from '../../components/forms/heavy/MatrixInput.vue'

/**
 * Each cell of a matrix question is a `<td role="radio">` whose only content is
 * a `RadioButtonIcon` SVG. An icon carries no text, so every one of those
 * radios shipped with no accessible name: a screen reader announced a row of
 * identical, unlabelled radio buttons and the user could not tell which column
 * — "מסכים", "לא מסכים" — they were about to choose.
 *
 * The row `<tr>` is a `radiogroup` and already names the *question*, so the
 * missing half is the column. Naming the cell with its column label makes the
 * pair announce as "<row group> … <column> radio button".
 *
 * axe reports this as `aria-toggle-field-name`. It only reproduces on a
 * rendered form, so it survived every source-level review and only surfaced
 * when a real template page was swept in a browser.
 */

const ROWS = ['איכות התוכן', 'קצב ההדרכה']
const COLUMNS = ['לא מסכים', 'ניטרלי', 'מסכים']

async function mountMatrix(props: Record<string, unknown> = {}, attach = false) {
  return mount(MatrixInput, {
    props: { name: 'satisfaction', rows: ROWS, columns: COLUMNS, ...props },
    attachTo: attach ? document.body : undefined,
    global: {
      mocks: {
        $t: (key: string, params?: Record<string, unknown>) =>
          params ? `${key}:${Object.values(params).join(',')}` : key,
      },
      stubs: {
        InputWrapper: {
          template: '<div><slot name="label" /><slot /><slot name="help" /><slot name="error" /></div>',
        },
        Icon: true,
      },
      provide: {
        form: undefined,
      },
    },
  })
}

describe('MatrixInput accessible names', () => {
  it('names every radio cell with its column', async () => {
    const wrapper = await mountMatrix()
    const radios = wrapper.findAll('[role="radio"]')

    expect(radios).toHaveLength(ROWS.length * COLUMNS.length)
    for (const radio of radios) {
      const name = radio.attributes('aria-label')
      expect(name, 'matrix radio cell shipped with no accessible name').toBeTruthy()
      expect(COLUMNS).toContain(name)
    }
  })

  it('keeps the row radiogroup naming the question', async () => {
    const wrapper = await mountMatrix()
    const groups = wrapper.findAll('[role="radiogroup"]')

    expect(groups).toHaveLength(ROWS.length)
    for (const group of groups) {
      expect(group.attributes('aria-label')).toBeTruthy()
    }
  })

  it('gives each row a full set of distinctly named options', async () => {
    const wrapper = await mountMatrix()

    for (const group of wrapper.findAll('[role="radiogroup"]')) {
      const names = group.findAll('[role="radio"]').map((r) => r.attributes('aria-label'))
      expect(new Set(names).size, 'two options in one row share a name').toBe(COLUMNS.length)
    }
  })
})

/**
 * Each row is a `radiogroup`, so it should behave like one: a single tab stop
 * per row, with the arrow keys moving between the options inside it. The
 * component previously put `tabindex="0"` on every cell, which cost a keyboard
 * user 25 tab stops to cross a 5x5 matrix, and bound no arrow keys at all —
 * unlike its siblings ScaleInput and RatingInput, which both rove.
 */
describe('MatrixInput keyboard navigation', () => {
  const tabIndexes = (wrapper: Awaited<ReturnType<typeof mountMatrix>>) =>
    wrapper.findAll('[role="radiogroup"]').map((group) =>
      group.findAll('[role="radio"]').map((cell) => cell.attributes('tabindex')),
    )

  it('exposes exactly one tab stop per row', async () => {
    const wrapper = await mountMatrix()

    for (const row of tabIndexes(wrapper)) {
      expect(row.filter((t) => t === '0')).toHaveLength(1)
    }
  })

  it('defaults the tab stop to the first option of an unanswered row', async () => {
    const wrapper = await mountMatrix()

    for (const row of tabIndexes(wrapper)) {
      expect(row).toEqual(['0', '-1', '-1'])
    }
  })

  it('moves the tab stop onto the chosen answer', async () => {
    const wrapper = await mountMatrix({ modelValue: { [ROWS[0]]: COLUMNS[2] } })

    expect(tabIndexes(wrapper)[0]).toEqual(['-1', '-1', '0'])
    expect(tabIndexes(wrapper)[1]).toEqual(['0', '-1', '-1'])
  })

  it('takes the whole matrix out of the tab order when disabled', async () => {
    const wrapper = await mountMatrix({ disabled: true })

    for (const row of tabIndexes(wrapper)) {
      expect(row.every((t) => t === '-1')).toBe(true)
    }
  })

  it('walks columns with the arrow keys, following the reading direction', async () => {
    document.documentElement.setAttribute('dir', 'rtl')
    const wrapper = await mountMatrix({}, true)
    const cells = wrapper.findAll('[role="radio"]')

    // RTL: columns paint right-to-left, so ArrowLeft advances to the next one.
    await cells[0].trigger('keydown', { key: 'ArrowLeft' })
    expect(document.activeElement?.getAttribute('data-matrix-cell')).toBe('0-1')

    await cells[1].trigger('keydown', { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('data-matrix-cell')).toBe('0-0')

    document.documentElement.setAttribute('dir', 'ltr')
    await cells[0].trigger('keydown', { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('data-matrix-cell')).toBe('0-1')

    document.documentElement.removeAttribute('dir')
    wrapper.unmount()
  })

  it('walks rows with up/down and jumps to the ends with home/end', async () => {
    const wrapper = await mountMatrix({}, true)
    const cells = wrapper.findAll('[role="radio"]')

    await cells[0].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement?.getAttribute('data-matrix-cell')).toBe('1-0')

    await cells[0].trigger('keydown', { key: 'End' })
    expect(document.activeElement?.getAttribute('data-matrix-cell')).toBe('0-2')

    await cells[2].trigger('keydown', { key: 'Home' })
    expect(document.activeElement?.getAttribute('data-matrix-cell')).toBe('0-0')

    wrapper.unmount()
  })

  it('does not select on arrow, only on enter and space', async () => {
    const wrapper = await mountMatrix({}, true)
    const cells = wrapper.findAll('[role="radio"]')
    // The component normalises a null value to {} on mount, which emits once.
    const before = wrapper.emitted('update:modelValue')?.length ?? 0

    await cells[1].trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.emitted('update:modelValue')?.length ?? 0).toBe(before)

    await cells[1].trigger('keydown', { key: ' ' })
    const emitted = wrapper.emitted('update:modelValue')
    expect(emitted?.length ?? 0).toBeGreaterThan(before)
    expect(emitted?.at(-1)?.[0]).toEqual({ [ROWS[0]]: COLUMNS[1] })

    wrapper.unmount()
  })

  it('stops at the edges instead of wrapping', async () => {
    const wrapper = await mountMatrix({}, true)
    const cells = wrapper.findAll('[role="radio"]')

    ;(cells[0].element as HTMLElement).focus()
    await cells[0].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement?.getAttribute('data-matrix-cell')).toBe('0-0')

    ;(cells[2].element as HTMLElement).focus()
    await cells[2].trigger('keydown', { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('data-matrix-cell')).toBe('0-2')

    wrapper.unmount()
  })
})

/**
 * The matrix sits in an `overflow-x-auto` container, which on a narrow screen
 * is a scrollable region. While the matrix is live its cells make that region
 * keyboard-reachable, but a disabled matrix — a closed form, or any form
 * mid-submit — takes every cell out of the tab order and would strand the
 * scroller with no focusable content at all. axe calls that
 * `scrollable-region-focusable`; a user could see a clipped table and have no
 * key that scrolls it.
 */
describe('MatrixInput scroll container', () => {
  const container = (wrapper: Awaited<ReturnType<typeof mountMatrix>>) =>
    wrapper.find('.overflow-x-auto')

  it('does not add a redundant tab stop while the cells are reachable', async () => {
    const wrapper = await mountMatrix()

    expect(container(wrapper).exists()).toBe(true)
    expect(container(wrapper).attributes('tabindex')).toBeUndefined()
  })

  it('keeps the scroller keyboard-reachable when the matrix is disabled', async () => {
    const wrapper = await mountMatrix({ disabled: true })

    expect(container(wrapper).attributes('tabindex')).toBe('0')
    expect(
      wrapper.findAll('[role="radio"]').every((c) => c.attributes('tabindex') === '-1'),
    ).toBe(true)
  })
})

/**
 * The corner cell above the row labels heads nothing. It shipped as a `<th>`,
 * and an empty header is an unnamed one — axe calls it `empty-table-header`,
 * and a screen reader reading the table hears a blank column header. Every
 * other header in this table is already a `<td>`, so the `<th>` was accidental.
 */
describe('MatrixInput table semantics', () => {
  it('has no empty header cell', async () => {
    const wrapper = await mountMatrix()

    for (const th of wrapper.findAll('th')) {
      expect(th.text().trim(), 'empty <th> is an unnamed column header').not.toBe('')
    }
  })

  it('still renders a header cell per column', async () => {
    const wrapper = await mountMatrix()
    const headerRow = wrapper.find('thead tr')

    expect(headerRow.findAll('td')).toHaveLength(COLUMNS.length + 1)
    for (const column of COLUMNS) {
      expect(headerRow.text()).toContain(column)
    }
  })
})
