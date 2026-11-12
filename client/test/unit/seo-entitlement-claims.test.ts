import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { comparisonPages, getComparisonPage } from '../../data/seo/comparison-pages.js'
import { getIntegrationFaqs } from '../../data/seo/integration-faqs.js'
import { getSolutionPage, solutionPages } from '../../data/seo/solution-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { productionAuthorityGeneration } from '../support/authority-generation'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const languages = {
  he: JSON.parse(read('i18n/lang/he.json')),
  en: JSON.parse(read('i18n/lang/en.json')),
}

function rowFor(slug: string, feature: string) {
  const row = getComparisonPage(slug)?.matrixRows.find((item) => item.feature === feature)
  expect(row, `${slug}: ${feature}`).toBeDefined()
  return row!.formy
}

function numbersIn(copy: string) {
  return [...copy.matchAll(/\d[\d,]*/g)].map(([value]) => Number(value.replaceAll(',', '')))
}

function participantSaveLimit() {
  const rule = read('../api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php')
    .match(/'steps'\s*=>\s*\[[^\]]*'max:(\d+)'/)
  expect(rule, 'the configured participant array must retain its server maximum').not.toBeNull()
  return Number(rule![1])
}

function expectOperationalParticipantDisclosure(copy: string) {
  expect(copy).toContain(`עד ${participantSaveLimit()} ב-Pro וב-Unlimited`)
  expect(copy).toContain('תקרת השמירה הנוכחית')
  expect(copy).toContain('אין תקרת משתתפים נוספת מצד המסלול')
  expect(copy).not.toMatch(/ללא תקרה ב-Pro|ב-Pro ומעלה ללא תקרה|אין תקרת שלבים/)
}

