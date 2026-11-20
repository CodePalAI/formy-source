import { describe, it, expect, vi } from 'vitest'

// `setFormDefaults` is a pure helper over plain objects. It is invoked by
// FormEditor's runSilentSave/saveFormCreate paths to normalise the payload
// before it reaches the API. The dark_mode default needs to align with
// `initForm()` and the forms table column default, which are both `'light'`.
// A new form is light until its owner says otherwise: `'auto'` handed the
// look of the form to whatever the *respondent's* OS happened to be set to,
// so an owner who designed in light had no idea half their audience saw a
// dark form. `'auto'` is still a valid choice — it is just no longer the
// silent one. The backend enum (`Form::DARK_MODE_VALUES`) is unchanged.

// initForm.js pulls Nuxt-aliased helpers we don't exercise here; stub them.
vi.mock('~/lib/utils.js', () => ({
  generateUUID: () => 'test-uuid',
  hash: (s: string) => s,
}))

import { setFormDefaults } from '../../composables/forms/initForm.js'

describe('setFormDefaults — Hebrew-first creator parity', () => {
  it('adds signing defaults only for new forms and keeps existing preferences', () => {
    expect(setFormDefaults({})).toMatchObject({
      require_signer_identity_verification: false,
      signing_document_type: 'general',
      pdf_settings: { include_signature_certificate: true },
    })
    expect(setFormDefaults({
      id: 42,
      require_signer_identity_verification: false,
      pdf_settings: {},
    })).toMatchObject({ require_signer_identity_verification: false, pdf_settings: {} })
  })

  it("defaults dark_mode to 'light' (matches initForm and the column default)", () => {
    const out = setFormDefaults({})
    expect(out.dark_mode).toBe('light')
  })

  it('preserves an explicit dark_mode value', () => {
    expect(setFormDefaults({ dark_mode: 'dark' }).dark_mode).toBe('dark')
    expect(setFormDefaults({ dark_mode: 'light' }).dark_mode).toBe('light')
    expect(setFormDefaults({ dark_mode: 'auto' }).dark_mode).toBe('auto')
  })

  it('fills missing required normalisation fields without clobbering set values', () => {
    const out = setFormDefaults({ title: 'My Form', color: '#abcdef' })
    expect(out.title).toBe('My Form')
    expect(out.color).toBe('#abcdef')
    // Defaults still applied for omitted keys
    expect(out.visibility).toBe('public')
    expect(out.theme).toBe('default')
    expect(out.width).toBe('centered')
    expect(out.size).toBe('md')
  })

  it('fills every field the API requires to create a form (FORMY-PHP-4Z)', () => {
    // FormDefinitionValidator: each of these is `required`, and a create that
    // left one out was refused with a 422 naming settings the author never saw.
    const required = [
      'title', 'visibility', 'language', 'theme', 'presentation_style', 'width', 'size',
      'border_radius', 'dark_mode', 'color', 'uppercase_labels', 'no_branding', 'transparent_background',
    ]
    const out = setFormDefaults({ title: 'שאלון', visibility: 'draft', width: 'centered', properties: [] })

    for (const key of required) expect(out[key], key).not.toBeUndefined()
    expect(out).toMatchObject({ language: 'he', presentation_style: 'classic' })
    expect(setFormDefaults({ presentation_style: 'focused', language: 'en' })).toMatchObject({ presentation_style: 'focused', language: 'en' })
  })

  it('defaults show_progress_bar to true but preserves an explicit false', () => {
    expect(setFormDefaults({}).show_progress_bar).toBe(true)
    expect(setFormDefaults({ show_progress_bar: false }).show_progress_bar).toBe(false)
  })

  it('does not invent the unsupported bypass flag during first-save normalization', () => {
    expect(setFormDefaults({})).not.toHaveProperty('bypass_success_page')
    expect(setFormDefaults({ title: 'New form', properties: [] })).not.toHaveProperty('bypass_success_page')
    expect(setFormDefaults({ bypass_success_page: true }).bypass_success_page).toBe(true)
  })

  it('ensures settings is a writable plain object', () => {
    const out = setFormDefaults({})
    expect(out.settings).toBeTypeOf('object')
    expect(Array.isArray(out.settings)).toBe(false)
    out.settings.foo = 'bar' // must not throw
    expect(out.settings.foo).toBe('bar')
  })

  it('strips settings a repeatable group cannot support', () => {
    // The server refuses these outright, and they arrive by duplicating a
    // top-level field into a group or from an AI-generated definition. Left
    // in, the owner gets a rejected save naming a key they never opened.
    const out = setFormDefaults({
      properties: [
        {
          id: 'group-1',
          type: 'repeater',
          name: 'חלוקה',
          repeater: {
            fields: [
              { id: 'a', type: 'text', name: 'תיאור', generates_uuid: true, logic: { conditions: {} } },
            ],
          },
        },
      ],
    })

    expect(out.properties[0].repeater.fields[0]).toEqual({ id: 'a', type: 'text', name: 'תיאור' })
  })

  it('clears a group total pointing at a field that is gone', () => {
    const out = setFormDefaults({
      properties: [
        {
          id: 'group-1',
          type: 'repeater',
          name: 'חלוקה',
          repeater: { fields: [{ id: 'amount', type: 'number', name: 'סכום' }] },
          total_field: 'deleted',
          total_must_equal: 'invoice',
        },
      ],
    })

    expect(out.properties[0].total_field).toBeNull()
    expect(out.properties[0].total_must_equal).toBeNull()
  })

  it('preserves scoped child capabilities across saved-form normalization and acknowledges the contract', () => {
    const showWhen = { version: 1, conditions: {
      identifier: 'category',
      value: { property_meta: { id: 'category', type: 'select', scope: 'item', repeater_id: 'lines' }, operator: 'equals', value: 'A' },
    } }
    const input = { properties: [{
      id: 'lines', type: 'repeater', name: 'Lines', repeater: { fields: [
        { id: 'category', name: 'Category', type: 'select', allow_creation: true, select: { options: [{ id: 'a', name: 'A' }] } },
        { id: 'detail', name: 'Detail', type: 'text', show_when: showWhen, required: true },
        { id: 'hidden', name: 'Hidden', type: 'text', hidden: true, required: true },
      ] },
    }] }
    const output = setFormDefaults(input)
    expect(output.repeater_contract_version).toBe(2)
    expect(output.properties[0].repeater.version).toBe(2)
    expect(output.properties[0].repeater.fields[0].allow_creation).toBe(true)
    expect(output.properties[0].repeater.fields[1].show_when).toEqual(showWhen)
    expect(output.properties[0].repeater.fields[1].required).toBe(true)
    expect(output.properties[0].repeater.fields[2].required).toBe(false)
    expect(input.properties[0].repeater.fields[2].required).toBe(true)
  })

  it('does not downgrade an unknown future item-list contract', () => {
    const output = setFormDefaults({ properties: [{
      id: 'lines', type: 'repeater', name: 'Lines', repeater: { version: 3, fields: [
        { id: 'category', type: 'select', name: 'Category', allow_creation: true, select: { options: [] } },
      ] },
    }] })
    expect(output.properties[0].repeater.version).toBe(3)
  })

  it('leaves ordinary fields with the same shape they arrived in', () => {
    const out = setFormDefaults({
      properties: [{ id: 'a', type: 'text', name: 'הערה', generates_uuid: true }],
    })

    expect(out.properties[0].generates_uuid).toBe(true)
    expect(out.properties[0].repeater).toBeUndefined()
  })

  it('renames empty/null property names in Hebrew', () => {
    const out = setFormDefaults({
      properties: [
        { type: 'text', name: '' },
        { type: 'email', name: null },
        { type: 'text', name: 'Keep me' },
      ],
    })
    expect(out.properties[0].name).toBe('שדה ללא שם')
    expect(out.properties[1].name).toBe('שדה ללא שם')
    expect(out.properties[2].name).toBe('Keep me')
  })
})
