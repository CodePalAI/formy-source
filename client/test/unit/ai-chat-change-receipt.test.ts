import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The list of changes the assistant reports after a turn.
 *
 * This list is the only place an owner finds out what actually happened to
 * their form. The prose above it is written by the model before anything is
 * applied, so it can describe an edit that was then dropped on the way in —
 * a customer once read "done" and found their text nowhere in the form. The
 * receipt is the part that is generated from what really changed, which makes
 * it the part that has to be complete and legible.
 *
 * The entry types are defined in PHP and rendered in Vue, and nothing in
 * either language knows about the other. A type added on the server with no
 * translation renders its own key path — `editor.ai_chat.changes.foo` — in the
 * middle of a Hebrew conversation. So the PHP is read here directly: it is the
 * list, and a second hand-maintained copy of it would drift.
 */
const EDITOR_PHP = readFileSync(
  resolve(__dirname, '../../../api/app/Service/AI/FormChat/FormChatEditor.php'),
  'utf8',
)

const MODAL = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/form-components/AiFormChatModal.vue'),
  'utf8',
)

const changeTypes = [...EDITOR_PHP.matchAll(/const\s+CHANGE_[A-Z_]+\s*=\s*'([a-z_]+)'/g)]
  .map(match => match[1])

describe('AI change receipt', () => {
  it('reads the change types from the server rather than a copy of them', () => {
    // Guards the guard: a rename of the constants, or a move to another file,
    // would otherwise leave every assertion below iterating an empty list and
    // passing forever.
    expect(changeTypes.length).toBeGreaterThanOrEqual(7)
    expect(changeTypes).toContain('added')
    expect(changeTypes).toContain('rename_too_long')
  })

  it.each(['he', 'en'])('has a %s sentence for every change the server can report', (language) => {
    const strings = (language === 'he' ? he : en) as Record<string, any>
    const changes = strings.editor.ai_chat.changes

    const missing = changeTypes.filter(type => typeof changes[type] !== 'string')

    expect(missing).toEqual([])
  })

  it('gives every change type an icon of its own', () => {
    // The fallback is a check mark, which is a claim of success. A type that
    // reports something the assistant could not do would inherit it.
    const map = MODAL.slice(MODAL.indexOf('function changeIcon'), MODAL.indexOf('function changeLabel'))

    const missing = changeTypes.filter(type => !map.includes(`${type}:`))

    expect(missing).toEqual([])
  })

  it('does not dress a failure as one more success', () => {
    // `rename_too_long` is the one entry that says something did not happen,
    // sitting in a list of entries that say things did. In the successes'
    // grey it is read as one of them and the owner walks away believing a
    // rename they never got.
    expect(MODAL).toContain('function isWarningChange')
    expect(MODAL).toMatch(/isWarningChange\(change\)\s*\?\s*'text-amber-\d+'/)

    const warning = MODAL.slice(MODAL.indexOf('function isWarningChange'))
    expect(warning).toContain('rename_too_long')
  })

  it('explains the limit instead of only naming it', () => {
    // The owner is a business person who asked for a long name, not someone
    // who knows what a column is. The sentence has to say what happened, why,
    // and what to do next — all three, in both languages.
    const hebrew = (he as Record<string, any>).editor.ai_chat.changes.rename_too_long
    const english = (en as Record<string, any>).editor.ai_chat.changes.rename_too_long

    expect(hebrew).toContain('255')
    expect(hebrew).toContain('לא שונה')
    expect(hebrew).toMatch(/קצר/)

    expect(english).toContain('255')
    expect(english.toLowerCase()).toContain('not renamed')
    expect(english.toLowerCase()).toContain('shorter')
  })
})