describe('Formy entitlements in comparison copy', () => {
  it.each(['isign', 'docusign'])('%s quotes prices and document allowances for both billing cycles', (slug) => {
    for (const [key, feature] of [
      ['lite', 'מסלול כניסה'],
      ['basic', 'מסלול ביניים'],
      ['pro', slug === 'isign' ? 'מסלול גבוה' : 'מסלול מתקדם'],
    ] as const) {
      const tier = FALLBACK_PLAN_MATRIX.tiers[key]
      const quoted = numbersIn(rowFor(slug, feature))
      expect(quoted).toEqual(expect.arrayContaining([
        tier.price.monthly,
        tier.price.yearly,
        tier.price.yearly * 12,
        tier.limits.signed_submissions_limit,
        tier.limits.signed_submissions_limit * 12,
      ]))
    }
  })

  it.each(['tofsy', 'easy2sign'])('%s quotes the Lite monthly and annual pools separately', (slug) => {
    const quoted = numbersIn(rowFor(slug, slug === 'tofsy' ? 'מסלול בתשלום ראשון' : 'מסלול כניסה'))
    const tier = FALLBACK_PLAN_MATRIX.tiers.lite
    expect(quoted).toEqual(expect.arrayContaining([
      tier.price.monthly, tier.price.yearly, tier.price.yearly * 12,
      tier.limits.signed_submissions_limit, tier.limits.signed_submissions_limit * 12,
    ]))
  })

  it('does not retain the old Formy lifetime, form-cap or per-signer promises', () => {
    const formyCopy = comparisonPages.flatMap((page) => [
      ...page.matrixRows.map((row) => row.formy),
      ...page.reasons.flatMap((reason) => [reason.title, reason.body]),
      ...page.faqs.map((faq) => faq.answer),
    ]).join('\n')

    expect(formyCopy).not.toMatch(/8 החתימות|שמונה הגשות חתומות|כל חותם נוסף נספר|אצלנו כל משתתף שנדרש לחתום נספר/)
    expect(formyCopy).not.toMatch(/עד 50 טפסים|עד 25 במסלול Basic|שיתוף צוות נפתח במסלול Pro/)
    expect(formyCopy).not.toMatch(/נפחי תגובות גבוהים|תקרות תגובות נדיבות|המסלולים בתשלום פותחים נפחים/)
    expect(rowFor('iforms', 'מספר חותמים למסמך')).toContain('מסמך אחד הוא יחידה אחת')
    expect(getComparisonPage('isign')!.title).not.toContain('בלי לשלם לפי מושב')
  })

  it('qualifies every explicit Formy AI, bulk-send and stage matrix row', () => {
    for (const page of comparisonPages) {
      for (const row of page.matrixRows) {
        if (row.feature === 'יצירת טופס בבינה מלאכותית') {
          expect(row.formy, page.slug).toContain('Free')
          expect(numbersIn(row.formy), page.slug).toContain(FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_generations_per_month)
        }
        if (/שליחה (קבוצתית|מרוכזת)/.test(row.feature)) {
          expect(row.formy, page.slug).toContain('Lite')
          expect(row.formy, page.slug).not.toContain('ללא מגבלת מסלול')
        }
        if (/סבב חתימות/.test(row.feature)) {
          expect(numbersIn(row.formy), page.slug).toEqual(expect.arrayContaining([3, 5, 10]))
          expectOperationalParticipantDisclosure(row.formy)
          for (const role of ['חותם', 'מאשר', 'מאשר קבלה', 'נמען עותק']) {
            expect(row.formy, `${page.slug}: ${role}`).toContain(role)
          }
          expect(row.formy, page.slug).toContain('נספר בנפרד')
          // Rounds are sequential only: no Formy cell may imply parallel steps.
          expect(row.formy, page.slug).not.toMatch(/במקביל|מקבילי/)
          expect(row.formy, page.slug).toContain('משיב הטופס המקורי אינו נספר')
        }
      }
    }
  })

  it('also qualifies participant limits in comparison reasons and FAQ answers', () => {
    const claims = [
      getComparisonPage('adobe-sign')!.faqs.find(faq => faq.question === 'יש מגבלה על כמות החותמים או התגובות?')!.answer,
      getComparisonPage('tofsy')!.reasons.find(reason => reason.title === 'סבב חתימות גם ב-Free')!.body,
      getComparisonPage('tofsy')!.faqs.find(faq => faq.question === 'האם צריך לשלם כדי להחתים כמה אנשים על אותו מסמך?')!.answer,
      getComparisonPage('iforms')!.reasons.find(reason => reason.title === 'תהליך רב-שלבי גם ב-Free')!.body,
      getComparisonPage('iforms')!.faqs.find(faq => faq.question === 'האם צריך לשלם על תהליך חתימה מרובה שלבים?')!.answer,
    ]
    for (const claim of claims) {
      expectOperationalParticipantDisclosure(claim)
      expect(numbersIn(claim)).toEqual(expect.arrayContaining([3, 5, 10]))
      expect(claim).toMatch(/נספר|נכלל/)
      expect(claim).not.toMatch(/במקביל|מקבילי/)
      expect(claim).toMatch(/מאשר(?:י)? קבלה/)
      expect(claim).toMatch(/הטופס המקורי אינו נספר/)
    }
  })
})

describe('solution-page Free and paid boundaries', () => {
  it.each([
    ['digital-forms', 'אפשר ליצור טופס דיגיטלי בחינם?'],
    ['google-forms-alternative', 'האם Formy חינמי כמו גוגל פורמס?'],
  ])('%s does not sell higher unsigned-response volume', (slug, question) => {
    const faq = getSolutionPage(slug)?.faqs.find((item) => item.question === question)
    expect(faq, slug).toBeDefined()
    const answer = faq!.answer

    expect(answer).toContain('ללא המשך לתהליך חתימה')
    expect(answer).toContain('חודש קלנדרי')
    expect(answer).toContain('Lite')
    expect(numbersIn(answer)).toEqual(expect.arrayContaining([
      FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit,
      FALLBACK_PLAN_MATRIX.tiers.free.limits.max_signing_steps,
    ]))
    expect(answer).not.toMatch(/כשצריך יותר תגובות|נפחי תגובות גבוהים/)
  })
})

