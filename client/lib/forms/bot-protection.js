/**
 * Bot protection, presented to the author as a block.
 *
 * It is stored as a form setting (`use_captcha`) rather than as an entry in
 * `properties`, because that is what it is: a check the API runs on the
 * submission, not a question anybody answers. But the author has no reason to
 * care where it lives — they see something sitting at the bottom of their form,
 * and when they hover it they expect it to answer like everything else on the
 * page. Leaving it out of the palette and out of the field list meant the only
 * way to remove it was to know it was hiding behind a toggle in a settings tab
 * called "אבטחה וגישה".
 *
 * So the editor treats it as a block everywhere the author looks, and this
 * module is the one place that knows it is really a setting. Two rules follow
 * from the storage and are not arbitrary UI choices:
 *
 *   * It is always last. The check guards the submission, so it renders after
 *     the final question (and on the final step in focused mode). There is no
 *     position for the author to choose, which is why it has no drag grip.
 *   * There is at most one. A boolean cannot be turned on twice, so the palette
 *     entry is disabled once the form has it rather than silently doing nothing.
 */

/**
 * The palette's id for it. Deliberately not a key in `blocks_types.json`: that
 * file is the list of things that may appear in `properties`, and it is mirrored
 * by the API. A pretend entry there would be picked up by the drag clone, the
 * block-plan gate, the PDF renderer and the logic editor, all of which would
 * then be reasoning about a block that can never exist.
 */
export const BOT_PROTECTION_TYPE = 'bot_protection'

/** Provider used when protection is switched on and the form has no preference. */
export const DEFAULT_CAPTCHA_PROVIDER = 'recaptcha'

/**
 * How it is drawn wherever a block icon appears. Shared with `BlockTypeIcon`,
 * which keeps a small table of icons for things that are shown like blocks
 * without being entries in `blocks_types.json`.
 */
export const BOT_PROTECTION_APPEARANCE = Object.freeze({
  icon: 'i-heroicons-shield-check',
  bg_class: 'bg-emerald-100',
  text_class: 'text-emerald-900',
})

/**
 * Search aliases, in the same spirit as `blocks_search_aliases.json`. They live
 * here rather than in that file because it is checked key-for-key against
 * `blocks_types.json`, which this deliberately is not part of.
 */
export const BOT_PROTECTION_SEARCH_ALIASES = [
  'קפצה',
  'captcha',
  'recaptcha',
  'hcaptcha',
  'בוטים',
  'בוט',
  'רובוט',
  'ספאם',
  'spam',
  'אבטחה',
  'אימות אנושי',
  'security',
]

/**
 * The palette descriptor, shaped like a `blocks_types.json` entry so the
 * existing search index and `BlockTypeIcon` can consume it unmodified.
 *
 * @param {(key: string) => string} t
 */
export function botProtectionPaletteBlock(t) {
  return {
    name: BOT_PROTECTION_TYPE,
    title: t('editor.bot_protection.title'),
    description: t('editor.bot_protection.palette_description'),
    ...BOT_PROTECTION_APPEARANCE,
    is_input: false,
    search_aliases: BOT_PROTECTION_SEARCH_ALIASES,
  }
}

export function isBotProtectionEnabled(form) {
  return Boolean(form?.use_captcha)
}
