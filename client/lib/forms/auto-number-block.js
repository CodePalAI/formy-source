/**
 * "מספר רץ" in the add-field palette.
 *
 * A running number is a text field with `generates_auto_increment_id` on, and
 * that switch used to be the only way in: a text field, then its settings,
 * then the collapsed "מתקדם" group. A customer building work-completion
 * reports looked for numbering in the palette, did not find it there, and
 * concluded Formy could not do it.
 *
 * The palette entry is not a field type of its own. It adds exactly the field
 * the switch makes (a hidden text field the server numbers) so everything
 * downstream (the API, the AI catalogs, exports, PDFs) sees the field it
 * already knows. Like bot protection, it is a palette descriptor rather than a
 * `blocks_types.json` entry, because that file is the field-type catalog the
 * API and the MCP catalogs are checked against.
 */

export const AUTO_NUMBER_TYPE = 'auto_number'

/** The settings group the numbering panel (`AutoNumberOptions`) lives in. */
export const AUTO_NUMBER_SETTINGS_GROUP = 'advanced'

export const AUTO_NUMBER_APPEARANCE = Object.freeze({
  icon: 'i-heroicons-numbered-list-20-solid',
  bg_class: 'bg-purple-100',
  text_class: 'text-purple-900',
})

/**
 * What people type when they want numbering. Kept here rather than in
 * `blocks_search_aliases.json`, which is checked key for key against
 * `blocks_types.json`.
 */
export const AUTO_NUMBER_SEARCH_ALIASES = Object.freeze([
  'מספר רץ',
  'מספור',
  'מספור אוטומטי',
  'מספר אוטומטי',
  'מספר סידורי',
  'מספר קבלה',
  'מספר הזמנה',
  'מספר חשבון',
  'מספר אישור',
  'מספר תיק',
  'מספר פנייה',
  'מספר כרטיס',
  'מספר טופס',
  'מספר מסמך',
  'אסמכתא',
  'מונה',
  'אישור ביצוע',
  'running number',
  'auto number',
  'autonumber',
  'auto increment',
  'serial number',
  'sequence',
  'receipt number',
  'invoice number',
  'counter',
])

/** The field the entry adds: the same one the "מספר רץ אוטומטי" switch makes. */
export const AUTO_NUMBER_FIELD_NAME = 'מספר רץ'

export function autoNumberFieldPreset(name = AUTO_NUMBER_FIELD_NAME) {
  return {
    type: 'text',
    name,
    generates_auto_increment_id: true,
    generates_uuid: false,
    hidden: true,
  }
}

/**
 * What the palette registers with the working-form store
 * (`registerBlockPreset`): the field to add, and the settings group to open at.
 * The store and the plan gates are loaded by the public form too, so they learn
 * about this entry only through that registration and never import this file.
 */
export function autoNumberBlockPreset() {
  return { field: autoNumberFieldPreset(), settingsGroup: AUTO_NUMBER_SETTINGS_GROUP }
}

export function autoNumberPaletteBlock(t) {
  return {
    name: AUTO_NUMBER_TYPE,
    title: t('editor.auto_number_block.title'),
    description: t('editor.auto_number_block.description'),
    default_block_name: AUTO_NUMBER_FIELD_NAME,
    required_feature: 'generated_ids',
    is_input: true,
    search_aliases: AUTO_NUMBER_SEARCH_ALIASES,
    ...AUTO_NUMBER_APPEARANCE,
  }
}
