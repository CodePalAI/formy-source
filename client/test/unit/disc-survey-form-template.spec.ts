import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { initForm } from '../../composables/forms/initForm.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { blockRequiredPlanFeature } from '../../lib/forms/block-plan-gates.js'
import { resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'
import { buildCreateFormData } from '../../lib/forms/createFlow.js'
import FormLogicPropertyResolver from '../../lib/forms/FormLogicPropertyResolver.js'
import { TEMPLATE_CONTENT_DIR, templateContentFileError } from '../../lib/templates/template-content-files.mjs'
import { ownTemplateContentHe } from '../support/template-content.js'

// The DISC questionnaire's own contract. Everything is read from its content
// file, so a copy edit only fails here when it breaks a promise the page makes
// about the form: the scoring, the result paragraphs, the settings, the plan
// budget and the trademark rules.

type Option = { id: string, name: string }
type Field = { id: string, type: string, content?: string, help?: string, hidden?: boolean, select?: { options: Option[] } }
type Pair = Field & { select: { options: Option[] } }
type Form = { properties: Field[], [setting: string]: unknown }
type TemplateRecord = { structure: Form, questions: Array<{ question: string, answer: string }>, [key: string]: unknown }

const SLUG = 'disc-survey-form-template'
const STYLES = ['d', 'i', 's', 'c']
const RAW = readFileSync(join(TEMPLATE_CONTENT_DIR, `${SLUG}.json`), 'utf8')
const record = (ownTemplateContentHe as Record<string, TemplateRecord>)[SLUG]
const structure = record.structure
// createFlow.js has no JSDoc, so TypeScript would read its `= null` defaults as the only values allowed.
const createFormData = buildCreateFormData as (options: Record<string, unknown>) => Form

const byId = (form: Form, id: string) => {
  const field = form.properties.find(candidate => candidate.id === id)
  if (!field) throw new Error(`${id} is missing`)
  return field
}
const pairsOf = (form: Form) => form.properties.filter((field): field is Pair => field.id.startsWith('dsc-pair-'))
const styleOf = (option: Option) => option.id.slice(-1)
const plain = (html: unknown) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

// What a visitor reads about the form: the page and every block the form shows.
const pageText = [
  record.seo_description,
  record.short_description,
  record.description,
  ...record.questions.flatMap(({ question, answer }) => [question, answer]),
  ...structure.properties.map(field => field.content || ''),
].map(plain).join('\n')

// The create page's own path: Formy's defaults for a new form, then the
// template on top (pages/forms/create/index.vue, handlePredefined).
let created: Form

beforeAll(() => {
  vi.stubGlobal('useForm', (data: object) => ({ data: () => structuredClone(data) }))
  const base = initForm({ title: 'טופס חדש', workspace_id: 1, no_branding: false, visibility: 'draft' }, false).data()
  vi.unstubAllGlobals()
  created = createFormData({
    baseFormData: base,
    structure,
    presentationStyle: 'focused',
    preserveStructureStyle: true,
    seedImage: false,
    sourceTemplate: SLUG,
  })
})

// One answer per pair, given as the style of the sentence picked.
function fill(form: Form, choose: (pair: Pair, index: number) => string) {
  return Object.fromEntries(pairsOf(form).map((pair, index) => {
    const style = choose(pair, index)
    return [pair.id, pair.select.options.find(option => styleOf(option) === style)?.name]
  }))
}

function outcome(form: Form, data: Record<string, unknown>) {
  const values = resolveLiveComputedValues(form, data)
  const merged = { ...data, ...values }
  return {
    totals: Object.fromEntries(STYLES.map(style => [style, values[`dsc-total-${style}`]])),
    shown: STYLES.filter(style => !new FormLogicPropertyResolver(byId(form, `dsc-result-${style}`), merged).isHidden()),
  }
}

describe('DISC questionnaire: create from template', () => {
  it('keeps every field, its classic pages and the pinned settings over the new-form defaults', () => {
    expect(created.properties.map(field => field.id)).toEqual(structure.properties.map(field => field.id))
    expect(created).toMatchObject({
      presentation_style: 'classic',
      language: 'he',
      layout_rtl: true,
      auto_save: false,
      enable_partial_submissions: false,
      editable_submissions: false,
      re_fillable: false,
      re_fill_button_text: 'מילוי לאדם הבא',
      show_progress_bar: true,
      use_captcha: false,
      max_submissions_count: null,
      submitted_text: structure.submitted_text,
      template_source: { slug: SLUG },
    })
  })
})

describe('DISC questionnaire: the pairs', () => {
  it('is 18 required one-of-two choices, each style in 9 pairs and against each other style 3 times', () => {
    const pairs = pairsOf(structure)
    expect(pairs).toHaveLength(18)
    const meetings: Record<string, number> = {}
    for (const pair of pairs) {
      expect(pair).toMatchObject({ type: 'select', required: true, without_dropdown: true, option_scores_enabled: true })
      expect(pair.hidden).not.toBe(true)
      const styles = pair.select.options.map(styleOf)
      expect(styles).toHaveLength(2)
      expect(new Set(styles).size).toBe(2)
      for (const style of styles) expect(STYLES).toContain(style)
      const key = [...styles].sort().join('')
      meetings[key] = (meetings[key] || 0) + 1
    }
    for (const style of STYLES) {
      expect(pairs.filter(pair => pair.select.options.some(option => styleOf(option) === style))).toHaveLength(9)
    }
    expect(Object.values(meetings)).toEqual([3, 3, 3, 3, 3, 3])
  })
})

describe('DISC questionnaire: scoring and result paragraphs', () => {
  // Every reachable score: per meeting of two styles, how many of its three
  // pairs went to the first style. 4^6 = 4096 answer sets, each scored by the
  // live formula engine and shown through the live logic resolver.
  it('credits the chosen sentence and shows the paragraph of every top style, ties included', () => {
    const groups: Record<string, string[]> = {}
    const keyOf: Record<string, string> = {}
    for (const pair of pairsOf(created)) {
      const key = pair.select.options.map(styleOf).sort().join('')
      ;(groups[key] ||= []).push(pair.id)
      keyOf[pair.id] = key
    }
    const keys = Object.keys(groups)
    expect(keys).toHaveLength(6)

    const seen = new Set<number>()
    for (let code = 0; code < 4 ** keys.length; code++) {
      const firstCount = Object.fromEntries(keys.map((key, index) => [key, Math.floor(code / 4 ** index) % 4]))
      const data = fill(created, (pair) => {
        const key = keyOf[pair.id]
        return groups[key].indexOf(pair.id) < firstCount[key] ? key[0] : key[1]
      })
      const expected: Record<string, number> = Object.fromEntries(STYLES.map(style => [style, 0]))
      for (const pair of pairsOf(created)) {
        expected[styleOf(pair.select.options.find(option => option.name === data[pair.id])!)]++
      }
      const { totals, shown } = outcome(created, data)
      expect(totals).toEqual(expected)
      const top = Math.max(...Object.values(expected))
      expect(shown).toEqual(STYLES.filter(style => expected[style] === top))
      seen.add(shown.length)
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3])
  }, 120_000)

  it('names its own style in each result paragraph and keeps the paragraphs hidden until the logic shows them', () => {
    for (const style of STYLES) {
      const block = byId(structure, `dsc-result-${style}`)
      expect(block).toMatchObject({ type: 'nf-text', hidden: true, logic: { actions: ['show-block'] } })
      expect(plain(block.content)).toContain(`${style.toUpperCase()},`)
    }
  })

  it('reads every total as a number out of the pairs each style appears in', () => {
    for (const style of STYLES) {
      const total = byId(structure, `dsc-total-${style}`)
      expect(total).toMatchObject({ type: 'computed', mode: 'number' })
      expect(total.help).toBe(`מתוך ${pairsOf(structure).length / 2}`)
    }
  })
})