describe('pricing FAQ entitlement contract', () => {
  it.each(Object.entries(languages))('%s names the free bounds, paid uploads and shared AI requests', (locale, bundle) => {
    const faq = bundle.pricing.faq.items
    const { limits } = FALLBACK_PLAN_MATRIX.tiers.free
    expect(numbersIn(faq.free.answer), locale).toEqual(expect.arrayContaining([
      limits.signed_submissions_limit, limits.fields_per_form,
      limits.max_signing_steps, limits.ai_generations_per_month,
    ]))
    expect(faq.free.answer).not.toMatch(/5\s?MB/)
    expect(faq.free.answer).toMatch(/לייט|Lite/)
    expect(faq.free.answer).toMatch(/קלנדרי|calendar/)
    expect(faq.signed_docs.answer).toMatch(/ממתינה|pending/)
    expect(faq.signed_docs.answer).toMatch(/משתחררת|released/)
    // The signing-round qualifiers live in the comparison's participant note
    // since the paid-plan and signing-step answers left the FAQ. Rounds are
    // sequential: the editor numbers every step in order and no customer
    // surface places two side by side, so the note says so and never offers a
    // parallel option.
    const participants = bundle.pricing.compare.notes.participants.replace('{count}', String(participantSaveLimit()))
    expect(participants).toMatch(/שלב אחרי שלב|one step after another/)
    expect(participants).not.toMatch(/במקביל|parallel/)
    expect(numbersIn(participants), locale).toContain(participantSaveLimit())
    expect(participants).toMatch(/תקרת השמירה הנוכחית|current save limit/)
    expect(participants).toMatch(/אין תקרת משתתפים נוספת מצד המסלול|no additional participant cap/)
    expect(participants).toMatch(/מאשר קבלה|acknowledgement recipient/)
    expect(participants).toMatch(/נמען עותק|CC recipient/)
    expect(participants).not.toMatch(/ללא הגבלת שלבים|no step limit|unlimited workspaces and signing-chain steps/)
    expect(participants).toMatch(/משיב הטופס עצמו אינו נספר|original respondent does not count/)
    expect(participants).toMatch(/מסמך אחד נשאר יחידה אחת|one document remains one unit/)
    // /about publishes the full signing-step definition, per-plan caps included.
    const steps = bundle.pricing.signing_steps.answer
    expect(steps).toMatch(/אחד אחרי השני|one after another/)
    expect(steps).not.toMatch(/במקביל|parallel/)
    expect(numbersIn(steps), locale).toContain(participantSaveLimit())
    expect(steps).toMatch(/תקרת השמירה הנוכחית|current save limit/)
    expect(steps).toMatch(/אין תקרת משתתפים נוספת מצד המסלול|no additional plan cap on participants/)
    expect(steps).toContain('Unlimited')
    expect(steps).toMatch(/מאשר קבלה|acknowledgement recipient/)
    expect(steps).toMatch(/נמען עותק|CC recipient/)
    expect(steps).toMatch(/משיב הטופס עצמו אינו נספר|original respondent does not count/)
    expect(steps).toMatch(/מסמך אחד נשאר יחידה אחת|one document remains one unit/)
    expect(faq.cancel.answer).toMatch(/לסוף תקופת החיוב|end of the paid billing period/)
    expect(JSON.stringify(bundle.pricing.faq)).not.toMatch(/התקרות לגמרי|caps entirely/)
    expect(bundle.pricing.plans.quotas.ai_generations).toMatch(/\{count\}.*(?:בקשות|requests)/)
    expect(bundle.pricing.plans.quotas.ai_generations_unlimited).toMatch(/בקשות|requests/)
  })
})

