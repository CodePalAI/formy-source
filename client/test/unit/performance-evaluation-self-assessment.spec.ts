import { describe, expect, it } from 'vitest'
import appraisal from '~/data/templates/content/employee-performance-appraisal-form-template.json'
import content from '~/data/templates/content/performance-evaluation-form-template.json'
import { buildPdfBlocks } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { templateContentFileError } from '~/lib/templates/template-content-files.mjs'
import { localizeTemplateForLocale } from '../support/template-content.js'

// performance-evaluation-form-template is the employee's self-assessment before the appraisal
// conversation. Its pair, employee-performance-appraisal-form-template, is the manager's appraisal.
const slug = 'performance-evaluation-form-template'
const APPRAISAL = 'employee-performance-appraisal-form-template'
const template = content.template
const structure = template.structure
const fields = structure.properties
const byId = (id: string) => {
  const field = fields.find(candidate => candidate.id === id)
  if (!field) throw new Error(`No block with the id ${id}`)
  return field
}
const appraisalById = (id: string) => {
  const field = appraisal.template.structure.properties.find(candidate => candidate.id === id)
  if (!field) throw new Error(`No appraisal block with the id ${id}`)
  return field
}

// The Formy-original form (revamped 2026-10-14), in the order the employee meets it.
const FIELDS = [
  ['esa-intro', 'nf-text'],
  ['esa-employee-name', 'text'],
  ['esa-role', 'text'],
  ['esa-team', 'text'],
  ['esa-manager', 'text'],
  ['esa-period', 'text'],
  ['esa-meeting-date', 'date'],
  ['esa-period-intro', 'nf-text'],
  ['esa-achievements', 'text'],
  ['esa-goals-review', 'text'],
  ['esa-obstacles', 'text'],
  ['esa-ratings-intro', 'nf-text'],
  ['esa-quality', 'scale'],
  ['esa-goals', 'scale'],
  ['esa-knowledge', 'scale'],
  ['esa-ownership', 'scale'],
  ['esa-teamwork', 'scale'],
  ['esa-service', 'scale'],
  ['esa-learning', 'scale'],
  ['esa-manages-people', 'checkbox'],
  ['esa-leadership', 'scale'],
  ['esa-ahead-intro', 'nf-text'],
  ['esa-strengths', 'text'],
  ['esa-improve', 'text'],
  ['esa-support', 'text'],
  ['esa-next-goals', 'text'],
  ['esa-development', 'text'],
  ['esa-topics', 'text'],
  ['esa-privacy-notice', 'nf-text'],
]
// The blocks the two forms share, by the part of the id after the prefix.
const SHARED = ['quality', 'goals', 'knowledge', 'ownership', 'teamwork', 'service', 'learning', 'manages-people', 'leadership']
const LEVELS = ['מתחת לציפיות', 'עמידה חלקית בציפיות', 'בהתאם לציפיות', 'מעל הציפיות']
const PROTECTED_ABSENCE = 'היעדרות בגלל מילואים, היריון, טיפולי פוריות או הורות אינה סיבה להוריד דירוג'

// The support helper is plain JavaScript, so tsc can't see what it returns. The specs read the page's
// blocks through it, and each block has at least an id, a name and a type.
type LocalizedTemplate = { provenance?: unknown, structure: { properties: Array<{ id: string, name: string, type: string }> } }
const localize = (input: object) => localizeTemplateForLocale(input) as LocalizedTemplate
const text = (html?: string) => (html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const editorial = JSON.stringify([template.short_description, template.description, template.questions])
const toAppraisalIds = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll('esa-', 'epa-'))