describe('DISC questionnaire: the numbers the page states', () => {
  it('matches every count in the copy to the form', () => {
    const pairs = pairsOf(structure)
    const fields = structure.properties.filter(field => !field.type.startsWith('nf-'))
    const freeLimit = FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form
    const pages: Field[][] = [[]]
    for (const field of structure.properties) {
      if (field.type === 'nf-page-break') pages.push([])
      else pages[pages.length - 1].push(field)
    }
    const pairsPerPage = pages.map(page => page.filter(field => field.id.startsWith('dsc-pair-')).length).filter(Boolean)

    const claims: Array<[RegExp, number]> = [
      [/(\d+) צמדי משפטים/g, pairs.length],
      [/כל (\d+) המשפטים/g, pairs.length * 2],
      [/מופיע ב-(\d+) צמדים/g, pairs.length / 2],
      [/כל סגנון אחר (\d+) פעמים/g, pairs.length / 6],
      [/מ-0 עד (\d+)/g, pairs.length / 2],
      [/בין 0 ל-(\d+)/g, pairs.length / 2],
      [/תמיד (\d+)/g, pairs.length],
      [/בנוי מ-(\d+) מסכים/g, pages.length],
      [/חלק 1: (\d+) צמדים/g, pairsPerPage[0]],
      [/חלק 2: עוד (\d+) צמדים/g, pairsPerPage[1]],
      [/בשני מסכים של (\d+)/g, pairsPerPage[0]],
      [/בתבנית (\d+) שדות/g, fields.length],
      [/(\d+) מתוך \d+ השדות/g, fields.length],
      [/\d+ מתוך (\d+) השדות/g, freeLimit],
      [/מאפשר (?:עד )?(\d+)/g, freeLimit],
      [/נשארים (\d+) להוספה/g, freeLimit - fields.length],
    ]
    expect(pairsPerPage).toEqual([pairs.length / 2, pairs.length / 2])
    for (const [pattern, actual] of claims) {
      const stated = [...pageText.matchAll(pattern)].map(match => Number(match[1]))
      expect(stated.length, String(pattern)).toBeGreaterThan(0)
      expect(stated, String(pattern)).toEqual(stated.map(() => actual))
    }
    expect(fields.length).toBeLessThanOrEqual(freeLimit)
  })

  it('uses nothing the Free plan gates', () => {
    for (const field of structure.properties) {
      expect(blockRequiredPlanFeature(field), field.id).toBeNull()
    }
    expect(structure.enable_partial_submissions).toBe(false)
    expect(structure.redirect_url).toBeNull()
  })
})

