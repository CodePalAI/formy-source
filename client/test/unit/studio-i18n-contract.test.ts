import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import he from '~/i18n/lang/he.json'
import en from '~/i18n/lang/en.json'
import { HEALTH_KEYS } from '~/lib/studio/health'
import { GRADE_KEYS } from '~/lib/studio/run'

/**
 * Every `studio.*` key the studio's screens ask for exists, in Hebrew and in
 * English. A missing key renders as its own dotted path — on a screen the
 * customer is watching live — and nothing else would catch it before then.
 */

const clientRoot = resolve(__dirname, '../..')
const SOURCES = [
  'pages/studio.vue',
  'pages/studio',
  'components/studio',
  'components/layouts/AppSidebar.vue',
  'composables/studio',
]

function files(path: string): string[] {
  const absolute = join(clientRoot, path)
  if (statSync(absolute).isFile()) return [absolute]
  return readdirSync(absolute, { withFileTypes: true }).flatMap(entry => files(relative(clientRoot, join(absolute, entry.name))))
    .filter(file => /\.(vue|js)$/.test(file))
}

function lookup(bundle: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), bundle)
}

function leafKeys(node: unknown, prefix = ''): string[] {
  if (!node || typeof node !== 'object') return [prefix]
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => leafKeys(value, prefix ? `${prefix}.${key}` : key))
}

const sources = SOURCES.flatMap(files).map(file => readFileSync(file, 'utf8'))
const staticKeys = [...new Set(sources.flatMap(source => [...source.matchAll(/\bt\(\s*['"`](studio\.[A-Za-z0-9_.]+)['"`]/g)].map(match => match[1])))]

describe('studio translations', () => {
  it('finds the studio’s keys (guards against an empty sweep)', () => {
    expect(staticKeys.length).toBeGreaterThan(100)
  })

  it('has every key the studio asks for, in Hebrew and English', () => {
    const missing = staticKeys.flatMap(key => [
      typeof lookup(he, key) === 'string' ? null : `he:${key}`,
      typeof lookup(en, key) === 'string' ? null : `en:${key}`,
    ]).filter(Boolean)

    expect(missing).toEqual([])
  })

  it('has every key built from a value at runtime', () => {
    const dynamic = [
      ...HEALTH_KEYS.flatMap(key => ['label', 'badge', 'hint'].map(field => `studio.health.items.${key}.${field}`)),
      ...['occurrences', 'in_documents', 'logos', 'lines', 'version_dates'].map(key => `studio.plan.facts.${key}`),
      ...GRADE_KEYS.flatMap(grade => [`studio.grades.${grade}.label`, `studio.grades.${grade}.description`]),
      ...['approved', 'rejected', 'rolled_back', 'skipped'].map(decision => `studio.grades.decisions.${decision}`),
      ...['rename_entity', 'replace_logo', 'insert_line', 'bump_version_label', 'unknown'].map(type => `studio.plan.rule_types.${type}`),
      ...['rename', 'logo', 'insert', 'version', 'unknown'].map(key => `studio.plan.headline.${key}`),
      ...['review', 'keep', 'replace'].map(value => `studio.plan.legal.${value}`),
      ...['brand_reference', 'legal_instrument', 'law_citation', 'other_entity'].map(value => `studio.plan.ambiguous.classes.${value}`),
      ...['busy', 'no_plan', 'no_documents', 'no_rules', 'questions', 'read_only'].map(value => `studio.plan.launch.blocked.${value}`),
      ...['draft', 'planning', 'planned', 'previewing', 'ready', 'running', 'completed', 'completed_with_issues', 'failed', 'cancelled', 'rolled_back'].map(status => `studio.runs.status.${status}`),
      ...['completed', 'completed_with_issues', 'failed', 'cancelled', 'rolled_back'].map(status => `studio.results.title.${status}`),
      ...['waiting', 'uploading', 'added', 'failed', 'cancelled'].map(status => `studio.upload.status.${status}`),
      ...['type', 'size', 'empty', 'server', 'lost', 'halted'].map(reason => `studio.upload.reasons.${reason}`),
      ...['he', 'ar', 'mixed', 'other'].map(language => `studio.filters.language.${language}`),
      ...['above_footer_code', 'below_header', 'end_of_document', 'footer', 'header', 'auto'].map(place => `studio.plan.placement.${place}`),
      ...['read', 'find', 'write'].map(step => `studio.plan.planning.steps.${step}`),
      ...['replace_text', 'delete_text', 'insert_text', 'replace_image'].map(type => `studio.plan.rule_types.${type}`),
      ...['replace_one', 'replace_many', 'delete_line', 'delete_span'].map(key => `studio.plan.headline.${key}`),
      ...['line', 'span'].map(scope => `studio.plan.delete.${scope}`),
      ...['after_text', 'before_text'].map(place => `studio.plan.placement.${place}`),
      ...['deleted_lines', 'deleted_spans'].map(key => `studio.plan.facts.${key}`),
      ...['failed', 'inspecting', 'processing'].map(status => `studio.map.status.${status}`),
      ...['fixed_text', 'title', 'placeholder', 'ignore', 'declaration', 'signatures', 'letterhead', 'other'].map(kind => `studio.templates.correct.area_at.${kind}`),
      ...['declaration_signatures', 'declaration', 'signatures'].map(kind => `studio.templates.correct.area_then_kept.${kind}`),
    ]

    const missing = dynamic.flatMap(key => [
      typeof lookup(he, key) === 'string' ? null : `he:${key}`,
      typeof lookup(en, key) === 'string' ? null : `en:${key}`,
    ]).filter(Boolean)

    expect(missing).toEqual([])
  })

  it('keeps Hebrew and English in step', () => {
    const hebrew = leafKeys((he as Record<string, unknown>).studio, 'studio').sort()
    const english = leafKeys((en as Record<string, unknown>).studio, 'studio').sort()
    expect(english).toEqual(hebrew)
  })

  it('pluralizes with exactly one and many', () => {
    const plural = leafKeys((he as Record<string, unknown>).studio, 'studio')
      .map(key => [key, lookup(he, key)] as const)
      .filter(([, message]) => typeof message === 'string' && message.includes('|'))

    plural.forEach(([key, message]) => {
      expect((message as string).split('|'), key).toHaveLength(2)
    })
  })
})
