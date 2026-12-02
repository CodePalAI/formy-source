import { describe, expect, it } from 'vitest'
import { repeaterChildComponent, repeaterChildProps } from '~/lib/forms/repeater-child-props.js'

/**
 * A child field inside a group has to behave like the same field would at the
 * top level. These assertions pin the details that were fixed once already in
 * `BlockRenderer` and are easy to lose when a second renderer appears.
 */
describe('repeaterChildComponent', () => {
  it.each([
    ['text', 'TextInput'],
    ['number', 'TextInput'],
    ['email', 'TextInput'],
    ['url', 'TextInput'],
    ['select', 'SelectInput'],
    ['checkbox', 'CheckboxInput'],
    ['date', 'DateInput'],
  ])('renders %s with %s', (type, expected) => {
    expect(repeaterChildComponent({ type })).toBe(expected)
  })

  it('renders a phone field as a country picker unless the owner asked for plain text', () => {
    expect(repeaterChildComponent({ type: 'phone_number' })).toBe('PhoneInput')
    expect(repeaterChildComponent({ type: 'phone_number', use_simple_text_input: true })).toBe('TextInput')
  })

  it('falls back to a text box for an unknown type rather than rendering nothing', () => {
    expect(repeaterChildComponent({ type: 'not_a_type' })).toBe('TextInput')
    expect(repeaterChildComponent(null)).toBe('TextInput')
  })
})

describe('repeaterChildProps', () => {
  it('gives a number child a decimal keyboard and a separator-tolerant pattern', () => {
    const props = repeaterChildProps({ type: 'number' })

    expect(props.inputmode).toBe('decimal')
    // Both spellings of the decimal separator are in use on Hebrew keyboards.
    expect(new RegExp(`^${props.pattern}$`).test('100,50')).toBe(true)
    expect(new RegExp(`^${props.pattern}$`).test('-100.50')).toBe(true)
    // Left to right, so a leading minus stays in front of the digits.
    expect(props.dir).toBe('ltr')
  })

  it('carries a number child\'s own bounds and ignores unset ones', () => {
    expect(repeaterChildProps({ type: 'number', min_value: 0, max_value: 1000 }))
      .toMatchObject({ min: 0, max: 1000 })

    const unbounded = repeaterChildProps({ type: 'number' })
    expect(unbounded).not.toHaveProperty('min')
    expect(unbounded).not.toHaveProperty('max')
  })

  /**
   * Inside an RTL form the bidi algorithm moves an address's trailing dot to
   * the wrong end, so the respondent sees `.omer@gmail.com` after typing it
   * correctly.
   */
  it('pins email and url children left-to-right', () => {
    expect(repeaterChildProps({ type: 'email' })).toMatchObject({
      dir: 'ltr',
      nativeType: 'email',
      inputmode: 'email',
      autocapitalize: 'none',
      spellcheck: false,
    })
    expect(repeaterChildProps({ type: 'url' })).toMatchObject({ dir: 'ltr', inputmode: 'url' })
  })

  /**
   * `type="url"` would demand a scheme, marking `formy.co.il` invalid.
   */
  it('does not set a native url type', () => {
    expect(repeaterChildProps({ type: 'url' })).not.toHaveProperty('nativeType')
  })

  /**
   * The browser would otherwise offer the same saved address for every entry,
   * which is right for one contact field and wrong for a list of people.
   */
  it('does not autocomplete repeated email children', () => {
    expect(repeaterChildProps({ type: 'email' })).not.toHaveProperty('autocomplete')
  })

  it('maps select options to name/value pairs and only searches long lists', () => {
    const short = repeaterChildProps({
      type: 'select',
      select: { options: [{ name: 'א' }, { name: 'ב' }] },
    })

    expect(short.options).toEqual([
      { name: 'א', value: 'א' },
      { name: 'ב', value: 'ב' },
    ])
    expect(short.searchable).toBe(false)

    const long = repeaterChildProps({
      type: 'select',
      select: { options: Array.from({ length: 8 }, (_, i) => ({ name: `סעיף ${i}` })) },
    })
    expect(long.searchable).toBe(true)
  })

  it('lets an optional select be cleared but keeps a required one filled', () => {
    expect(repeaterChildProps({ type: 'select', select: { options: [] } }).clearable).toBe(true)
    expect(repeaterChildProps({ type: 'select', required: true, select: { options: [] } }).clearable).toBe(false)
  })

  /**
   * A group can never carry multi-select or free-text option creation: both
   * would change the shape of a cell that the row projection has to place in
   * exactly one spreadsheet column.
   */
  it('enables response-local custom choices without enabling multiple or other', () => {
    const props = repeaterChildProps({
      type: 'select',
      multiple: true,
      allow_creation: true,
      allow_other: true,
      select: { options: [{ name: 'א' }] },
    })

    expect(props.multiple).toBe(false)
    expect(props.allowCreation).toBe(true)
    expect(props.searchable).toBe(true)
    expect(props.allowOther).toBe(false)
  })

  it('keeps option images behind the same gate top-level selects use', () => {
    const field = {
      type: 'select',
      option_display_mode: 'text_and_image',
      select: { options: [{ name: 'א', image: 'https://example.test/a.png' }] },
    }

    expect(repeaterChildProps(field).options[0]).not.toHaveProperty('image')
    expect(repeaterChildProps(field).optionDisplayMode).toBe('text_only')

    const gated = repeaterChildProps(field, { selectOptionImagesEnabled: true })
    expect(gated.options[0].image).toBe('https://example.test/a.png')
    expect(gated.optionDisplayMode).toBe('text_and_image')
  })

  it('passes a date child its time and range restrictions', () => {
    expect(repeaterChildProps({ type: 'date', with_time: true, disable_past_dates: true }))
      .toMatchObject({ withTime: true, disablePastDates: true })
  })

  /**
   * A plain-text phone field exists so `050-123 4567` and `+972 50 1234567`
   * are both accepted, so it must not carry a digits-only pattern.
   */
  it('leaves a simple phone child unpatterned but left-to-right', () => {
    const props = repeaterChildProps({ type: 'phone_number', use_simple_text_input: true })

    expect(props).not.toHaveProperty('pattern')
    expect(props).toMatchObject({ inputmode: 'tel', dir: 'ltr' })
  })

  it('forwards unavailable countries to a country-picker phone child', () => {
    expect(repeaterChildProps({ type: 'phone_number', unavailable_countries: ['RU'] }))
      .toMatchObject({ unavailableCountries: ['RU'] })
    expect(repeaterChildProps({ type: 'phone_number' }))
      .toMatchObject({ unavailableCountries: [] })
  })

  it('answers an empty object for a missing field instead of throwing', () => {
    expect(repeaterChildProps(null)).toEqual({})
  })
})