describe('DISC questionnaire: what the page says the form does', () => {
  it('asks for no email, offers no send-again button but has its text ready, sets no response limit and keeps the score out of the thank-you', () => {
    expect(structure.properties.some(field => field.type === 'email')).toBe(false)
    expect(structure).toMatchObject({ re_fillable: false, re_fill_button_text: 'מילוי לאדם הבא', max_submissions_count: null })
    expect(plain(structure.submitted_text)).toContain('DISC')
    expect(structure.submitted_text).not.toContain('mention')
  })

  it('tells people who gets their answers before it asks who they are, and lets each choose what the group sees', () => {
    const ids = structure.properties.map(field => field.id)
    expect(ids.indexOf('dsc-privacy-notice')).toBeLessThan(ids.indexOf('dsc-name'))
    const notice = plain(byId(structure, 'dsc-privacy-notice').content)
    for (const use of ['להערכת עובדים', 'לקידום', 'לגיוס']) expect(notice).toContain(use)
    expect(byId(structure, 'dsc-share')).toMatchObject({ type: 'select', required: true })
    expect(byId(structure, 'dsc-share').select?.options).toHaveLength(2)
    expect(byId(structure, 'dsc-name')).toMatchObject({ type: 'text', required: true, max_char_limit: 80 })
    expect(byId(structure, 'dsc-team')).toMatchObject({ type: 'text', max_char_limit: 80 })
  })
})

describe('DISC questionnaire: claims and marks', () => {
  it('says plainly that it is not validated and not for hiring', () => {
    const answerTo = (topic: string) => record.questions.find(({ question }) => question.includes(topic))?.answer
    expect(answerTo('מאומת')).toMatch(/^לא\./)
    expect(answerTo('בגיוס')).toMatch(/^לא\./)
  })

  it('writes DISC generically, names MBTI only in one attributed answer with no link, and carries no upstream content or image', () => {
    expect(RAW).not.toContain('DiSC')
    expect(templateContentFileError(JSON.parse(RAW), SLUG), 'the owned-file rules, upstream mentions included').toBeNull()
    expect(RAW, 'the cover comes from covers/<slug>.json, so the record names no image').not.toMatch(/\.(?:jpe?g|png|webp|avif|gif|svg)\b/i)
    expect(RAW).not.toMatch(/href=\\?"[^"]*(mbti|myersbriggs)/i)
    for (const key of ['name', 'h1', 'seo_title', 'seo_description', 'short_description', 'description']) {
      expect(record[key], key).not.toMatch(/MBTI|Myers/i)
    }
    expect(JSON.stringify(structure)).not.toMatch(/MBTI|Myers/i)
    const mbti = record.questions.filter(({ question, answer }) => /MBTI/.test(question + answer))
    expect(mbti).toHaveLength(1)
    expect(mbti[0].answer).toContain('סימני מסחר רשומים של Myers & Briggs Foundation')
    // In right-to-left text a bare ® jumps to the far side of "MBTI".
    for (const { question, answer } of mbti) {
      expect(question + answer).not.toMatch(/®(?!\u200E)/)
    }
  })
})
