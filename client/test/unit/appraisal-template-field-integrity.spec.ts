import { describe, expect, it } from 'vitest'
import content from '~/data/templates/content/employee-performance-appraisal-form-template.json'
import { buildPdfBlocks } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { templateContentFileError } from '~/lib/templates/template-content-files.mjs'
import { localizeTemplateForLocale } from '../support/template-content.js'

const slug = 'employee-performance-appraisal-form-template'
const template = content.template
const structure = template.structure
const fields = structure.properties
const byId = (id: string) => {
  const field = fields.find(candidate => candidate.id === id)
  if (!field) throw new Error(`No block with the id ${id}`)
  return field
}

// Technical projection of the frozen public API catalog (September 5, 2026). The API still serves
// this row for the slug, but the page renders the Formy-owned file, so none of it may reach the page.
const apiFields = [
  { id: '98c56e99-6687-425c-9a04-508aa62eacca', name: 'Title', type: 'nf-text', align: 'left', content: '<h1>Employee Performance Appraisal Form</h1>' },
  { id: '7f687ff6-9ba2-4931-a9fd-68380195b0e5', name: 'Employee Name', type: 'text', hidden: false, required: true },
  { id: '63df8ca1-ede3-4ec0-892d-55e98d5989ca', name: 'Employee ID', type: 'text', hidden: false, required: true },
  { id: '3869771a-8b62-48b8-ac22-00dbc3c2bda5', name: 'Department', type: 'text', hidden: false, required: true },
  { id: '02e4e3a9-33ad-4ed7-b973-74997ad03390', name: 'Overall Performance Rating', type: 'number', hidden: false, required: true, is_rating: true, rating_max_value: 5 },
  { id: 'f96670ff-eabb-445f-b361-96422b5ad04b', name: 'Goals Achieved', type: 'text', hidden: false, required: true },
  { id: '5c0e405c-8054-45cb-8641-dd37675391a3', name: 'Areas of Improvement', type: 'text', hidden: false, required: true },
  { id: '74672e2e-6ba8-4125-b396-8b76b3609842', name: "Manager's Comments", type: 'text', hidden: false, required: true },
  { id: 'a6fa07e7-3099-44b7-a453-8411823f5842', name: 'Employee Signature', type: 'signature', hidden: false, required: true },
]
const apiTemplate = { slug, structure: { title: 'Employee Performance Appraisal Form', properties: apiFields } }

// The Formy-original form (revamped 2026-10-14), in the order the manager meets it. The logic keys
// on these ids, and the self-assessment (performance-evaluation-form-template) mirrors the criteria,
// so changing one should be a deliberate edit to both.
const FIELDS = [
  ['epa-intro', 'nf-text'],
  ['epa-employee-name', 'text'],
  ['epa-role', 'text'],
  ['epa-team', 'text'],
  ['epa-evaluator', 'text'],
  ['epa-period', 'text'],
  ['epa-meeting-date', 'date'],
  ['epa-ratings-intro', 'nf-text'],
  ['epa-quality', 'scale'],
  ['epa-goals', 'scale'],
  ['epa-knowledge', 'scale'],
  ['epa-ownership', 'scale'],
  ['epa-teamwork', 'scale'],
  ['epa-service', 'scale'],
  ['epa-learning', 'scale'],
  ['epa-manages-people', 'checkbox'],
  ['epa-leadership', 'scale'],
  ['epa-strengths', 'text'],
  ['epa-improve', 'text'],
  ['epa-summary-intro', 'nf-text'],
  ['epa-overall', 'select'],
  ['epa-plan-change', 'text'],
  ['epa-plan-support', 'text'],
  ['epa-plan-review-date', 'date'],
  ['epa-next-goals', 'text'],
  ['epa-development', 'text'],
  ['epa-employee-comments', 'text'],
  ['epa-privacy-notice', 'nf-text'],
]
const CRITERIA = ['epa-quality', 'epa-goals', 'epa-knowledge', 'epa-ownership', 'epa-teamwork', 'epa-service', 'epa-learning']
const PLAN = ['epa-plan-change', 'epa-plan-support', 'epa-plan-review-date']
// One scale for the criteria and the overall assessment, lowest first.
const LEVELS = ['מתחת לציפיות', 'עמידה חלקית בציפיות', 'בהתאם לציפיות', 'מעל הציפיות']

