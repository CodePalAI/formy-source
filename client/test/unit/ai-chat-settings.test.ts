import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  AI_CHAT_SETTING_CONTAINERS,
  AI_CHAT_SETTING_KEYS,
  applyChatSettings,
  captureChatSettings,
  mergeChatSettings,
} from '~/lib/forms/ai-chat-settings'
import { captureChatFormState, sameChatFormState } from '~/lib/forms/ai-chat-result'

/*
 * The client half of the assistant's form-level settings.
 *
 * The server decides what may change and hands back a patch. Everything that
 * can still go wrong is here: a patch applied over the wrong shape, a container
 * flattened instead of merged, or an undo that restores the questions and
 * leaves the form the colour the assistant made it.
 */
describe('AI chat form settings', () => {
  it.each([true, false])('captures and applies the explicit OTP choice %s without changing certificates', (value) => {
    const form = { require_signer_identity_verification: !value, pdf_settings: { include_signature_certificate: true } }
    const before = captureChatSettings(form)
    expect(before.require_signer_identity_verification).toBe(!value)
    applyChatSettings(form, { require_signer_identity_verification: value })
    expect(form.require_signer_identity_verification).toBe(value)
    expect(form.pdf_settings.include_signature_certificate).toBe(true)
    applyChatSettings(form, before)
    expect(form.require_signer_identity_verification).toBe(!value)
  })

  it('preserves a saved opt-in through an unrelated AI patch', () => {
    const form = { require_signer_identity_verification: true, color: '#123456' }
    applyChatSettings(form, { color: '#ffffff' })
    expect(form.require_signer_identity_verification).toBe(true)
  })
  it('reports a form that carries none of them as unset rather than as absent', () => {
    // The prompt renders this. "No accent colour" and "we did not say" read
    // the same to a model, and only the first one lets it decline a request
    // for something the form already has.
    const captured = captureChatSettings({ title: 'טופס' })

    expect(Object.keys(captured).length).toBe(AI_CHAT_SETTING_KEYS.length + AI_CHAT_SETTING_CONTAINERS.length)
    expect(Object.values(captured).every(value => value === null)).toBe(true)
  })

  it('takes an independent copy, so a later edit cannot rewrite what was sent', () => {
    const form = { color: '#1d4ed8', pdf_settings: { enabled: true } }
    const captured = captureChatSettings(form)

    form.pdf_settings.enabled = false

    expect(captured.pdf_settings.enabled).toBe(true)
  })

  it('merges a container instead of replacing it', () => {
    // `pdf_settings` holds keys the assistant is never offered. Assigning the
    // patch straight over the object would reset them to nothing while
    // reporting that one flag was turned on.
    const form = { pdf_settings: { enabled: true, filename_pattern: '{form}-{date}' } }
    const merged = mergeChatSettings(form, { pdf_settings: { show_on_thank_you: true } })

    expect(merged.pdf_settings).toEqual({
      enabled: true,
      filename_pattern: '{form}-{date}',
      show_on_thank_you: true,
    })
  })

  it('ignores keys the assistant is not allowed to set', () => {
    // The patch is server-built and trusted, but it arrives over the wire and
    // is written straight onto the form the editor is about to save.
    const merged = mergeChatSettings({}, { color: '#1d4ed8', visibility: 'draft', password: 'x' })

    expect(merged).toEqual({ color: '#1d4ed8' })
  })

  it('treats a patch that changes nothing this client knows as no patch at all', () => {
    expect(mergeChatSettings({}, { visibility: 'draft' })).toBeNull()
    expect(mergeChatSettings({}, {})).toBeNull()
    expect(mergeChatSettings({}, null)).toBeNull()
  })

  it('writes the patch onto the form and says whether it did', () => {
    const form = { title: 'טופס', color: '#3b82f6' }

    expect(applyChatSettings(form, { color: '#1d4ed8', seo_meta: { page_title: 'כותרת' } })).toBe(true)
    expect(form.color).toBe('#1d4ed8')
    expect(form.seo_meta).toEqual({ page_title: 'כותרת' })
    expect(form.title).toBe('טופס')
    expect(applyChatSettings(form, { visibility: 'draft' })).toBe(false)
  })

  it('clears a setting the turn cleared rather than leaving the old value', () => {
    const form = { submit_button_text: 'שליחה' }
    applyChatSettings(form, { submit_button_text: null })

    expect(form.submit_button_text).toBeNull()
  })

  it('makes a settings-only change visible to the staleness check', () => {
    // Without this a turn that only recoloured the form compares equal to the
    // form before it: `applyTurn` reports "nothing changed", and a pending
    // confirmation never notices the edit that landed underneath it.
    const form = { title: 'טופס', properties: [], color: '#3b82f6' }
    const before = captureChatFormState(form)

    applyChatSettings(form, { color: '#1d4ed8' })

    expect(sameChatFormState(form, before)).toBe(false)
  })

  it('keys every setting the store has to restore on undo', () => {
    // The undo snapshot walks this list. A key missing from it is a change the
    // owner is told they can undo and then cannot.
    const store = readFileSync(resolve(__dirname, '../../stores/working_form.js'), 'utf8')

    expect(store).toContain('AI_CHAT_SETTING_PATHS')
    expect(store).toContain('captureChatSettings(this.content)')
  })
})