describe('employee self-assessment template', () => {
  it('is a valid Formy-owned content file', () => {
    expect(templateContentFileError(content, slug)).toBeNull()
    expect(isFormyOwned(content)).toBe(true)
    expect(content).toMatchObject({ schema: 1, origin: 'formy', replaced: 'upstream_proxy' })
    expect(template).toMatchObject({ id: `fallback-${slug}`, slug })
  })

  it.each([
    ['absent structure', { slug }],
    ['empty field list', { slug, structure: { properties: [] } }],
    ['legacy unrelated ids and types', {
      slug,
      structure: { properties: [{ id: 'legacy-score', type: 'number', name: 'Score', required: true, is_rating: true, rating_max_value: 5 }] },
    }],
    ['reordered owned blocks', { slug, structure: { properties: [...fields].reverse() } }],
  ])('renders the owned record on the page with %s from the API', (_source, input) => {
    const before = JSON.stringify(input)
    const localized = localize(input)
    expect(localized).toMatchObject(template)
    expect(localized.provenance).toEqual({ origin: 'formy', replaced: 'upstream_proxy', revamped_at: content.revamped_at })
    expect(localized.structure.properties.map(field => field.id)).toEqual(FIELDS.map(([id]) => id))
    expect(JSON.stringify(input)).toBe(before)
    expect(localize(localized)).toEqual(localized)
  })

  it('keeps every block id and type, in order, with nothing extra', () => {
    expect(fields.map(field => [field.id, field.type])).toEqual(FIELDS)
    expect(fields.every(field => typeof field.name === 'string' && field.name.length > 0)).toBe(true)
    expect(fields.every(field => /^esa-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(field.id))).toBe(true)
    expect(fields.some(field => ['signature', 'number', 'rating', 'files', 'payment'].includes(field.type))).toBe(false)
  })

  it('pins the settings one shared link for every employee depends on', () => {
    expect(structure).toMatchObject({
      language: 'he',
      layout_rtl: true,
      presentation_style: 'classic',
      // Every employee opens the same link, so a draft on a shared computer would greet the next one.
      auto_save: false,
      // Partial submissions also keep unsent answers in the browser (usePendingSubmission stores them
      // when either setting is on), so the template pins it off rather than leaning on the column default.
      enable_partial_submissions: false,
      // The demo renders this structure without initForm's colour, and white on its blue-500 fallback is
      // 3.76:1. White on #2563eb is 5.17:1, and filledControlTheme leaves it as it is.
      color: '#2563eb',
      // The form's link is for the team, not for search results (initForm defaults it to true).
      can_be_indexed: false,
      // One self-assessment per person: no button that invites a second one.
      re_fillable: false,
      submit_button_text: 'שליחת ההערכה העצמית',
      // The employee downloads a copy for the conversation; the email copy is not on the free plan.
      // A submission's PDF evaluates the rules, so the leadership rating prints exactly when the box reveals it.
      // include_hidden_fields stays off: with it on, an answer the rule hides prints whenever the response keeps one.
      pdf_settings: { enabled: true, show_on_thank_you: true, include_hidden_fields: false },
      max_submissions_count: null,
      use_captcha: false,
    })
  })

  it('requires who, the period in review, the self-rating and the way ahead', () => {
    expect(fields.filter(field => field.required).map(field => field.id)).toEqual([
      'esa-employee-name', 'esa-role', 'esa-manager', 'esa-period',
      'esa-achievements', 'esa-goals-review',
      'esa-quality', 'esa-goals', 'esa-knowledge', 'esa-ownership', 'esa-teamwork', 'esa-learning',
      'esa-strengths', 'esa-improve', 'esa-next-goals',
    ])
    // The meeting may not be scheduled yet when the questionnaire goes out.
    expect(byId('esa-meeting-date')).toMatchObject({ required: false, name: 'מועד שיחת ההערכה, אם נקבע' })
    for (const id of ['esa-achievements', 'esa-goals-review', 'esa-obstacles', 'esa-strengths', 'esa-improve', 'esa-support', 'esa-next-goals', 'esa-development', 'esa-topics']) {
      expect(byId(id).multi_lines, id).toBe(true)
    }
  })

  describe('the pair with the manager\'s appraisal', () => {
    it('rates the same criteria, explained the same way, on the same scale', () => {
      for (const part of SHARED) {
        const own: Record<string, unknown> = byId(`esa-${part}`)
        const theirs: Record<string, unknown> = appraisalById(`epa-${part}`)
        expect(own, part).toBeTruthy()
        for (const key of ['type', 'name', 'help', 'required', 'hidden', 'scale_min_value', 'scale_max_value', 'scale_step_value']) {
          expect(own[key], `${part}.${key}`).toEqual(theirs[key])
        }
      }
      // Same order in both forms, so the two ratings sit side by side in the conversation.
      const order = (ids: string[], prefix: string) => ids.filter(id => SHARED.some(part => id === `${prefix}-${part}`))
      expect(order(fields.map(field => field.id), 'esa').map(id => id.slice(4)))
        .toEqual(order(appraisal.template.structure.properties.map(field => field.id), 'epa').map(id => id.slice(4)))
      const legend = byId('esa-ratings-intro').content
      LEVELS.forEach((level, index) => expect(legend).toContain(`${level} (${index + 1})`))
      expect(appraisalById('epa-overall').select?.options.map(option => option.name)).toEqual(LEVELS)
    })

    it('adds the leadership rating on the same condition as the appraisal', () => {
      expect(byId('esa-leadership')).toMatchObject({ hidden: true, required: false })
      expect(byId('esa-leadership').logic).toEqual({
        conditions: {
          operatorIdentifier: 'and',
          children: [{
            identifier: 'esa-manages-people',
            value: { operator: 'is_checked', property_meta: { id: 'esa-manages-people', type: 'checkbox' } },
          }],
        },
        actions: ['show-block', 'require-answer'],
      })
      expect(toAppraisalIds(byId('esa-leadership').logic)).toEqual(appraisalById('epa-leadership').logic)
      // The leadership rating is the form's only logic.
      expect(fields.filter(field => field.logic).map(field => field.id)).toEqual(['esa-leadership'])
    })

    it('carries the appraisal\'s protected-absence sentence word for word', () => {
      expect(text(byId('esa-ratings-intro').content)).toContain(PROTECTED_ABSENCE)
      expect(text(appraisalById('epa-ratings-intro').content)).toContain(PROTECTED_ABSENCE)
    })

    it('links each page to the other', () => {
      expect(template.related_templates[0]).toBe(APPRAISAL)
      expect(appraisal.template.related_templates[0]).toBe(slug)
      expect(template.description).toContain(`href="/templates/${APPRAISAL}"`)
      expect(appraisal.template.description).toContain(`href="/templates/${slug}"`)
    })
  })

  it('prints the leadership rating on a submission\'s PDF exactly when the box reveals it', () => {
    const printed = (answers: Record<string, unknown>) => (buildPdfBlocks(structure, {
      submission: answers,
      includeHiddenFields: structure.pdf_settings.include_hidden_fields,
    }) as Array<{ id: string, answer?: unknown }>)
      .filter(block => block.answer !== undefined && block.answer !== null && block.answer !== '')
      .map(block => block.id)
    const answers = { 'esa-employee-name': 'נועה לוי', 'esa-leadership': 3 }
    expect(printed({ ...answers, 'esa-manages-people': true }))
      .toEqual(expect.arrayContaining(['esa-employee-name', 'esa-leadership']))
    // The server keeps an owner's edit even where the rule hides it, so a cleared box must not print the old rating.
    const cleared = printed({ ...answers, 'esa-manages-people': false })
    expect(cleared).toContain('esa-employee-name')
    expect(cleared).not.toContain('esa-leadership')
  })

  it('asks about work and results, and tells the employee to leave personal and medical details out', () => {
    expect(byId('esa-obstacles').help).toContain('אין צורך לכתוב פרטים אישיים או רפואיים')
    const prompts = fields.filter(field => !field.type.startsWith('nf-'))
      .map(field => [field.name, field.help, field.placeholder].filter(Boolean).join(' ').replace('אין צורך לכתוב פרטים אישיים או רפואיים', ''))
    expect(prompts.filter(prompt => /שכר|בונוס|בריאות|רפואי|מחלה|חיי המשפחה|בני משפחה|מצב משפחתי|ילדים|היריון|הריון|נוכחות|זמינות|אופי|אישיות|דימוי עצמי/.test(prompt))).toEqual([])
  })

  it('confirms the submission and points to the PDF copy, without promising an email', () => {
    expect(structure.submitted_text).toContain('ההערכה העצמית נשלחה')
    expect(structure.submitted_text).toContain('"הורדת התגובה כ-PDF"')
    expect(structure.submitted_text).not.toMatch(/מייל|דוא"ל|הערכה נוספת/)
  })

  it('leaves the business details to the owner as brackets, and keeps them out of the closing texts', () => {
    // A no-break space keeps the bracket on one line where the heading wraps (the phone demo).
    expect(byId('esa-intro').content).toMatch(/^<h2>[^<]*\[שם\u00a0העסק\][^<]*<\/h2>/)
    // Privacy law s.11, addressed to the employee: purpose, who sees it, no legal duty, what happens
    // without it, and the right to see and correct it.
    const notice = byId('esa-privacy-notice').content
    for (const piece of [
      '[שם העסק]',
      '[המנהל או המנהלת הישירים ולמשאבי אנוש]',
      '[שם ומייל לפניות בנושא פרטיות]',
      'אין חובה חוקית למסור את המידע',
      'בלי השדות המסומנים בכוכבית לא ניתן לשלוח את השאלון',
      'אתם רשאים לעיין במידע עליכם ולבקש לתקן',
    ]) {
      expect(notice).toContain(piece)
    }
    expect(fields.at(-1)?.id).toBe('esa-privacy-notice')
    for (const closing of [structure.closed_text, structure.max_submissions_reached_text]) {
      expect(closing).toBeTruthy()
      expect(closing).not.toContain('[')
    }
  })

  describe('the page', () => {
    it('is the employee\'s preparation, not the manager\'s record and not a survey', () => {
      expect(template.description).toContain('השאלון לא מחליף את הערכת המנהל או המנהלת')
      expect(template.description).toContain('href="/templates/employee-feedback-and-satisfaction-survey-template"')
      expect(template.related_templates).toContain('employee-feedback-and-satisfaction-survey-template')
      // It names the employee, so it never claims anonymity; the only mention says the opposite.
      expect([...editorial.matchAll(/[\u05D0-\u05EA]*אנונימ[\u05D0-\u05EA]*/g)].map(match => match[0])).toEqual(['אנונימיות'])
      expect(template.description).toContain('התשובות אינן אנונימיות')
      const nameless = template.questions.find(({ question }) => question.includes('בלי שם'))
      expect(nameless?.answer.startsWith('לא.')).toBe(true)
      expect(JSON.stringify(content)).not.toContain('360')
    })

    it('says it is neither a psychological questionnaire nor the Ministry of Education\'s form', () => {
      expect(template.description).toContain('הוא לא שאלון פסיכולוגי לדימוי עצמי כמו שאלון רוזנברג')
      expect(template.description).toContain('זה לא טופס ההערכה העצמית של משרד החינוך')
      const ministry = template.questions.find(({ question }) => question.includes('משרד החינוך'))
      expect(ministry?.answer.startsWith('לא.')).toBe(true)
    })

    it('says who can see the answers, read-only members included', () => {
      for (const sentence of [
        'עובדים שממלאים את השאלון דרך הקישור לא רואים את טבלת התגובות',
        'במסלול החינמי ובמסלול לייט רק בעל החשבון',
        'גם בהרשאת "קריאה בלבד"',
        'Formy לא מגבילה מנהלים לתשובות של העובדים שלהם',
      ]) {
        expect(template.description).toContain(sentence)
      }
      const access = template.questions.find(({ answer }) => answer.includes('קריאה בלבד'))
      expect(access?.answer).toContain('במסלול החינמי ובמסלול לייט')
      expect(access?.answer).toContain('אין אפשרות להגביל מנהלים')
    })

    it('says the copy is the PDF, and the email copy is not on the free plan', () => {
      const copy = 'שליחת עותק במייל למי שממלא את הטופס אינה זמינה במסלול החינמי'
      expect(template.description).toContain(copy)
      expect(template.questions.find(({ question }) => question.includes('עותק'))?.answer).toContain(copy)
    })

    it('promises no scheduling or automatic reminders', () => {
      expect(template.description).toContain('Formy לא מתזמנת סבבי הערכה ולא שולחת תזכורות אוטומטיות')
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
        'esa-contents', 'esa-pair', 'esa-writing', 'esa-boundaries', 'esa-privacy',
        'esa-setup', 'esa-steps', 'esa-not', 'esa-related',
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
