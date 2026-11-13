import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The AI chat on a phone.
 *
 * Every one of these was found by opening the modal in a real browser at
 * 390px rather than by reading the component, and none of them were visible
 * on a desktop viewport — which is where the modal had only ever been looked
 * at. A form owner talking to the assistant is very often doing it from the
 * phone in their hand.
 *
 * Source reads rather than a mount: these are layout and copy contracts, and
 * the failure mode is a class or a string being changed back, not behaviour.
 */
const MODAL = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/form-components/AiFormChatModal.vue'),
  'utf8',
)

describe('AI chat modal on a phone', () => {
  it('sizes itself to the visible viewport, not the ideal one', () => {
    // `vh` on iOS Safari is the height of the window with no keyboard up, and
    // it does not change when the keyboard appears. An 86vh modal therefore
    // keeps its full height while the bottom half of the screen is covered,
    // putting the message box and the send button underneath the keyboard the
    // user is typing on. `dvh` tracks the space actually left over.
    expect(MODAL).toMatch(/h-\[\d+dvh\]/)
    expect(MODAL).not.toMatch(/h-\[\d+vh\]/)
  })

  it('does not offer keyboard shortcuts to a device with no keys', () => {
    // "Enter to send • Shift+Enter for a new line" was rendered at every
    // width. On a phone it names two keys that are not on the keyboard, in the
    // smallest type on the screen, directly under the box you are typing in.
    const hint = MODAL.slice(
      Math.max(0, MODAL.indexOf('editor.ai_chat.shortcut_hint') - 260),
      MODAL.indexOf('editor.ai_chat.shortcut_hint'),
    )

    expect(hint).toMatch(/hidden [^"]*sm:(inline|block)/)
  })

  it('keeps the placeholder within the box that shows it', () => {
    // The composer is two rows tall. At 390px the old placeholder ran to
    // three lines and the third was sliced in half by the border — the first
    // thing a phone user saw of the assistant was a sentence cut through the
    // middle. Measured in the browser at 48px needed against 48px available;
    // the guard here is the length that produced it.
    expect(he.editor.ai_chat.prompt_placeholder.length).toBeLessThanOrEqual(45)
    expect(en.editor.ai_chat.prompt_placeholder.length).toBeLessThanOrEqual(60)

    // Still an example of a real instruction, including where to put it —
    // shortening it must not turn it into "Type a message".
    expect(he.editor.ai_chat.prompt_placeholder).toContain('לדוגמה')
    expect(en.editor.ai_chat.prompt_placeholder).toContain('For example')
  })
})
