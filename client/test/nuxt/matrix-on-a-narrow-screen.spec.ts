import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import MatrixInput from '../../components/forms/heavy/MatrixInput.vue'
import { matrixInputTheme } from '../../lib/forms/themes/matrix-input.theme.js'

/**
 * A matrix with six columns is wider than a phone, so its container scrolls
 * sideways. Measured on a 360px screen, scrolled to the far end: every row
 * label sat completely outside the viewport — `visiblePx: 0` for all three —
 * leaving a grid of unlabelled radio buttons. Nothing told the respondent
 * which question each row was asking, so answering the wrong row was not a
 * mistake they could notice.
 *
 * The row-label column is now pinned. That only works if it is opaque: the
 * cells sliding underneath would otherwise show straight through it.
 */

const ROWS = ['איכות השירות', 'יחס המחיר לתמורה', 'זמינות הצוות']
const COLUMNS = ['גרוע מאוד', 'גרוע', 'סביר', 'טוב', 'טוב מאוד', 'מצוין']

const mountMatrix = () =>
  mount(MatrixInput, {
    props: { name: 'm', rows: ROWS, columns: COLUMNS, label: 'מטריצה' },
    global: {
      mocks: {
        $t: (key: string, params?: Record<string, unknown>) =>
          params ? `${key}:${Object.values(params).join(',')}` : key,
      },
      stubs: { InputWrapper: { template: '<div><slot /></div>' } },
    },
  })

describe('a matrix that is wider than the screen', () => {
  it('scrolls rather than crushing six Hebrew column labels into 40px', () => {
    const container = mountMatrix().find('.overflow-x-auto')
    expect(container.exists()).toBe(true)
  })

  it('keeps the row label in place while the columns scroll under it', () => {
    const rows = mountMatrix().findAll('tr[role="radiogroup"]')
    expect(rows.length).toBe(ROWS.length)
    for (const row of rows) {
      const label = row.findAll('td')[0]
      expect(label.text()).not.toBe('')
      expect(label.classes()).toContain('sticky')
    }
  })

  it('pins the corner above the column headers, not beside them', () => {
    // The corner has to travel with the labels, or the header row slides out
    // of step with the body and the respondent reads the wrong column name.
    const corner = mountMatrix().find('thead tr').findAll('td')[0]
    expect(corner.classes()).toContain('sticky')
    expect(corner.classes()).toContain('z-20')
  })

  it('pins from the inline start, so it works in Hebrew', () => {
    // `left-0` would pin the wrong edge in an RTL form.
    expect(matrixInputTheme.slots.stickyCell).toMatch(/\bstart-0\b/)
    expect(matrixInputTheme.slots.stickyCell).not.toMatch(/\b(left|right)-0\b/)
  })

  it('gives every theme something opaque to pin with', () => {
    const themes = Object.keys(matrixInputTheme.variants.theme)
    expect(themes.length).toBeGreaterThan(1)
    for (const name of themes) {
      const sticky = matrixInputTheme.variants.theme[name].stickyCell
      expect(sticky, `${name} has no stickyCell background`).toBeTruthy()
      // `transparent` is transparent by design everywhere else; here it has to
      // borrow the card it sits on, or the table shows through the pinned column.
      expect(sticky, `${name} pins with a see-through background`).toMatch(/\bbg-(?!transparent\b)\S+/)
      expect(sticky).toMatch(/dark:bg-/)
    }
  })
})
