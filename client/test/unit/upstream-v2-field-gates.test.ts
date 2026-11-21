import { describe, expect, it } from 'vitest'
import {
  mapSelectOptionsForRenderer,
  resolveSelectOptionPresentation,
  shouldUseInputMask,
} from '../../lib/forms/upstream-v2-field-gates.js'

describe('shouldUseInputMask', () => {
  const field = { type: 'text', input_mask: '(999) 999-9999' }

  it('keeps masked fields on the normal text input while disabled', () => {
    expect(shouldUseInputMask({ enabled: false, field })).toBe(false)
  })

  it('uses the mask runtime for enabled single-line text fields', () => {
    expect(shouldUseInputMask({ enabled: true, field })).toBe(true)
  })

  it('keeps multiline text fields on their textarea', () => {
    expect(shouldUseInputMask({
      enabled: true,
      field: { ...field, multi_lines: true },
    })).toBe(false)
  })

  it('keeps secret text fields on their password input', () => {
    expect(shouldUseInputMask({
      enabled: true,
      field: { ...field, secret_input: true },
    })).toBe(false)
  })
})

describe('select option image gates', () => {
  const field = {
    type: 'select',
    option_display_mode: 'image_only',
    option_image_size: 'lg',
    select: {
      options: [{ id: 'stable-id', name: 'Choice', image: 'https://example.com/choice.png' }],
    },
  }

  it('emits the legacy text-only contract while disabled', () => {
    expect(resolveSelectOptionPresentation({ enabled: false, field })).toEqual({ mode: 'text_only', size: 'md' })
    expect(mapSelectOptionsForRenderer({ enabled: false, field })).toEqual([
      { name: 'Choice', value: 'Choice' },
    ])
  })

  it('emits image presentation without changing submitted values while enabled', () => {
    expect(resolveSelectOptionPresentation({ enabled: true, field })).toEqual({ mode: 'image_only', size: 'lg' })
    expect(mapSelectOptionsForRenderer({ enabled: true, field })).toEqual([
      { name: 'Choice', value: 'Choice', image: 'https://example.com/choice.png' },
    ])
  })
})