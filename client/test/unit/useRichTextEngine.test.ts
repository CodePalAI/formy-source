import { describe, it, expect } from 'vitest'
import { resolveRichTextEngine } from '../../composables/useRichTextEngine.js'

/**
 * Phase 3 — rich-text engine feature-flag resolution.
 *
 * `useRichTextEngine` is a thin reactive wrapper around
 * `resolveRichTextEngine(config.public.richTextEngine)`. Testing the pure
 * helper locks in the allowlist, defaulting, and normalization guarantees
 * that keep `NUXT_PUBLIC_RICH_TEXT_ENGINE` from leaking arbitrary values
 * into the UI.
 */
describe('resolveRichTextEngine (Phase 3)', () => {
  describe('defaulting', () => {
    it('defaults to quill when the flag is empty string', () => {
      expect(resolveRichTextEngine('')).toBe('quill')
    })

    it('defaults to quill when the flag is null or undefined', () => {
      expect(resolveRichTextEngine(null)).toBe('quill')
      expect(resolveRichTextEngine(undefined)).toBe('quill')
    })
  })

  describe('allowlisted values', () => {
    it('accepts "quill" verbatim', () => {
      expect(resolveRichTextEngine('quill')).toBe('quill')
    })

    it('accepts "tiptap" verbatim', () => {
      expect(resolveRichTextEngine('tiptap')).toBe('tiptap')
    })
  })

  describe('normalization', () => {
    it('lowercases values', () => {
      expect(resolveRichTextEngine('TIPTAP')).toBe('tiptap')
      expect(resolveRichTextEngine('Quill')).toBe('quill')
    })

    it('trims surrounding whitespace', () => {
      expect(resolveRichTextEngine('  tiptap  ')).toBe('tiptap')
      expect(resolveRichTextEngine('\tquill\n')).toBe('quill')
    })

    it('normalizes mixed case + whitespace together', () => {
      expect(resolveRichTextEngine('  TipTap  ')).toBe('tiptap')
    })
  })

  describe('safety (locked allowlist)', () => {
    it('falls back to quill for unsupported engines', () => {
      for (const bogus of ['slate', 'tinymce', 'ckeditor', 'prosemirror', 'notAnEngine']) {
        expect(resolveRichTextEngine(bogus), `"${bogus}" must fall back to quill`).toBe('quill')
      }
    })

    it('coerces non-string values via String()', () => {
      expect(resolveRichTextEngine(123 as unknown as string)).toBe('quill')
      expect(resolveRichTextEngine({} as unknown as string)).toBe('quill')
    })
  })
})
