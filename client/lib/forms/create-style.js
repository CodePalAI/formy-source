import { removeStorageItem } from '~/lib/browser/safe-storage'

/**
 * The filling experience a new form starts from, and nothing remembered.
 *
 * A preference used to be kept in localStorage and seeded every create path:
 * the AI composer, the start screen, templates, the hero demo and the blank
 * editor. It was written back on every successful AI generation and every
 * "start blank", whether or not the author had touched the control, so one
 * click on שלב-אחר-שלב, often an accident, chose that experience for every
 * form the author made afterwards with nothing on screen saying why. A version
 * bump cleared it once; the write-backs refilled it.
 *
 * So every form starts as רציף (classic) unless the author chooses otherwise
 * for that form, on a control they can see: the switch beside the AI prompt
 * (or the words of the prompt itself, which flip that switch visibly), the
 * experience step of the blank path, or the editor.
 */
export const PRESENTATION_STYLES = Object.freeze(['classic', 'focused'])
export const DEFAULT_PRESENTATION_STYLE = 'classic'

export function isPresentationStyle(value) {
  return PRESENTATION_STYLES.includes(value)
}

/** Every key the old preference was ever stored under. */
export const LEGACY_STYLE_PREFERENCE_KEYS = Object.freeze([
  'formy:create-form-style',
  'formy:create-form-style:v2',
])

/**
 * Drop what the old preference left in this browser.
 *
 * Nothing reads it any more, so this is housekeeping rather than correctness:
 * a value nobody can see should not sit in someone's storage indefinitely.
 * Best effort and client only; blocked or missing storage is skipped.
 */
export function forgetLegacyStylePreference() {
  if (typeof window === 'undefined') return
  for (const key of LEGACY_STYLE_PREFERENCE_KEYS) removeStorageItem('local', key)
}