describe('the pricing answer on connecting Claude and ChatGPT', () => {
  // One string per locale (pricing.faq.items.ai_assistants.answer), so a
  // change to what production exposes rewrites one answer. It says what
  // production does: every plan, no extra cost, and the authoring boundary.
  // At generation 0 that is reading only; since the activation (generation 1)
  // it is drafts only, publishing on approval, never a published form.
  it.each(Object.entries(languages))('%s names every plan, no extra cost, the approval and the authoring boundary', (locale, bundle) => {
    const { answer } = bundle.pricing.faq.items.ai_assistants
    expect(answer, locale).toMatch(/כולל החינמי|including Free/)
    expect(answer, locale).toMatch(/בלי תוספת תשלום|no extra cost/)
    expect(answer, locale).toMatch(/מחכה לאישור שלכם ב-Formy|waits for your approval in Formy/)
    if (productionAuthorityGeneration() === 0) {
      expect(answer, locale).toMatch(/לא יוצר, לא עורך ולא מפרסם טפסים|does not create, edit or publish forms/)
    } else {
      expect(answer, locale).not.toMatch(/לא יוצר, לא עורך ולא מפרסם טפסים|does not create, edit or publish forms/)
      expect(answer, locale).toMatch(/יוצר טיוטות של טפסים ועורך אותן|creates draft forms and edits them/)
      expect(answer, locale).toMatch(/לא עורך טופס שכבר פורסם|does not edit a form that is already published/)
      expect(answer, locale).toMatch(/פרסום של טופס או ייצוא של תגובות מחכה לאישור שלכם ב-Formy|Publishing a form or exporting responses waits for your approval in Formy/)
    }
    for (const path of ['/settings/mcp', '/help/connect-chatgpt-or-claude', '/features/ai-assistants']) {
      expect(answer, locale).toContain(`](${path})`)
    }
  })

  it('links pages that exist', () => {
    expect(read('data/help/catalog.js')).toContain("slug: 'connect-chatgpt-or-claude'")
    expect(existsSync(resolve(clientRoot, 'pages/features/ai-assistants.vue'))).toBe(true)
    expect(existsSync(resolve(clientRoot, 'pages/settings/mcp/index.vue'))).toBe(true)
  })

  it('has no plan gate to state, and follows the authority generation production runs', () => {
    expect(read('../api/config/plans.php')).not.toMatch(/mcp/i)
    // Creating, editing and publishing need native entitlement authority
    // generation 1. Production runs the committed Terraform default, which no
    // deploy can change (productionAuthorityGeneration). It has been 1 since
    // the activation; a rollback to 0 rewrites this answer in the same change.
    expect(read('../api/config/native-entitlements.php')).toContain("env('FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION', 0)")
    expect([0, 1]).toContain(productionAuthorityGeneration())
  })
})

describe('feature-page promises and shared FAQ rendering', () => {
  it('describes the AI allowance as shared requests rather than completed forms', () => {
    const page = read('pages/features/ai-form-builder.vue')
    const faqAnswer = page.match(/question: 'אפשר להתחיל בחינם\?',\s*answer: `([^`]+)`/)?.[1]
    expect(faqAnswer).toBeDefined()

    expect(page).toContain('const freeAiAllowance = FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_generations_per_month')
    expect(page).toContain('const liteAiAllowance = FALLBACK_PLAN_MATRIX.tiers.lite.limits.ai_generations_per_month')
    expect(page).toContain('`${freeAiAllowance} בקשות AI בחודש בחינם ב-Formy Cloud`')
    expect(faqAnswer).toContain('${freeAiAllowance} בקשות AI בחודש')
    expect(faqAnswer).toContain('המכסה משותפת ליצירת טפסים ולעריכות בעזרת AI')
    expect(faqAnswer).toContain('לא למספר טפסים מוגמרים')
    expect(faqAnswer).toContain('עריכה ידנית אינה משתמשת במכסה')
    expect(faqAnswer).toContain('ל-${liteAiAllowance}')
    expect(faqAnswer).toContain('בהתקנה עצמית')
    expect(faqAnswer).toContain('לפירוט היכולות וזמינותן בכל מסלול, בדקו את עמוד המחירים')
    expect(faqAnswer).not.toMatch(/מסלולים מתקדמים מוסיפים|אינטגרציות|דומיין מותאם/)
    expect(page).not.toMatch(/\$\{freeAiAllowance\} יצירות AI/)
    expect(page).toMatch(/v-for="[^"]* in faqItems"/)
    expect(page).toContain('mainEntity: faqItems.map(')
  })

  it('distinguishes unrestricted unsigned collection from a full signing quota', () => {
    const page = read('pages/features/unlimited-responses.vue')
    expect(page).not.toContain('מספר הטפסים הפעילים (5)')
    expect(page).not.toContain('הטפסים ממשיכים לקבל תגובות כרגיל')
    expect(page).not.toContain('מאות תשובות בשעה אינו נחסם')
    expect(page).toContain('ללא המשך לתהליך חתימה')
    expect(page).toContain('הגשות עם חתימה או עם המשך לחותם נוסף עשויות להיחסם')
    expect(page).toContain('3 ב-Free')
    expect(page).toContain('30 שדות')
    expect(page).toContain('100 MB')
    expectOperationalParticipantDisclosure(page)
    expect(page).toContain('כל חותם, מאשר, מאשר קבלה ונמען עותק מוגדר נספר בנפרד')
    expect(page).toContain('ממלא הטופס המקורי אינו נספר בין המשתתפים הנוספים')
  })

  it('distinguishes separate bulk documents from multiple signers on one document', () => {
    const page = read('pages/features/send-for-signature.vue')
    expect(page).toContain('כן, מ-Lite ומעלה')
    expect(page).toContain('שני מסמכים לשני נמענים צורכים שתי יחידות')
    expect(page).toContain('שני חותמים על אותו מסמך צורכים יחידה אחת')
    expect(page).toContain('5 מסמכים חתומים בכל חודש קלנדרי')
    expect(page).toContain('3 שלבי חתימה נוספים')
    expect(page).not.toContain('מסלולי PRO מוסיפים')
    expect(page).not.toContain('עד חמישה שלבים בתהליך אחד')
  })

  it.each([
    ['pages/features/unlimited-responses.vue', 'faqItems'],
    ['pages/features/send-for-signature.vue', 'faqItems'],
    ['pages/compare/index.vue', 'faqs'],
  ])('%s uses the same FAQ collection visibly and in JSON-LD', (path, collection) => {
    const page = read(path)
    expect(page).toMatch(new RegExp(`v-for="[^"]* in ${collection}"`))
    expect(page).toContain(`mainEntity: ${collection}.map(`)
  })

  it('pages/pricing.vue renders its FAQ and its JSON-LD from one collection', () => {
    const page = read('pages/pricing.vue')
    expect(page).toMatch(/v-for="q in faqItems"/)
    expect(page).toContain('mainEntity: faqItems.value.map(')
  })
})

