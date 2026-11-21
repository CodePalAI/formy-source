import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The advanced-logic condition builder must stay translatable.
 *
 * `components/tools/query-builder/*` is shared by three surfaces — the field
 * logic editor, custom field validation, and integration run conditions. The
 * Hebrew rework translated the two wrappers but hardcoded the builder's own
 * labels directly into the templates ("הוסף חוק", "בחירת שדה...", a `whereText`
 * default of "כאשר"). Two consequences, both shipped:
 *
 *   1. Every non-Hebrew locale rendered Hebrew inside the builder, because the
 *      strings never reached vue-i18n at all.
 *   2. The vocabulary drifted. The same object was a כלל in the collapsed
 *      panel, a חוק in the row menu and a תנאי on the add button, so the panel
 *      read as if it had three different concepts in it.
 *
 * Both are guarded here: no Hebrew literal may live in the builder sources, and
 * the words the logic surfaces show for a single condition must agree.
 */

const clientRoot = resolve(__dirname, '../..')
const HEBREW = /[\u0590-\u05FF]/

const BUILDER_DIR = join(clientRoot, 'components/tools/query-builder')

function readAll(dir: string): Array<[string, string]> {
  return readdirSync(dir)
    .filter((entry) => entry.endsWith('.vue'))
    .map((entry) => [entry, readFileSync(join(dir, entry), 'utf8')])
}

describe('condition builder i18n', () => {
  it('keeps every query-builder label out of the template source', () => {
    const offenders = readAll(BUILDER_DIR)
      .flatMap(([name, source]) =>
        source
          .split('\n')
          .map((line, index) => [name, index + 1, line] as const)
          .filter(([, , line]) => HEBREW.test(line)),
      )
      .map(([name, line, source]) => `${name}:${line} ${source.trim()}`)

    expect(offenders, `hardcoded Hebrew in the query builder:\n${offenders.join('\n')}`).toEqual([])
  })

  it('routes the builder labels through form_logic keys', () => {
    const group = readFileSync(join(BUILDER_DIR, 'QueryBuilderGroup.vue'), 'utf8')
    const rule = readFileSync(join(BUILDER_DIR, 'QueryBuilderRule.vue'), 'utf8')

    for (const key of [
      'form_logic.add_condition',
      'form_logic.add_group',
      'form_logic.builder.remove',
      'form_logic.builder.duplicate',
      'form_logic.builder.condition_actions',
      'form_logic.builder.group_actions',
    ]) {
      expect(group, `${key} must be used by QueryBuilderGroup`).toContain(key)
    }

    expect(rule).toContain('form_logic.builder.select_field')
  })

  it('defines the builder keys in both bundles', () => {
    for (const bundle of [he, en] as Array<Record<string, any>>) {
      expect(Object.keys(bundle.form_logic.builder)).toEqual(
        expect.arrayContaining([
          'select_field',
          'condition_actions',
          'group_actions',
          'remove',
          'duplicate',
          'turn_into_group',
          'turn_into_condition',
          'empty_hint',
          'group_hint',
          'join_operator',
        ]),
      )
      expect(Object.keys(bundle.form_logic.summary)).toEqual(
        expect.arrayContaining(['deleted_field', 'more', 'edit']),
      )
    }
  })
})

describe('condition vocabulary', () => {
  /**
   * One concept, one word. Anything in the logic/validation copy that still
   * calls a condition a "rule" (כלל / חוק) is the drift this suite exists to
   * stop, because both words also mean other things in Hebrew — כללי is
   * "general" in the very same settings UI.
   */
  const RULE_WORDS = /(^|\s|["'])(חוק|חוקים|כלל|כללים)(\s|[.,:'"]|$)/

  const CONDITION_COPY_KEYS = [
    'editor.logic.add_rule',
    'editor.logic.rule_singular',
    'editor.logic.rule_plural',
    'editor.logic.when_true',
    'editor.logic.incomplete_warning',
    'editor.logic.missing_actions',
    'editor.logic.missing_conditions',
    'editor.validation.add_rule',
    'editor.validation.rule_singular',
    'editor.validation.rule_plural',
    'editor.validation.when_valid_desc_strong',
    'editor.validation.when_valid_desc_suffix',
    'editor.validation.error_msg_desc_strong',
    'editor.validation.incomplete_rule_warning',
    'editor.validation.copy_modal_desc',
    'editor.validation.copy_to_modal_desc',
    'editor.field_panel.advanced_logic_hint',
    'forms.logic_confirmation.body',
    'form_logic.add_condition',
    'form_logic.add_group',
    'form_logic.builder.empty_hint',
    'form_logic.builder.group_hint',
    'form_logic.builder.turn_into_group',
    'form_logic.builder.turn_into_condition',
  ]

  const lookup = (bundle: Record<string, any>, path: string) =>
    path.split('.').reduce<any>((node, key) => node?.[key], bundle)

  it.each(CONDITION_COPY_KEYS)('says תנאי, not כלל/חוק, in %s', (path) => {
    const value = lookup(he as Record<string, any>, path)

    expect(value, `${path} is missing from he.json`).toBeTypeOf('string')
    expect(value, `${path} still calls a condition a rule: "${value}"`).not.toMatch(RULE_WORDS)
  })

  it('counts conditions with the same noun everywhere', () => {
    const logic = lookup(he as Record<string, any>, 'editor.logic')
    const validation = lookup(he as Record<string, any>, 'editor.validation')

    expect(logic.add_rule).toBe(validation.add_rule)
    expect(logic.rule_singular).toBe(validation.rule_singular)
    expect(logic.rule_plural).toBe(validation.rule_plural)
    // The add button and the collapsed counter must agree, or the panel reads
    // as if adding one thing produced another.
    expect(logic.add_rule).toContain('תנאי')
    expect(logic.rule_singular).toContain('תנאי')
    expect(lookup(he as Record<string, any>, 'form_logic.add_condition')).toBe(logic.add_rule)
  })
})
