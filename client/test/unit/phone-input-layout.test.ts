import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  PHONE_STACK_WIDTH_PX,
  PHONE_DIAL_CODE_WIDTH_PX,
  isPhoneStacked,
  showPhoneDialCode,
  phoneGridColumnsClass,
  phoneCountrySelectClass,
  phoneCountrySelectInputClass,
  phoneNumberInputClass,
  phonePlaceholderClass
} from '../../lib/forms/phone-input-layout.js'

/**
 * A phone field is two controls sharing one box. It used to be laid out as
 * `grid-cols-[auto_minmax(0,1fr)]` with a fixed `w-[120px]` country selector,
 * which is exactly backwards: `auto` guaranteed the *selector* its full width
 * while `minmax(0,1fr)` let the *number* collapse. Measured on a live form at
 * a third width that left 11px of typing area, so a customer could not read
 * back the number they had just entered.
 *
 * These tests pin the inverted rule — the number keeps a floor, the selector
 * yields, and below the point where both stop fitting they stack — at the real
 * column widths the public form grid produces.
 */

/** Widths the public form grid actually produces, at the widest form size. */
const COLUMN_WIDTHS = {
  full: 672,
  half: 336,
  third: 224,
  quarter: 168
}

describe('phone field layout thresholds', () => {
  it('treats an unmeasured width as side by side, not stacked', () => {
    // 0 is what SSR and the first client paint report. Falling through to the
    // stacked layout there would make every phone field on every form jump.
    for (const width of [0, undefined, null, NaN]) {
      expect(isPhoneStacked(width as number)).toBe(false)
      expect(showPhoneDialCode(width as number)).toBe(true)
      expect(phoneGridColumnsClass(width as number, 'default')).toContain('minmax(8.5rem,1fr)')
    }
  })

  it('never stacks a negative or nonsense width', () => {
    expect(isPhoneStacked(-100)).toBe(false)
  })

  it('stacks strictly below the threshold and not at it', () => {
    expect(isPhoneStacked(PHONE_STACK_WIDTH_PX - 1)).toBe(true)
    expect(isPhoneStacked(PHONE_STACK_WIDTH_PX)).toBe(false)
    expect(isPhoneStacked(PHONE_STACK_WIDTH_PX + 1)).toBe(false)
  })

  it('hides the dial code strictly below its own threshold', () => {
    expect(showPhoneDialCode(PHONE_DIAL_CODE_WIDTH_PX)).toBe(true)
    expect(showPhoneDialCode(PHONE_DIAL_CODE_WIDTH_PX - 1)).toBe(false)
  })

  it('shows the dial code again once stacked, where there is room for it', () => {
    // Between the two thresholds the selector is a sliver, so the flag carries
    // the country alone. Stacked, the selector is full width again.
    expect(showPhoneDialCode(200)).toBe(false)
    expect(showPhoneDialCode(150)).toBe(true)
  })
})

describe('phone field layout at real column widths', () => {
  it('keeps the number a floor at a third width, the width that broke', () => {
    // The reported case. Previously: 11px of typing area.
    expect(isPhoneStacked(COLUMN_WIDTHS.third)).toBe(false)
    expect(phoneGridColumnsClass(COLUMN_WIDTHS.third, 'default')).toContain('minmax(8.5rem,1fr)')
    expect(phoneCountrySelectClass(COLUMN_WIDTHS.third, 'w-[120px]')).toContain('max-w-full')
  })

  it('stacks at a quarter width, where side by side cannot fit', () => {
    expect(isPhoneStacked(COLUMN_WIDTHS.quarter)).toBe(true)
    expect(phoneGridColumnsClass(COLUMN_WIDTHS.quarter, 'default')).toBe('grid-cols-1 gap-1')
  })

  it.each([COLUMN_WIDTHS.full, COLUMN_WIDTHS.half])('stays side by side at %ipx', (width) => {
    expect(isPhoneStacked(width)).toBe(false)
    expect(showPhoneDialCode(width)).toBe(true)
  })
})

describe('phone field joined-control styling', () => {
  it('joins the two controls only while they are side by side', () => {
    expect(phoneCountrySelectInputClass(COLUMN_WIDTHS.third, 'default')).toBe('!rounded-r-none')
    expect(phoneNumberInputClass(COLUMN_WIDTHS.third)).toBe('border-s-0 !rounded-s-none')
  })

  it('restores each control its own radius and border once stacked', () => {
    // Stacked, a squared-off inner edge points at a neighbour that is no
    // longer there.
    expect(phoneCountrySelectInputClass(COLUMN_WIDTHS.quarter, 'default')).toBe('')
    expect(phoneNumberInputClass(COLUMN_WIDTHS.quarter)).toBe('')
  })

  it('leaves the transparent theme squared at every width', () => {
    for (const width of Object.values(COLUMN_WIDTHS)) {
      expect(phoneCountrySelectInputClass(width, 'transparent')).toBe('!rounded-none')
    }
  })

  it('gives the selector the full row when stacked', () => {
    expect(phoneCountrySelectClass(COLUMN_WIDTHS.quarter, 'w-[120px]')).toContain('w-full!')
  })

  it('keeps the minimal theme separator column only while side by side', () => {
    expect(phoneGridColumnsClass(COLUMN_WIDTHS.half, 'minimal')).toContain('0.1rem')
    expect(phoneGridColumnsClass(COLUMN_WIDTHS.quarter, 'minimal')).not.toContain('0.1rem')
  })
})

describe('a Hebrew placeholder in the number box', () => {
  // The box is dir="ltr" for the number. A Hebrew placeholder wider than the
  // box lost its first words at the right edge: "ר הטלפון של השוכר".
  it('runs right to left while it shows, and ends in an ellipsis when it is too long', () => {
    const classes = phonePlaceholderClass('מספר הטלפון של השוכר').split(' ')
    expect(classes).toEqual(['placeholder-shown:[direction:rtl]', 'placeholder-shown:text-ellipsis'])
    expect(phonePlaceholderClass('למשל: 050-1234567')).not.toBe('')
  })

  it('leaves a number, a Latin placeholder or none at all left to right', () => {
    for (const placeholder of ['050-123-4567', '+972 50 123 4567', 'Phone number', '', undefined, null]) {
      expect(phonePlaceholderClass(placeholder)).toBe('')
    }
  })
})

describe('PhoneInput.vue uses the shared layout rules', () => {
  const source = readFileSync(
    resolve(__dirname, '../../components/forms/heavy/PhoneInput.vue'),
    'utf8'
  )

  it('imports them rather than restating them', () => {
    expect(source).toContain("from '~/lib/forms/phone-input-layout.js'")
  })

  it('no longer hard-codes the layout that collapsed the number field', () => {
    expect(source).not.toContain('grid-cols-[minmax(0,auto)_minmax(7rem,1fr)]')
    expect(source).not.toContain('grid-cols-[auto_minmax(0,1fr)]')
  })

  it('drops the separator element too when the controls stack', () => {
    // Leaving it in would add an empty grid row under the stacked controls.
    expect(source).toContain("resolvedTheme === 'minimal' && !isStacked")
  })

  it('keeps the number input reachable to assistive tech when the dial code hides', () => {
    expect(source).toContain("showDialCode ? '' : 'sr-only'")
  })

  it('gives the number box the placeholder\'s direction while the placeholder shows', () => {
    expect(source).toContain('phonePlaceholderClass(props.placeholder)')
    expect(source).toContain('[numberInputClass, placeholderClass,')
    expect(source).toContain('dir="ltr"')
  })
})