describe('published minimum-tier claims', () => {
  const { free, lite, basic, pro } = FALLBACK_PLAN_MATRIX.tiers

  it.each([
    'appointment-booking', 'conditional-logic', 'form-templates',
    'index', 'qr-code-forms', 'quiz-builder',
  ])('%s distinguishes Basic team access from Pro workspaces', (slug) => {
    const page = read(`pages/features/${slug}.vue`)
    expect(lite.features.team_invites).toBe(false)
    expect(basic.features.team_invites).toBe(true)
    expect(basic.limits.workspaces).toBe(1)
    expect(pro.limits.workspaces).toBeNull()
    expect(page).toMatch(/בייסיק מוסיף[^.']*הזמנת חברי צוות/)
    expect(page).toContain('פרו מוסיף סביבות עבודה מרובות')
    expect(page).not.toContain('פרו מוסיף צוותים')
  })

  it.each([
    'appointment-booking', 'conditional-logic', 'digital-signature',
    'embed-forms', 'file-upload', 'form-templates', 'index',
    'qr-code-forms', 'quiz-builder', 'white-label',
  ])('%s does not sell domain entitlement as Pro-only or provisioned by payment', (slug) => {
    const page = read(`pages/features/${slug}.vue`)
    expect(lite.limits.custom_domains).toBe(0)
    expect(basic.limits.custom_domains).toBe(1)
    expect(page).toMatch(/זכאות לדומיין[^.']*(?:מ-Basic|בבייסיק|מבייסיק)|(?:Basic|בייסיק)[^.']*זכאות לדומיין/)
    expect(page).toContain('זמינות בפריסה')
    expect(page).not.toMatch(/דומיין מותאם זמין במסלול ללא הגבלה|דומיין מותאם במסלול ללא הגבלה|דומיין משלכם[^'\n]*במסלולי PRO/)
  })

  it.each(['form-templates', 'embed-forms', 'quiz-builder', 'email-notifications', 'white-label'])(
    '%s advertises branding removal from Lite',
    (slug) => {
      const page = read(`pages/features/${slug}.vue`)
      expect(free.features.remove_branding).toBe(false)
      expect(lite.features.remove_branding).toBe(true)
      expect(page).toContain('מ-Lite')
      expect(page).not.toMatch(/הסרת מיתוג Formy במסלולי PRO|במסלולי PRO גם מסירים את הקרדיט/)
    },
  )

  it('solution pages sell the logo and colours, credit removal from Lite, and never full branding', () => {
    expect(free.features.remove_branding).toBe(false)
    expect(lite.features.remove_branding).toBe(true)
    const answer = getSolutionPage('online-survey-builder')?.faqs
      .find(faq => faq.question === 'מה ההבדל בין Formy ל-Google Forms או SurveyMonkey?')?.answer
    expect(answer).toContain('ועיצוב בצבעים ובלוגו של העסק (הסרת הקרדיט מ-Lite)')
    expect(answer).not.toContain('העברית מתהפכת')
    for (const page of solutionPages) {
      expect(JSON.stringify(page).replaceAll('אינה מיתוג מלא', ''), page.slug).not.toContain('מיתוג מלא')
    }
  })

  it('distinguishes included team seats from invitation eligibility and paid overage', () => {
    const page = read('pages/features/team-collaboration.vue')
    expect(free.features.team_invites).toBe(false)
    expect(page).toContain('Free ו-Lite כוללים חבר אחד וסביבת עבודה אחת, ללא הזמנת חברי צוות')
    expect(page).toContain(`Basic עם ${basic.limits.included_seats} חברים כלולים`)
    expect(page).toContain(`Pro כולל ${pro.limits.included_seats}`)
    expect(page).toContain('מספר החברים הכלולים אינו תקרה קשיחה')
    expect(page).not.toContain('עד שני חברי צוות')
    expect(page).not.toContain('התחלה בחינם לצוות')
    expect([free, lite, basic].map((tier) => tier.limits.workspaces)).toEqual([1, 1, 1])
    expect(pro.limits.workspaces).toBeNull()
    expect(basic.features.team_invites).toBe(true)
    expect(page).toContain('ב-Free, ב-Lite וב-Basic יש סביבת עבודה אחת')
    expect(page).toContain('סביבות עבודה נוספות מ-Pro')
    expect(page).toContain('הזמנת חברי צוות זמינה מ-Basic')
  })

  it('keeps response summaries Free without offering traffic analytics there', () => {
    const page = read('pages/features/form-analytics.vue')
    expect(free.features.response_summary).toBe(true)
    expect(lite.features.analytics).toBe(false)
    expect(basic.features.analytics).toBe(true)
    expect(page).toContain('סיכומי תגובות לפי שאלה זמינים בכל המסלולים, כולל Free')
    expect(page).toContain('מ-Basic ומעלה, לא ב-Free או ב-Lite')
    expect(page).toContain('אנליטיקה לטפסים בעברית מ-Basic')
    expect(page).not.toContain('שמירת היסטוריה ארוכה יותר')
  })

  it('advertises Slack from Basic, not Free or Pro-only', () => {
    const page = read('pages/features/slack-integration.vue')
    expect(lite.features.pro_integrations).toBe(false)
    expect(basic.features.pro_integrations).toBe(true)
    expect(page).toContain('לא. אינטגרציית Slack זמינה מ-Basic ומעלה')
    expect(page).toContain('התראות Slack בעברית לכל הגשת טופס מ-Basic ומעלה')
    expect(page).not.toMatch(/האינטגרציה זמינה בכל המסלולים|אינטגרציית Slack זמינה בכל המסלולים|חינמי, ללא הגבלת אינטגרציות/)
  })

  it.each(['slack-integration', 'team-collaboration', 'form-analytics'])(
    '%s does not publish a zero-price offer for its paid capability',
    (slug) => {
      expect(read(`pages/features/${slug}.vue`)).not.toMatch(/price:\s*['"]0['"]/)
    },
  )

  it.each(['notion-integration', 'webhooks'])('%s does not sell unsigned-response volume', (slug) => {
    const page = read(`pages/features/${slug}.vue`)
    expect(free.limits.submissions_per_month).toBeNull()
    expect(page).toMatch(/טפסים ותגובות ללא חתימה[^.']*ללא הגבלה בכל מסלול/)
    expect(page).not.toMatch(/מכסות הגשות גדולות יותר|נפחי Webhook גבוהים|נדיב במסלול חינמי, ללא הגבלה ב-PRO/)
  })

  it('keeps operational limits separate from purchasable plan entitlements', () => {
    const qr = read('pages/features/qr-code-forms.vue')
    const antiSpam = read('pages/features/anti-spam-captcha.vue')
    expect(qr).toContain('בכל מסלול, כולל Free, בלי להדפיס קוד חדש כל עוד הכתובת נשארת זהה')
    expect(qr).not.toContain('QR דינמי במסלולי PRO של Formy')
    expect(antiSpam).toContain('ההגנה מפני בוטים זמינה בכל המסלולים, כולל Free')
    expect(antiSpam).not.toContain('אפשר להחמיר את ההגבלה במסלולים בתשלום')
    expect(antiSpam).not.toMatch(/honeypot|ציון אמינות|reCAPTCHA v3 עם/i)
  })

  it.each([
    ['how-to-enable-discord-notifications-for-your-form', 'האם התראות Discord זמינות בחבילה החינמית?'],
    ['how-to-enable-slack-notifications-on-your-form', 'האם התראות Slack זמינות בכל המסלולים?'],
  ])('%s FAQ names the actual chat-integration tier', (slug, question) => {
    const answer = getIntegrationFaqs(slug).find(faq => faq.question === question)?.answer
    expect(answer).toContain(`${basic.name} ומעלה`)
    expect(answer).not.toContain('Pro')
  })

  it('keeps the Webhook FAQ available on Free', () => {
    const answer = getIntegrationFaqs('how-to-trigger-a-webhook-on-a-new-form-submission')
      .find(faq => faq.question === 'אפשר להשתמש ב-Webhooks במסלול החינמי?')?.answer
    expect(answer).toBe('כן. אינטגרציית Webhook זמינה בכל המסלולים, כולל Free.')
  })

  it.each(['Discord', 'Slack', 'Telegram'])('%s guide sends readers to the plans that include it', (integration) => {
    const body = read(`components/pages/integrations/${integration}IntegrationBody.vue`)

    expect(body).toContain('Basic')
    expect(body).toContain('to="/pricing"')
    expect(body).not.toContain('Pro')
    expect(body).not.toContain('נסו את Formy בחינם')
  })
})

describe('current plan reference documentation', () => {
  it('documents uniform prompt length and tiered request allowances', () => {
    const readme = read('../README.md')
    const limit = FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_prompt_chars.toLocaleString('en-US')
    expect(readme).toContain('shared monthly AI-request quotas per tier')
    expect(readme).toContain(`${limit}-character prompt limit on every tier`)
    expect(readme).not.toContain('per-tier prompt quotas')
  })

  it('qualifies the Free field limit and operational signing limit', () => {
    const introduction = read('../docs/introduction.mdx')
    const inventory = read('../docs/competitive/formy-capability-inventory.md')
      .split('## 5.')[1].split('## 6.')[0]
    expect(introduction).toContain(`up to ${FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form} fields per form on Free`)
    expect(introduction).toContain('unlimited fields from Lite')
    expect(inventory).toContain(`at most ${participantSaveLimit()} configured participants`)
    expect(inventory).toContain('buying a plan does not provision a')
  })

  it.each([
    'api-reference/workspace-users/add-workspace-user.mdx',
    'api-reference/endpoint/open-workspace-users.mdx',
    'api-reference/openapi.yaml',
    'deployment/docker-development.mdx',
  ])('%s uses Formy entitlements instead of upstream self-hosted seat licensing', (path) => {
    const source = read(`../docs/${path}`)
    expect(source).toContain('team_invites')
    expect(source).toContain('Basic')
    expect(source).toContain('Unlimited')
    expect(source).not.toMatch(/limited to 2 users|2-user limit|requires a self-hosted Enterprise license/)
  })

  it('documents Basic integrations/partial submissions and Pro SMTP without renaming products', () => {
    expect(read('../docs/configuration/integrations-setup.mdx')).toContain('Telegram requires **Basic or above**')
    expect(read('../docs/api-reference/submissions/list-submissions.mdx')).toContain('partially completed submissions (Basic and above)')
    const smtp = read('../docs/configuration/email-setup.mdx')
    expect(smtp).toContain('available from Pro when pricing is enabled')
    expect(smtp).not.toMatch(/require a\s+self-hosted Enterprise license/)
    const catalog = read('../docs/configuration/paddle-catalogue.mdx')
    expect(catalog).toContain('| Formy Lite | Lite |')
    expect(catalog).toContain('| Formy Basic | Basic |')
    expect(catalog).toContain('Free and Lite include one seat and do not allow team invitations')
  })
})