// The support helper is plain JavaScript, so tsc can't see what it returns. The specs read the page's
// blocks through it, and each block has at least an id, a name and a type.
type LocalizedTemplate = { provenance?: unknown, structure: { properties: Array<{ id: string, name: string, type: string }> } }
const localize = (input: object) => localizeTemplateForLocale(input) as LocalizedTemplate
const text = (html?: string) => (html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const editorial = JSON.stringify([template.short_description, template.description, template.questions])

describe('employee performance appraisal template', () => {
  it('is a valid Formy-owned content file', () => {
    expect(templateContentFileError(content, slug)).toBeNull()
    expect(isFormyOwned(content)).toBe(true)
    expect(content).toMatchObject({ schema: 1, origin: 'formy', replaced: 'upstream_proxy' })
    expect(template).toMatchObject({ id: `fallback-${slug}`, slug })
  })

  describe('the page renders the owned record, whatever the API row holds', () => {
    it.each([
      ['frozen nine-field API shape', apiTemplate],
      ['absent structure', { slug }],
      ['absent field list', { slug, structure: { title: 'Legacy appraisal' } }],
      ['empty field list', { slug, structure: { properties: [] } }],
      ['legacy unrelated ids and types', {
        slug,
        structure: { properties: [{ id: 'legacy-score', type: 'number', name: 'Score', required: true, is_rating: true, rating_max_value: 5 }] },
      }],
      ['reordered API fields', { slug, structure: { properties: [...apiFields].reverse() } }],
      ['reordered owned blocks', { slug, structure: { properties: [...fields].reverse() } }],
    ])('with %s', (_source, input) => {
      const before = JSON.stringify(input)
      const localized = localize(input)
      expect(localized).toMatchObject(template)
      expect(localized.provenance).toEqual({ origin: 'formy', replaced: 'upstream_proxy', revamped_at: content.revamped_at })
      expect(localized.structure.properties.map(field => field.id)).toEqual(FIELDS.map(([id]) => id))
      // The input is the API's cached row: rendering must not change it.
      expect(JSON.stringify(input)).toBe(before)
    })

    it('carries no upstream id, label, rating or signature field', () => {
      const localized = localize(apiTemplate)
      const ids = new Set(localized.structure.properties.map(field => field.id))
      const names = new Set(localized.structure.properties.map(field => field.name))
      expect(apiFields.filter(field => ids.has(field.id) || names.has(field.name))).toEqual([])
      expect(localized.structure.properties.some(field => 'is_rating' in field || 'rating_max_value' in field)).toBe(false)
      expect(localized.structure.properties.some(field => ['signature', 'number', 'rating', 'files', 'payment'].includes(field.type))).toBe(false)
    })

    it('renders the same record when localizing an already localized one', () => {
      expect(localize(localize(apiTemplate))).toEqual(localize(apiTemplate))
    })
  })

  it('keeps every block id and type, in order, with nothing extra', () => {
    expect(fields.map(field => [field.id, field.type])).toEqual(FIELDS)
    expect(fields.every(field => typeof field.name === 'string' && field.name.length > 0)).toBe(true)
    expect(fields.every(field => /^epa-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(field.id))).toBe(true)
  })

  it('pins the settings an appraisal round depends on', () => {
    expect(structure).toMatchObject({
      language: 'he',
      layout_rtl: true,
      // The heading, the scale legend and the privacy notice sit with the questions on one page.
      presentation_style: 'classic',
      // initForm defaults auto_save to true; a draft of another person's appraisal would stay in the browser.
      auto_save: false,
      // Partial submissions also keep unsent answers in the browser (usePendingSubmission stores them
      // when either setting is on), so the template pins it off rather than leaning on the column default.
      enable_partial_submissions: false,
      // initForm defaults save_for_later to true as well; on Basic and up that offers "שמירה והמשך אחר כך", which
      // keeps a half-written appraisal for later.
      save_for_later: false,
      // The demo renders this structure without initForm's colour, and white on its blue-500 fallback is
      // 3.76:1. White on #2563eb is 5.17:1, and filledControlTheme leaves it as it is.
      color: '#2563eb',
      // The form's link is for the team, not for search results (initForm defaults it to true).
      can_be_indexed: false,
      // One appraisal per employee; the manager starts the next one with the re-fill button.
      re_fillable: true,
      re_fill_button_text: 'הערכה נוספת',
      submit_button_text: 'שמירת ההערכה',
      // The thank-you page offers the PDF the manager hands over at the end of the conversation. A submission's
      // PDF evaluates the rules, so the improvement plan and the leadership rating print exactly when revealed.
      // include_hidden_fields stays off: with it on, an answer the rules hide prints whenever the response keeps one.
      pdf_settings: { enabled: true, show_on_thank_you: true, include_hidden_fields: false },
      // Test submissions count toward a limit, so the template sets none.
      max_submissions_count: null,
      use_captcha: false,
    })
  })

  it('requires who, when and the written assessment, and leaves the rest optional', () => {
    expect(fields.filter(field => field.required).map(field => field.id)).toEqual([
      'epa-employee-name', 'epa-role', 'epa-evaluator', 'epa-period', 'epa-meeting-date',
      'epa-quality', 'epa-goals', 'epa-knowledge', 'epa-ownership', 'epa-teamwork', 'epa-learning',
      'epa-strengths', 'epa-improve', 'epa-overall', 'epa-next-goals',
    ])
    // Not every role serves customers, so its criterion is optional and its help says when to skip it.
    expect(byId('epa-service').required).toBe(false)
    expect(byId('epa-service').help).toContain('השאירו ריק')
    for (const id of ['epa-strengths', 'epa-improve', 'epa-next-goals', 'epa-development', 'epa-employee-comments']) {
      expect(byId(id).multi_lines, id).toBe(true)
    }
  })

  it('rates seven criteria and the overall assessment on one four-level scale', () => {
    for (const id of [...CRITERIA, 'epa-leadership']) {
      expect(byId(id), id).toMatchObject({ type: 'scale', scale_min_value: 1, scale_max_value: 4, scale_step_value: 1 })
      expect(byId(id).help, id).toBeTruthy()
    }
    const overall = byId('epa-overall')
    expect(overall.select?.options).toEqual([
      { id: 'epa-overall-below', name: LEVELS[0] },
      { id: 'epa-overall-partial', name: LEVELS[1] },
      { id: 'epa-overall-meets', name: LEVELS[2] },
      { id: 'epa-overall-above', name: LEVELS[3] },
    ])
    // All four levels on screen at once, as a radio group, not a dropdown.
    expect(overall.without_dropdown).toBe(true)
    // The overall assessment is the manager's judgement, not an average the form computes.
    expect(overall.help).toContain('זה לא ממוצע')
    // The legend above the criteria numbers the same four levels, so 1–4 in the export reads the same way.
    const legend = byId('epa-ratings-intro').content
    LEVELS.forEach((level, index) => expect(legend).toContain(`${level} (${index + 1})`))
  })

  it('adds the leadership rating only when the role includes managing people, and then requires it', () => {
    expect(byId('epa-manages-people')).toMatchObject({ type: 'checkbox', required: false })
    expect(byId('epa-leadership')).toMatchObject({ hidden: true, required: false })
    expect(byId('epa-leadership').logic).toEqual({
      conditions: {
        operatorIdentifier: 'and',
        children: [{
          identifier: 'epa-manages-people',
          value: { operator: 'is_checked', property_meta: { id: 'epa-manages-people', type: 'checkbox' } },
        }],
      },
      actions: ['show-block', 'require-answer'],
    })
  })

  it('opens the improvement plan only below expectations or when they are partly met, and then requires it', () => {
    const lowLevel = (level: string) => ({
      identifier: 'epa-overall',
      value: { operator: 'equals', property_meta: { id: 'epa-overall', type: 'select' }, value: level },
    })
    for (const id of PLAN) {
      expect(byId(id), id).toMatchObject({ hidden: true, required: false })
      expect(byId(id).logic, id).toEqual({
        conditions: { operatorIdentifier: 'or', children: [lowLevel(LEVELS[0]), lowLevel(LEVELS[1])] },
        actions: ['show-block', 'require-answer'],
      })
    }
    // A select answer is its option's name, so the condition values must be the option names.
    const optionNames = byId('epa-overall').select?.options.map(option => option.name)
    expect(optionNames).toEqual(expect.arrayContaining([LEVELS[0], LEVELS[1]]))
    expect(byId('epa-plan-review-date').disable_past_dates).toBe(true)
    // An answer that logic hides again is dropped at submit (LogicHiddenAnswers), so a plan written at a low level
    // and then hidden by a higher one is not stored or printed. The page says so, and nothing asks to delete it first.
    expect(byId('epa-plan-change').help).not.toContain('מחקו')
    expect(text(template.description)).toContain('השדות נסגרים ומה שכתבתם בהם לא נשמר')
  })

  it('prints the plan and the leadership rating on a submission\'s PDF exactly when the answers reveal them', () => {
    const printed = (answers: Record<string, unknown>) => (buildPdfBlocks(structure, {
      submission: answers,
      includeHiddenFields: structure.pdf_settings.include_hidden_fields,
    }) as Array<{ id: string, answer?: unknown }>)
      .filter(block => block.answer !== undefined && block.answer !== null && block.answer !== '')
      .map(block => block.id)
    const revealedByRules = ['epa-leadership', ...PLAN]
    const answers = {
      'epa-employee-name': 'נועה לוי',
      'epa-leadership': 3,
      'epa-plan-change': 'כל פנייה נענית תוך יומיים',
      'epa-plan-support': 'שיחת מעקב שבועית',
      'epa-plan-review-date': '2026-12-01',
    }
    expect(printed({ ...answers, 'epa-manages-people': true, 'epa-overall': LEVELS[1] }))
      .toEqual(expect.arrayContaining(['epa-employee-name', ...revealedByRules]))
    // The server keeps an owner's edit even where the rules hide it, so a raised level must not print the old plan.
    const raised = printed({ ...answers, 'epa-manages-people': false, 'epa-overall': LEVELS[2] })
    expect(raised).toContain('epa-employee-name')
    for (const id of revealedByRules) expect(raised).not.toContain(id)
  })

  it('rates work rather than character, and keeps protected absence and sensitive data out', () => {
    const legend = text(byId('epa-ratings-intro').content)
    expect(legend).toContain('בלי תכונות אופי')
    expect(legend).toContain('היעדרות בגלל מילואים, היריון, טיפולי פוריות או הורות אינה סיבה להוריד דירוג')
    // No input asks about pay, health, family or attendance (privacy law s.3, equal opportunities law).
    const prompts = fields.filter(field => !field.type.startsWith('nf-'))
      .map(field => [field.name, field.help, field.placeholder].filter(Boolean).join(' '))
    expect(prompts.filter(prompt => /שכר|בונוס|בריאות|רפואי|מחלה|חיי המשפחה|בני משפחה|מצב משפחתי|ילדים|היריון|הריון|נוכחות|זמינות|אופי|אישיות/.test(prompt))).toEqual([])
  })

  it('names the employee in the confirmation and points to the PDF and the next appraisal', () => {
    expect(structure.submitted_text).toContain('mention-field-id="epa-employee-name"')
    expect(structure.submitted_text).toContain('"הורדת התגובה כ-PDF"')
    expect(structure.submitted_text).toContain(`"${structure.re_fill_button_text}"`)
    // Nothing is emailed to the employee: the copy is the PDF the manager hands over.
    expect(structure.submitted_text).not.toMatch(/מייל|דוא"ל|נשלח/)
  })

  it('leaves the business details to the owner as brackets, and keeps them out of the closing texts', () => {
    // A no-break space keeps the bracket on one line where the heading wraps (the phone demo).
    expect(byId('epa-intro').content).toMatch(/^<h2>[^<]*\[שם\u00a0העסק\][^<]*<\/h2>/)
    // Privacy law s.11: purpose, who sees it, no legal duty, what happens without it, access and correction.
    const notice = byId('epa-privacy-notice').content
    for (const piece of [
      '[שם העסק]',
      '[המנהל או המנהלת הישירים ולמשאבי אנוש]',
      '[שם ומייל לפניות בנושא פרטיות]',
      'אין חובה חוקית למסור את המידע',
      'בלי השדות המסומנים בכוכבית לא ניתן לשמור את ההערכה',
      'רשאי לעיין במידע עליו ולבקש לתקן',
    ]) {
      expect(notice).toContain(piece)
    }
    expect(fields.at(-1)?.id).toBe('epa-privacy-notice')
    // Closing texts appear when nobody is checking the form, so they carry no brackets to forget.
    for (const closing of [structure.closed_text, structure.max_submissions_reached_text]) {
      expect(closing).toBeTruthy()
      expect(closing).not.toContain('[')
    }
  })

  describe('the page', () => {
    it('is the manager\'s appraisal, distinct from the self-assessment and from the employee survey', () => {
      expect(template.related_templates[0]).toBe('performance-evaluation-form-template')
      expect(template.related_templates).toContain('employee-feedback-and-satisfaction-survey-template')
      expect(template.description).toContain('href="/templates/performance-evaluation-form-template"')
      expect(template.description).toContain('href="/templates/employee-feedback-and-satisfaction-survey-template"')
      expect(template.description).toContain('המנהל או המנהלת ממלאים את הטופס, ולכן הוא לא מתאים להערכה עצמית')
      expect(template.description).toContain('סקר עובדים הוא כלי נפרד')
    })

    it('promises no review-cycle machinery, no 360 round and no anonymity', () => {
      expect(JSON.stringify(content)).not.toContain('360')
      expect(editorial).not.toMatch(/אנונימ/)
      expect(template.description).toContain('Formy היא לא מערכת לניהול ביצועים')
      expect(template.description).toContain('לא שולחת תזכורות אוטומטיות')
    })

    it('says who can see the appraisals, read-only members included', () => {
      for (const sentence of [
        'מנהלים שממלאים את הטופס דרך הקישור לא רואים את טבלת התגובות',
        'במסלול החינמי ובמסלול לייט רק בעל החשבון',
        'גם בהרשאת "קריאה בלבד"',
        'Formy לא מגבילה חברי צוות להערכות של העובדים שלהם',
      ]) {
        expect(template.description).toContain(sentence)
      }
      const access = template.questions.find(({ answer }) => answer.includes('קריאה בלבד'))
      expect(access?.answer).toContain('במסלול החינמי ובמסלול לייט')
      expect(access?.answer).toContain('אין אפשרות להגביל מנהלים')
    })

    it('says why pay, health and family fields stay out', () => {
      expect(template.description).toContain('href="https://he.wikisource.org/wiki/חוק_הגנת_הפרטיות#סעיף_3"')
      expect(template.description).toContain('הטופס גם לא שואל על שכר, בונוס או העלאה')
      expect(template.description).toContain('אל תוסיפו שדות על בריאות או על חיי המשפחה')
    })

    it('makes no fairness, objectivity or candour claim', () => {
      for (const claim of [
        'תהליך הערכת ביצועים מסודר, הוגן ושקוף',
        'זה מצמצם הטיות אישיות',
        'שילוב כזה הופך את ההערכה לאובייקטיבית',
        'מעלה את כנות התשובות ואת אחוזי המענה',
        'כדי לשמור על אנונימיות אמיתית',
      ]) {
        expect(editorial).not.toContain(claim)
      }
      expect(editorial).not.toMatch(/אובייקטיב|הוגנ|הוגן|שקוף|שקיפות|הטיות/)
    })

    it('counts the fields the free plan answer promises', () => {
      const inputs = fields.filter(field => !field.type.startsWith('nf-')).length
      const free = template.questions.find(({ question }) => question.includes('בחינם'))
      expect(free?.answer).toContain(`${inputs} השדות`)
      expect(inputs).toBeLessThanOrEqual(30)
    })

    it('keeps the section anchors', () => {
      expect([...template.description.matchAll(/<h2 id="([^"]+)"/g)].map(match => match[1])).toEqual([
        'epa-contents', 'epa-scale', 'epa-examples', 'epa-improvement-plan', 'epa-fairness', 'epa-privacy',
        'epa-setup', 'epa-steps', 'epa-not', 'epa-related',
      ])
    })

    it('gives no anchor the id of a field, so the form and the jump links never share one', () => {
      // The template page renders the form preview, each block with its field id, on the same page as the
      // description. An anchor that reused a field's id would put two elements with one id on the page,
      // which is invalid HTML, and its jump link would land on the form instead of the section.
      const anchors = [...template.description.matchAll(/\sid="([^"]+)"/g)].map(match => match[1])
      const fieldIds = new Set(fields.map(field => field.id))
      expect(anchors.length).toBeGreaterThan(0)
      expect(anchors.filter(id => fieldIds.has(id))).toEqual([])
    })
  })
})
