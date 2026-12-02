import { describe, expect, it } from 'vitest'
import {
  isMvpModeEnabled,
  resolveLocalizedErrorTitle,
  shouldShowAdminMenuItem,
  shouldShowBackofficeMenuItem,
} from '../../lib/mvp-guards.js'

describe('Phase 7 MVP guards', () => {
  describe('isMvpModeEnabled', () => {
    it('defaults to true when value is missing', () => {
      expect(isMvpModeEnabled(undefined, true)).toBe(true)
      expect(isMvpModeEnabled(null, true)).toBe(true)
      expect(isMvpModeEnabled('', true)).toBe(true)
    })

    it('parses true/false strings and booleans safely', () => {
      expect(isMvpModeEnabled(true, true)).toBe(true)
      expect(isMvpModeEnabled(false, true)).toBe(false)
      expect(isMvpModeEnabled('true', true)).toBe(true)
      expect(isMvpModeEnabled('TRUE', true)).toBe(true)
      expect(isMvpModeEnabled('false', true)).toBe(false)
      expect(isMvpModeEnabled(' FALSE ', true)).toBe(false)
    })
  })

  describe('shouldShowAdminMenuItem', () => {
    it('hides Admin for moderators when MVP mode is enabled', () => {
      expect(shouldShowAdminMenuItem({ moderator: true }, true)).toBe(false)
    })

    it('shows Admin for moderators when MVP mode is disabled', () => {
      expect(shouldShowAdminMenuItem({ moderator: true }, false)).toBe(true)
    })

    it('never shows Admin for non-moderators', () => {
      expect(shouldShowAdminMenuItem({ moderator: false }, false)).toBe(false)
      expect(shouldShowAdminMenuItem(null, false)).toBe(false)
    })
  })

  describe('shouldShowBackofficeMenuItem', () => {
    it('hides Backoffice for admins when MVP mode is enabled', () => {
      expect(shouldShowBackofficeMenuItem({ admin: true }, true)).toBe(false)
    })

    it('shows Backoffice for admins when MVP mode is disabled', () => {
      expect(shouldShowBackofficeMenuItem({ admin: true }, false)).toBe(true)
    })

    it('never shows Backoffice for non-admins (incl. moderators)', () => {
      expect(shouldShowBackofficeMenuItem({ admin: false, moderator: true }, false)).toBe(false)
      expect(shouldShowBackofficeMenuItem({ moderator: true }, false)).toBe(false)
      expect(shouldShowBackofficeMenuItem(null, false)).toBe(false)
    })
  })

  describe('resolveLocalizedErrorTitle', () => {
    const messages: Record<string, string> = {
      'errors.status.404': 'העמוד לא נמצא (404)',
      'errors.status.500': 'אירעה שגיאת שרת (500)',
      'errors.generic_title': 'אופס, משהו השתבש ({statusCode})',
    }

    const t = (key: string, params?: Record<string, unknown>) => {
      const template = messages[key] ?? key
      if (!params) return template
      return template.replace(/\{(\w+)\}/g, (_match, name) => String(params[name] ?? `{${name}}`))
    }

    it('uses explicit localized status mapping when present', () => {
      expect(resolveLocalizedErrorTitle(t, 404)).toBe('העמוד לא נמצא (404)')
      expect(resolveLocalizedErrorTitle(t, 500)).toBe('אירעה שגיאת שרת (500)')
    })

    it('falls back to generic localized title when status key is missing', () => {
      expect(resolveLocalizedErrorTitle(t, 418)).toBe('אופס, משהו השתבש (418)')
    })
  })
})
