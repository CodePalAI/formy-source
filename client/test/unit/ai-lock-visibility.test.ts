import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

/**
 * Whether an owner can see that a block is locked.
 *
 * The lock works. `FormChatEditor` refuses the operation, records the refusal,
 * and does not bill the turn. What was missing is corroboration: the toggle
 * lives inside a collapsed section of one block's settings, so the only way to
 * find a lock was to click every block in turn and expand it.
 *
 * The failure that produces is specific and was reported in exactly these
 * words — "the AI refuses to do the actions". From the owner's side the
 * assistant declines, the form looks completely ordinary, and nothing on
 * screen agrees with the explanation in the transcript. A correct refusal is
 * indistinguishable from a broken assistant.
 *
 * Source reads rather than mounts, for the same reason as the sibling spec next
 * door: the failure being guarded is a deletion or a rename during an unrelated
 * refactor, and none of this has behaviour worth simulating.
 */

const here = dirname(fileURLToPath(import.meta.url))
const client = resolve(here, '../..')
const read = (path: string) => readFileSync(resolve(client, path), 'utf8')

const LIST = 'components/open/forms/components/FormFieldsEditor.vue'
const FIELD_PANEL = 'components/open/forms/fields/components/FieldOptions.vue'
const BLOCK_PANEL = 'components/open/forms/fields/components/BlockOptions.vue'

const he = JSON.parse(read('i18n/lang/he.json'))
const en = JSON.parse(read('i18n/lang/en.json'))

/**
 * The marker's opening tag, attributes and all.
 *
 * Anchored on `<span` rather than scanning forward from the test id, because
 * attribute order is arbitrary and the class happens to sit above it — a
 * forward scan silently matched nothing useful and let a mobile regression
 * through while still reporting green.
 */
function markerTag(): string {
  const tag = read(LIST).match(
    /<span[^>]*data-testid="field-ai-locked-indicator"[^>]*>/,
  )

  expect(tag, 'the locked marker is gone from the block list').not.toBeNull()

  return tag![0]
}

describe('seeing that a block is locked', () => {
  it('marks the locked row in the block list', () => {
    // Without this the state is only legible from inside the block it is set
    // on, which is no use to someone scanning a form asking "which of these
    // did I lock".
    const list = read(LIST)

    expect(list).toContain('data-testid="field-ai-locked-indicator"')
    expect(list).toMatch(/v-if="element\.ai_locked"/)
  })

  it('keeps the marker on a phone', () => {
    // The "hidden" chip beside it is `sm:inline` — deliberately dropped on
    // narrow screens to buy room for the field name. An icon costs 14px, so it
    // does not need that treatment, and a lock that disappears on the device
    // half the edits are made on is not an indicator.
    expect(markerTag()).not.toMatch(/\bhidden\b[^"]*\bsm:(inline|block|flex)/)
  })

  it('reaches a screen reader without relying on the icon', () => {
    // A bare <Icon> is decorative markup. Something that changes what the
    // assistant will do has to be announced.
    const tag = markerTag()

    expect(tag).toMatch(/:aria-label="\$t\('editor\.form_field\.ai_locked_hint'\)"/)
    expect(tag).toContain('role="img"')
  })

  it('explains itself on hover as well as to a screen reader', () => {
    // The icon alone is a guess. Sighted owners get the same sentence the
    // screen reader does, from the tooltip wrapping it.
    expect(read(LIST)).toMatch(
      /<UTooltip[\s\S]{0,200}?:text="\$t\('editor\.form_field\.ai_locked_hint'\)"[\s\S]{0,300}?field-ai-locked-indicator/,
    )
  })

  it('shows the state on the collapsed settings group, in both panels', () => {
    // FieldSettingsGroup hides its description until expanded, so a collapsed
    // group with no badge is indistinguishable from an empty one. Both panels
    // carry the same toggle and both need the same badge — the block panel
    // especially, since terms and privacy text are the toggle's stated
    // purpose and those are layout blocks.
    for (const panel of [FIELD_PANEL, BLOCK_PANEL]) {
      const group = read(panel).match(/id="field-ai-lock"[\s\S]{0,400}?>/)

      expect(group, `${panel} no longer has an AI lock group`).not.toBeNull()
      expect(group![0], `${panel} lost the locked badge`).toContain(
        "field.ai_locked ? $t('editor.field_panel.ai_lock_badge')",
      )
    }
  })

  it('says what the lock does, not just that there is one', () => {
    // "Locked" answers a question nobody asked. The owner arrives here from a
    // refusal, so the text has to close that loop: this block is why, and the
    // assistant left it alone on purpose.
    const hebrew = he.editor.form_field.ai_locked_hint
    const english = en.editor.form_field.ai_locked_hint

    expect(hebrew).toBeTruthy()
    expect(english).toBeTruthy()

    // Names the assistant as the actor and the edit as what is prevented.
    expect(hebrew).toContain('AI')
    expect(hebrew).toMatch(/העוזר/)
    expect(english.toLowerCase()).toContain('assistant')
    expect(english.toLowerCase()).toMatch(/will not (edit|change)/)

    // A badge has to stay short enough not to wrap the group heading.
    expect(he.editor.field_panel.ai_lock_badge.length).toBeLessThanOrEqual(12)
    expect(en.editor.field_panel.ai_lock_badge.length).toBeLessThanOrEqual(12)
  })
})
