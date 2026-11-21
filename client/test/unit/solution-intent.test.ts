import { beforeEach, describe, expect, it } from 'vitest'
import { readSolutionIntent, rememberSolutionIntent } from '../../lib/forms/solution-intent.js'

const DAY = 24 * 60 * 60 * 1000

const realEstate = {
  slug: 'real-estate-forms',
  templateLinks: [
    { label: 'תבנית חוזה שכירות דיגיטלי', to: '/templates/rental-agreement-form-template' },
    { label: 'טפסים לתיווך', to: '/templates/industries/real_estate_forms' },
    { label: 'תבנית פניית לקוח ובקשת שירות — להתאמה', to: '/templates/client-inquiry-service-request-form-template' },
    { label: 'טופס 101: PDF רשמי והנחיות', to: '/templates/form-101' },
    { label: 'הצעת מחיר', to: '/templates/price-quote-form-template' },
  ],
}

beforeEach(() => {
  localStorage.clear()
})

describe('solution intent', () => {
  it('keeps the first three single templates of the page the visitor read, with short names', () => {
    expect(rememberSolutionIntent(realEstate, 1_000)).toBe(true)

    expect(readSolutionIntent(1_000 + DAY)).toEqual({
      slug: 'real-estate-forms',
      templates: [
        { slug: 'rental-agreement-form-template', label: 'תבנית חוזה שכירות דיגיטלי' },
        { slug: 'client-inquiry-service-request-form-template', label: 'תבנית פניית לקוח ובקשת שירות' },
        { slug: 'form-101', label: 'טופס 101' },
      ],
    })
  })

  it('forgets it after two weeks, and ignores pages without single templates', () => {
    rememberSolutionIntent(realEstate, 1_000)
    expect(readSolutionIntent(1_000 + 15 * DAY)).toBeNull()

    localStorage.clear()
    expect(rememberSolutionIntent({ slug: 'x', templateLinks: [{ label: 'כל התבניות', to: '/templates/types/survey_templates' }] })).toBe(false)
    expect(readSolutionIntent()).toBeNull()
  })

  it('refuses a tampered note rather than linking somewhere unexpected', () => {
    localStorage.setItem('formy:solution-intent', JSON.stringify({
      slug: 'x', at: Date.now(), templates: [{ slug: '../../admin', label: 'bad' }, { slug: 'ok-template', label: '' }],
    }))
    expect(readSolutionIntent()).toBeNull()

    localStorage.setItem('formy:solution-intent', '{not json')
    expect(readSolutionIntent()).toBeNull()
  })
})
