import { describe, it, expect } from 'vitest'
import { BACKOFFICE_GOTO_KEYS, isTypingTarget } from '../../composables/useBackofficeShortcuts.js'

/**
 * Single-key shortcuts are only safe because they stand down while an operator
 * is typing. Without that guard, filtering users for "greg" fires `g` → "go
 * to…" mid-word and navigates the console out from under them.
 */
function element(tagName: string, extra: Record<string, unknown> = {}) {
  return {
    tagName,
    isContentEditable: false,
    getAttribute: () => null,
    ...extra,
  }
}

describe('isTypingTarget', () => {
  it.each(['INPUT', 'TEXTAREA', 'SELECT', 'input', 'textarea'])('treats <%s> as a typing context', (tag) => {
    expect(isTypingTarget(element(tag))).toBe(true)
  })

  it.each(['DIV', 'BUTTON', 'BODY', 'A', 'TABLE'])('does not treat <%s> as a typing context', (tag) => {
    expect(isTypingTarget(element(tag))).toBe(false)
  })

  it('treats contenteditable regions as a typing context', () => {
    expect(isTypingTarget(element('DIV', { isContentEditable: true }))).toBe(true)
  })

  it.each(['textbox', 'combobox', 'searchbox'])('treats role="%s" as a typing context', (role) => {
    expect(isTypingTarget(element('DIV', { getAttribute: () => role }))).toBe(true)
  })

  it('ignores unrelated roles', () => {
    expect(isTypingTarget(element('DIV', { getAttribute: () => 'button' }))).toBe(false)
  })

  it('is defensive about missing or exotic targets', () => {
    expect(isTypingTarget(null)).toBe(false)
    expect(isTypingTarget(undefined)).toBe(false)
    expect(isTypingTarget('not-an-element')).toBe(false)
    expect(isTypingTarget({})).toBe(false)
  })
})

describe('BACKOFFICE_GOTO_KEYS', () => {
  it('points every mnemonic at a real admin route', () => {
    for (const [key, path] of Object.entries(BACKOFFICE_GOTO_KEYS)) {
      expect(key, `${key} must be a single lowercase letter`).toMatch(/^[a-z]$/)
      expect(path, `${key} must target the admin console`).toMatch(/^\/admin(\/[a-z]+)?$/)
    }
  })

  it('maps each destination exactly once', () => {
    const destinations = Object.values(BACKOFFICE_GOTO_KEYS)
    expect(new Set(destinations).size).toBe(destinations.length)
  })

  it('covers every console tab', () => {
    expect(Object.values(BACKOFFICE_GOTO_KEYS).sort()).toEqual([
      '/admin',
      '/admin/alerts',
      '/admin/analytics',
      '/admin/audit',
      '/admin/forms',
      '/admin/lookup',
      '/admin/subscriptions',
      '/admin/users',
      '/admin/workspaces',
    ])
  })
})
