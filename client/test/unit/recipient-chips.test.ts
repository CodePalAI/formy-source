import { describe, expect, it } from 'vitest'
import {
  buildRecipientChipHtml,
  chipifyRecipientHtml,
  expandRecipientChips,
  invalidRecipientChips,
  isDuplicateRecipient,
  isValidRecipientEmail,
  parseRecipientChips,
  pendingRecipientToken,
  splitRecipientTokens,
} from '../../lib/forms/recipient-chips.js'

const mention = (name: string, id: string) =>
  `<span mention="true" mention-field-id="${id}" mention-field-name="${name}" mention-fallback="" contenteditable="false" class="mention-item">${name}</span>`

describe('isValidRecipientEmail', () => {
  it.each([
    'tomer@formy.co.il',
    'first.last+tag@sub.example.com',
    "o'brien@example.com",
  ])('accepts %s', (address) => {
    expect(isValidRecipientEmail(address)).toBe(true)
  })

  it.each([
    '',
    '   ',
    'tomer',
    'tomer@',
    '@formy.co.il',
    'tomer@formy',
    'tomer@@formy.co.il',
    'tomer@formy..co.il',
    'tomer formy@co.il',
  ])('rejects %s', (address) => {
    expect(isValidRecipientEmail(address)).toBe(false)
  })

  it('rejects an address longer than the SMTP limit', () => {
    expect(isValidRecipientEmail(`${'a'.repeat(250)}@example.com`)).toBe(false)
  })
})

describe('splitRecipientTokens', () => {
  it('splits the way the API splits recipients', () => {
    expect(splitRecipientTokens('a@x.com, b@x.com;c@x.com  d@x.com')).toEqual([
      'a@x.com',
      'b@x.com',
      'c@x.com',
      'd@x.com',
    ])
  })

  it('treats a non-breaking space as a separator', () => {
    expect(splitRecipientTokens('a@x.com\u00a0b@x.com')).toEqual(['a@x.com', 'b@x.com'])
  })
})

describe('buildRecipientChipHtml', () => {
  it('marks a valid address as valid and keeps the address in an attribute', () => {
    const chip = buildRecipientChipHtml('tomer@formy.co.il')

    expect(chip).toContain('recipient="true"')
    expect(chip).toContain('recipient-address="tomer@formy.co.il"')
    expect(chip).toContain('recipient-valid="true"')
    expect(chip).toContain('contenteditable="false"')
    expect(chip).not.toContain('aria-invalid')
  })

  it('marks an invalid address so it is not conveyed by colour alone', () => {
    const chip = buildRecipientChipHtml('tomer', { invalidLabel: 'Not a valid email address' })

    expect(chip).toContain('recipient-valid="false"')
    expect(chip).toContain('aria-invalid="true"')
    expect(chip).toContain('title="Not a valid email address"')
  })

  it('names the remove button after the address it removes', () => {
    const chip = buildRecipientChipHtml('a@x.com', { removeLabel: (address: string) => `Remove ${address}` })

    expect(chip).toContain('aria-label="Remove a@x.com"')
    expect(chip).toContain('data-recipient-remove="true"')
  })

  it('escapes an address so it cannot break out of the chip', () => {
    const chip = buildRecipientChipHtml('"><img src=x onerror=alert(1)>@x.com')

    expect(chip).not.toContain('<img')
    expect(chip).toContain('&quot;&gt;&lt;img')
  })

  it('never nests a span, which the chip patterns close on', () => {
    expect(buildRecipientChipHtml('a@x.com').match(/<span/g)).toHaveLength(1)
  })

  it('gives the address its own element so it, not the remove button, is what gives way', () => {
    // A chip clips at the field's width. Without a shrinkable wrapper the button
    // is pushed outside the clipped box and the chip can never be removed.
    const chip = buildRecipientChipHtml('a'.repeat(80) + '@example.com')

    expect(chip).toContain('<bdi class="recipient-item-address">')
    expect(chip.indexOf('<bdi')).toBeLessThan(chip.indexOf('<button'))
  })

  it('puts no whitespace between the address and the button', () => {
    // The chip's text is read by strip_tags on the API; a stray space or newline
    // would end up inside the address it sits next to.
    expect(buildRecipientChipHtml('a@x.com')).toContain('>a@x.com</bdi><button')
  })
})

describe('parseRecipientChips', () => {
  it('reads the address out of the attribute, not the rendered text', () => {
    const html = `${buildRecipientChipHtml('a@x.com')}&nbsp;${buildRecipientChipHtml('nope')}`

    expect(parseRecipientChips(html)).toEqual([
      { address: 'a@x.com', valid: true },
      { address: 'nope', valid: false },
    ])
  })

  it('re-derives validity instead of trusting the stored flag', () => {
    const stale = '<span recipient="true" recipient-address="nope" recipient-valid="true">nope</span>'

    expect(parseRecipientChips(stale)).toEqual([{ address: 'nope', valid: false }])
  })

  it('ignores mentions', () => {
    expect(parseRecipientChips(mention('Customer email', 'customer_email'))).toEqual([])
  })

  it('lists the invalid addresses so they can be named in an error', () => {
    const html = [
      buildRecipientChipHtml('a@x.com'),
      buildRecipientChipHtml('typo@'),
      buildRecipientChipHtml('also-wrong'),
    ].join('&nbsp;')

    expect(invalidRecipientChips(html)).toEqual(['typo@', 'also-wrong'])
  })
})

