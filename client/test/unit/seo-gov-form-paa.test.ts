import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'

// People-Also-Ask / featured-snippet contract for the Israeli government-form
// explainers. These posts emit FAQPage JSON-LD (mainEntity from `faqs`) plus a
// visible <details> Q&A list, so the FAQ set is exactly what Google can lift
// into a PAA box or a featured snippet. GSC shows heavy question-intent on
// every gov form ("מה זה טופס X", "איך ממלאים", "מאיפה משיגים/מורידים"). This
// suite pins that EVERY gov-form explainer answers the question trio: a
// definitional FAQ (מה זה <form-number>) and at least one acquisition/how-to
// FAQ (איך ממלאים / מאיפה מורידים / איך משיגים / מקוון ...). It guards against
// regressions that would silently drop PAA-eligible answers.

// Definitional question — must name the form ("מה זה טופס 101?").
const DEFINITION_RE = /מה\s*זה|מהו\b|מה\s*המשמעות/

// Acquisition / how-to / where-to-get question intent.
const ACQUISITION_RE =
  /איך|איפה|מאיפה|היכן|מוריד|להוריד|מגיש|להגיש|משיג|להשיג|ממלא|למלא|מוציא|מקבל|לקבל|מקוון|אונליין|מנפיק/

const govFormExplainers = blogPosts.filter((post) => /^form-\d+[a-z]?-explained$/.test(post.slug))
const formNumberOf = (slug: string) => (slug.match(/^form-(\d+[a-z]?)-explained$/) || [])[1] || ''

describe('gov-form explainer PAA contract', () => {
  it('discovers the government-form explainer set', () => {
    // Sanity floor so a broken slug filter can never make the suite vacuous.
    // Eight since the helpful-content merges of the 1345, 1346, 250 and 5329
    // explainers into their template pages and of the 501 explainer into
    // /templates/form-501 (2026-11-12); every one left is an "improve".
    expect(govFormExplainers.length).toBeGreaterThanOrEqual(8)
  })

  it.each(govFormExplainers.map((post) => [post.slug, post]))(
    'explainer "%s" answers the definitional "מה זה" question for People-Also-Ask',
    (slug, post: any) => {
      const formNumber = formNumberOf(slug as string)
      const questions: string[] = (post.faqs || []).map((faq: any) => faq.question)
      const definition = questions.find(
        (question) => DEFINITION_RE.test(question) && question.includes(formNumber),
      )
      expect(definition, `${slug} needs a "מה זה טופס ${formNumber}?" FAQ`).toBeTruthy()
    },
  )

  it.each(govFormExplainers.map((post) => [post.slug, post]))(
    'explainer "%s" answers an acquisition / how-to question (איך ממלאים / מאיפה משיגים)',
    (slug, post: any) => {
      const questions: string[] = (post.faqs || []).map((faq: any) => faq.question)
      const acquisition = questions.find((question) => ACQUISITION_RE.test(question))
      expect(
        acquisition,
        `${slug} needs an "איך ממלאים / מאיפה מורידים / איך משיגים" FAQ`,
      ).toBeTruthy()
    },
  )

  it.each(govFormExplainers.map((post) => [post.slug, post]))(
    'explainer "%s" keeps FAQ answers snippet-sized and grounded',
    (slug, post: any) => {
      for (const faq of post.faqs || []) {
        const answerWords = String(faq.answer || '')
          .split(/\s+/)
          .filter(Boolean).length
        // Featured-snippet answers read best at ~20-90 words; pin a sane band.
        expect(answerWords, `${slug} FAQ answer too short: "${faq.question}"`).toBeGreaterThanOrEqual(15)
        expect(answerWords, `${slug} FAQ answer too long: "${faq.question}"`).toBeLessThanOrEqual(110)
      }
    },
  )
})