describe('expandRecipientChips', () => {
  it('replaces a chip with its address, dropping the remove glyph', () => {
    const html = `${buildRecipientChipHtml('a@x.com')}${buildRecipientChipHtml('b@x.com')}`

    expect(expandRecipientChips(html).trim().split(/\s+/)).toEqual(['a@x.com', 'b@x.com'])
    expect(expandRecipientChips(html)).not.toContain('×')
  })

  it('keeps adjacent chips apart', () => {
    const html = `${buildRecipientChipHtml('a@x.com')}${buildRecipientChipHtml('b@x.com')}`

    expect(expandRecipientChips(html)).not.toContain('a@x.comb@x.com')
  })

  it('leaves mentions alone', () => {
    const html = `${buildRecipientChipHtml('a@x.com')}${mention('Customer email', 'customer_email')}`

    expect(expandRecipientChips(html)).toContain('mention-field-id="customer_email"')
  })

  it('does not swallow a mention for a field that is called "Recipient"', () => {
    const html = `${buildRecipientChipHtml('a@x.com')}${mention('Recipient email', 'recipient')}`

    const expanded = expandRecipientChips(html)
    expect(expanded).toContain('mention-field-name="Recipient email"')
    expect(parseRecipientChips(html).map(chip => chip.address)).toEqual(['a@x.com'])
  })

  it('leaves a value with no chips untouched', () => {
    expect(expandRecipientChips('a@x.com<br>b@x.com')).toBe('a@x.com<br>b@x.com')
  })
})

describe('chipifyRecipientHtml', () => {
  it('chips a value saved before chips existed', () => {
    const chipped = chipifyRecipientHtml('office@arbel.example')

    expect(parseRecipientChips(chipped)).toEqual([{ address: 'office@arbel.example', valid: true }])
  })

  it('chips every address in a comma separated list', () => {
    const chipped = chipifyRecipientHtml('a@x.com, b@x.com;c@x.com')

    expect(parseRecipientChips(chipped).map(chip => chip.address)).toEqual([
      'a@x.com',
      'b@x.com',
      'c@x.com',
    ])
  })

  it('keeps mentions and the line breaks between them', () => {
    const chipped = chipifyRecipientHtml(`office@arbel.example<br>${mention('Customer email', 'customer_email')}`)

    expect(chipped).toContain('<br>')
    expect(chipped).toContain('mention-field-id="customer_email"')
    expect(parseRecipientChips(chipped).map(chip => chip.address)).toEqual(['office@arbel.example'])
  })

  it('chips a misspelled address rather than dropping it', () => {
    expect(parseRecipientChips(chipifyRecipientHtml('tomer@formy'))).toEqual([
      { address: 'tomer@formy', valid: false },
    ])
  })

  it('rebuilds an existing chip instead of leaving stale markup behind', () => {
    const stale = '<span recipient="true" recipient-address="a@x.com" recipient-valid="true">a@x.com</span>'
    const chipped = chipifyRecipientHtml(stale, { removeLabel: (address: string) => `Remove ${address}` })

    expect(chipped).toContain('aria-label="Remove a@x.com"')
    expect(parseRecipientChips(chipped)).toEqual([{ address: 'a@x.com', valid: true }])
  })

  it('is stable when run twice', () => {
    const once = chipifyRecipientHtml('a@x.com b@x.com')

    expect(chipifyRecipientHtml(once)).toBe(once)
  })

  it('does not chip the digits of its own bookkeeping', () => {
    const chipped = chipifyRecipientHtml(`a@x.com<br>${mention('Customer email', 'customer_email')}<br>b@x.com`)

    expect(parseRecipientChips(chipped).map(chip => chip.address)).toEqual(['a@x.com', 'b@x.com'])
  })

  it('returns an empty value for empty markup', () => {
    expect(chipifyRecipientHtml('<br>')).toBe('<br>')
    expect(chipifyRecipientHtml('')).toBe('')
  })
})

describe('pendingRecipientToken', () => {
  it('is the address the caret sits after', () => {
    expect(pendingRecipientToken('a@x.com b@x.co')).toBe('b@x.co')
  })

  it('is empty right after a separator', () => {
    expect(pendingRecipientToken('a@x.com ')).toBe('')
    expect(pendingRecipientToken('a@x.com,')).toBe('')
    expect(pendingRecipientToken('a@x.com\u00a0')).toBe('')
  })

  it('is empty in an empty field', () => {
    expect(pendingRecipientToken('')).toBe('')
  })
})

describe('isDuplicateRecipient', () => {
  it('compares addresses the way mail servers do', () => {
    const html = buildRecipientChipHtml('Tomer@Formy.co.il')

    expect(isDuplicateRecipient(html, 'tomer@formy.co.il')).toBe(true)
    expect(isDuplicateRecipient(html, 'someone@formy.co.il')).toBe(false)
  })

  it('is never true for an empty address', () => {
    expect(isDuplicateRecipient(buildRecipientChipHtml('a@x.com'), '  ')).toBe(false)
  })
})
