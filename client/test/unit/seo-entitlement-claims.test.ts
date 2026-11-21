import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { developerDocs } from '../../data/developers/catalog.js'
import { guides } from '../../data/guides/catalog.js'
import { helpArticles } from '../../data/help/catalog.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { comparisonPages, comparisonSwitchPages, getComparisonPage } from '../../data/seo/comparison-pages.js'
import { getIntegrationFaqs, integrationFaqs } from '../../data/seo/integration-faqs.js'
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
  // The compare pages name plans by the product's Hebrew labels; other pages
  // still use the Latin names.
  expect(copy).toMatch(new RegExp(`עד ${participantSaveLimit()} (?:ב-Pro וב-Unlimited|במסלול פרו ובמסלול ללא הגבלה)`))
  expect(copy).toContain('תקרת השמירה הנוכחית')
  expect(copy).toContain('אין תקרת משתתפים נוספת מצד המסלול')
  expect(copy).not.toMatch(/ללא תקרה (?:ב-Pro|במסלול פרו)|(?:ב-Pro|במסלול פרו) ומעלה ללא תקרה|אין תקרת שלבים/)
}

describe('Formy entitlements in comparison copy', () => {
  it.each(comparisonSwitchPages.map((page: any) => [page.slug, page]))('switching page %s quotes every paid plan for both billing cycles', (_slug, page: any) => {
    const price = page.formyFacts.rows.find((row: { need: string }) => row.need === 'מחיר')!.formy
    for (const [key, label] of [['lite', 'לייט'], ['basic', 'בייסיק'], ['pro', 'פרו']] as const) {
      const tier = FALLBACK_PLAN_MATRIX.tiers[key]
      const start = price.indexOf(`${label}:`)
      expect(start, `${page.slug} names ${label}`).toBeGreaterThanOrEqual(0)
      const part = price.slice(start, price.indexOf('.', start))
      expect(numbersIn(part), `${page.slug} ${key}`).toEqual(expect.arrayContaining([
        tier.price.monthly,
        tier.price.yearly,
        tier.price.yearly * 12,
      ]))
    }
    expect(price).toContain('המחיר המוצג הוא הסכום הסופי ולא מתווסף מע״מ בקופה; החשבונית היא של Paddle ולא חשבונית מס ישראלית')
  })

  it('discloses the save cap wherever a switching page quotes the participants of a round', () => {
    const rows = comparisonSwitchPages.flatMap((page: any) => page.formyFacts.rows
      .filter((row: { formy: string }) => /עד \d+ במסלול פרו/.test(row.formy))
      .map((row: { need: string, formy: string }) => [`${page.slug}: ${row.need}`, row.formy]))
    expect(rows.map(([id]) => id)).toEqual(['fillout: כמה משתתפים', 'iforms: שלבים ותפקידים'])
    for (const [id, formy] of rows) {
      expect(numbersIn(formy), id).toEqual(expect.arrayContaining([3, 5, 10]))
      expectOperationalParticipantDisclosure(formy)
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
    expect(formyCopy).not.toMatch(/עד 50 טפסים|עד 25 במסלול (?:Basic|בייסיק)|שיתוף צוות נפתח במסלול (?:Pro|פרו)/)
    expect(formyCopy).not.toMatch(/נפחי תגובות גבוהים|תקרות תגובות נדיבות|המסלולים בתשלום פותחים נפחים/)
  })

  it('qualifies every explicit Formy AI, bulk-send and stage matrix row', () => {
    for (const page of comparisonPages) {
      for (const row of page.matrixRows) {
        if (row.feature === 'יצירת טופס בבינה מלאכותית') {
          expect(row.formy, page.slug).toContain('במסלול החינמי')
          expect(numbersIn(row.formy), page.slug).toContain(FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_generations_per_month)
        }
        if (/שליחה (קבוצתית|מרוכזת)/.test(row.feature)) {
          expect(row.formy, page.slug).toContain('ממסלול לייט')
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
      getComparisonPage('tofsy')!.reasons.find(reason => reason.title === 'סבב חתימות גם במסלול החינמי')!.body,
      getComparisonPage('tofsy')!.faqs.find(faq => faq.question === 'האם צריך לשלם כדי להחתים כמה אנשים על אותו מסמך?')!.answer,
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
    ['google-forms-alternative', 'כמה עולה Formy למי שעובר מגוגל פורמס?'],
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
      .find(faq => faq.question === 'איך משווים את Formy לכלי הסקרים שאתם עובדים איתו?')?.answer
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

describe('lifted copy names the plan of each plan-gated feature it promises', () => {
  // These units leave their page: FAQ, HowTo and ItemList JSON-LD, meta descriptions, excerpts, the help, guide and
  // developer catalog cards, the capability directory's ItemList, and llms.txt. A reader or an answer engine meets
  // them without the page's plan table, so each one that mentions a gated feature names that feature's plan itself.
  // Not scanned here: the feature pages' own copy (.vue source and their page data modules), the industry hubs,
  // the guide bodies and the template content files. The "published minimum-tier claims" pins above read several
  // feature pages as text, but they check named claims, not every FAQ.
  const { tiers, tier_order: tierOrder } = FALLBACK_PLAN_MATRIX as unknown as {
    tiers: Record<string, { features: Record<string, boolean> }>
    tier_order: string[]
  }
  const lowestTier = (feature: string) => tierOrder.find((key) => tiers[key]?.features?.[feature] === true)
  const PLAN_NAMES: Record<string, RegExp> = {
    lite: /\bLite\b|לייט/,
    basic: /\bBasic\b|בייסיק/,
    pro: /\bPro\b|(?<![א-ת])[מבו]?פרו(?![א-ת])/,
  }

  const FAMILIES = [
    { id: 'chat', gates: ['pro_integrations'], pattern: /Slack|Discord|Telegram|סלאק|דיסקורד|טלגרם/ },
    { id: 'morning', gates: ['morning_integration'], pattern: /\bMorning\b|מורנינג|חשבונית ירוקה/ },
    {
      id: 'resume',
      gates: ['partial_submissions'],
      pattern: /שמירה והמשך|לשמור ולהמשיך|להמשיך (?:את המילוי |למלא )?(?:מאוחר יותר|אחר כך|בפעם אחרת|ממכשיר אחר)|(?:תגובות|הגשות)\s+חלקיות|מילוי חלקי|save (?:and|&) (?:continue|resume)|continue later|partial (?:responses|submissions)|להשלים (?:אחר כך|מאוחר יותר)|לחזור ולהשלים|קישור להמשך/i,
    },
    { id: 'sms', gates: ['phone_delivery'], pattern: /\bSMS\b|(?<![א-ת])סמס(?![א-ת])|הודע(?:ה|ות) לנייד/ },
    {
      id: 'smtp',
      gates: ['custom_smtp'],
      pattern: /SMTP|שרת (?:דואר|מייל) משלכם|משרת משלכם|מהשרת שלכם|שרת (?:ה)?(?:מייל|דואר) (?:מותאם|של הארגון|של העסק)|מיילים מהדומיין שלכם/,
    },
    {
      id: 'drive',
      gates: ['file_upload'],
      pattern: /(?:ל|ול|אל)-(?:Google\s)?Drive\b|Drive שלכם|to Google Drive|Google Drive integration|connect(?:ed)? (?:a form |forms )?to (?:Google )?Drive|גוגל דרייב/i,
    },
    { id: 'bulk', gates: ['bulk_send'], pattern: /(?:ה)?שליח(?:ה|ות) (?:ה)?מרוכז(?:ת|ות)|bulk send|מילוי (?:ה)?מרוכז|batch fill/i },
    {
      id: 'email',
      gates: ['email_advanced_recipients'],
      pattern: /(?:מייל|אימייל)\s+(?:ה)?אישור|אישור(?:י קבלה)?\s+(?:ב)?(?:מייל|אימייל)(?!\s+מ-?(?:Morning|מורנינג))|אישור אוטומטי במייל|מייל (?:ה)?המשך|נמענים (?:אחרים|מתקדמים|נוספים)|נמעני (?:אימייל|מייל) נוספים|יכולת נמענים|(?:מייל|אימייל|עותק)\s+(?:ל|א)(?:משיב|לקוח|ממלא|נרשם|משתתף)|confirmation email|auto-?reply|email (?:to|for) (?:the )?(?:respondent|customer|client|team)|מענה אוטומטי|לשליחת אישור|(?:מייל|אימייל|עותק|אישור)\s+למי ש(?:מילא|נרשם)/i,
    },
    {
      id: 'team',
      gates: ['email_advanced_recipients', 'pro_integrations'],
      pattern: /התרא(?:ה|ות)\s+(?:פנימית\s+|מיידית\s+)?לצוות|לצוות במייל|לאדם הנכון/,
    },
  ]

  // Each entry is a unit that matches a family without naming its plan, and why that is true as written.
  // An entry that no longer matches, or whose unit now names the plan, fails the test below: remove it.
  const ALLOWED: { unit: string, family: string, reason: string }[] = [
    { unit: 'solution:registration-form-builder:faq:טופס הרשמה מתאים גם למובייל?', family: 'sms', reason: 'The owner shares the form link by SMS from their own phone; no Formy SMS is promised.' },
    { unit: 'solution:event-registration:faq:איך בונים טופס אישור הגעה (RSVP)?', family: 'sms', reason: 'The owner shares the RSVP link by SMS from their own phone; no Formy SMS is promised.' },
    { unit: 'solution:event-registration:faq:האם עוד נרשמים או מפגשים מחייבים שדרוג?', family: 'bulk', reason: '"מסלול בתשלום" is exact here: bulk send is in every paid plan, from Lite.' },
    { unit: 'solution:event-registration:faq:איך מזכירים למי שעדיין לא מילא?', family: 'bulk', reason: '"בשליחה מרוכזת בתשלום" is exact: bulk send is in every paid plan, from Lite.' },
    { unit: 'solution:forms-for-clinics:faq:האם תקופת שמירה מבטיחה מחיקה של כל העותק', family: 'morning', reason: 'Names Morning documents as a retention exception; it offers no Morning connection.' },
    { unit: 'solution:field-service-forms:faq:אפשר לשמור מילוי חלקי ולחזור אליו?', family: 'resume', reason: 'Answers with autosave on the same device, which every plan has; it offers no save and continue.' },
    { unit: 'blog:digital-signature-pricing-israel:faq:מתי אפשר להישאר בחינם?', family: 'bulk', reason: 'Lists what Free lacks, bulk send among it; a negation promises nothing.' },
    { unit: 'blog:digital-signature-hidden-costs:howto:בדקו מה נמכר בנפרד', family: 'sms', reason: 'Tells readers to check which extras other vendors sell separately; not a Formy offer.' },
    { unit: 'integration:how-to-integrate-google-sheets-with-your-form:faq:האם אפשר לבחור גיליון ספציפי לתגובות מהט', family: 'drive', reason: '"Google Drive שלכם" is the Sheets file picker\'s scope, not the Drive integration.' },
    { unit: 'capability:unlimited-responses', family: 'sms', reason: 'Lists what is metered, SMS messages among it; it offers no SMS.' },
    { unit: 'compare-switch:2sign:formy:אנשי קשר וקבוצות', family: 'sms', reason: 'States that saving a phone number sends no SMS; a negation promises nothing.' },
    { unit: 'compare-switch:2sign:faq:שמירת טלפון של איש קשר שולחת לו SMS?', family: 'sms', reason: 'Answers that saving a contact phone sends no SMS; it offers none.' },
    { unit: 'compare-switch:wix:check:מה הלקוח רואה אחרי השליחה', family: 'email', reason: 'Asks what customers see after sending in the current account; promises no Formy email.' },
  ]

  type Unit = { id: string, text: string }
  const units: Unit[] = []
  const add = (id: string, text: unknown) => {
    if (typeof text === 'string' && text.trim()) units.push({ id, text })
  }
  const head = (text: unknown) => String(text ?? '').slice(0, 40)

  for (const page of solutionPages as any[]) {
    add(`solution:${page.slug}:meta`, page.metaDescription)
    for (const faq of page.faqs ?? []) add(`solution:${page.slug}:faq:${head(faq.question)}`, `${faq.question}\n${faq.answer}`)
    if (page.workflow?.steps?.length) {
      add(`solution:${page.slug}:howto`, page.workflow.intro)
      for (const step of page.workflow.steps) {
        add(
          `solution:${page.slug}:howto:${head(step.title ?? step.name)}`,
          Object.values(step).filter((value) => typeof value === 'string').join('\n'),
        )
      }
    }
    for (const useCase of page.useCases ?? []) {
      add(`solution:${page.slug}:usecase:${head(useCase.title)}`, `${useCase.title}\n${useCase.description}`)
    }
  }
  for (const page of comparisonPages as any[]) {
    add(`compare:${page.slug}:meta`, page.metaDescription)
    for (const faq of page.faqs ?? []) add(`compare:${page.slug}:faq:${head(faq.question)}`, `${faq.question}\n${faq.answer}`)
  }
  // A switching page states only Formy's facts, so every unit of it is guarded.
  for (const page of comparisonSwitchPages as any[]) {
    add(`compare-switch:${page.slug}:meta`, page.metaDescription)
    for (const item of page.checks.items) add(`compare-switch:${page.slug}:check:${head(item.title)}`, `${item.title}\n${item.body}`)
    for (const row of page.formyFacts.rows) add(`compare-switch:${page.slug}:formy:${head(row.need)}`, `${row.need}\n${row.formy}`)
    for (const step of page.migrationSteps) add(`compare-switch:${page.slug}:step:${head(step.title)}`, `${step.title}\n${step.body}`)
    for (const faq of page.faqs) add(`compare-switch:${page.slug}:faq:${head(faq.question)}`, `${faq.question}\n${faq.answer}`)
  }
  for (const post of blogPosts as any[]) {
    add(`blog:${post.slug}:meta`, post.metaDescription)
    add(`blog:${post.slug}:excerpt`, post.excerpt)
    for (const faq of post.faqs ?? []) add(`blog:${post.slug}:faq:${head(faq.question)}`, `${faq.question}\n${faq.answer}`)
    for (const step of post.howTo?.steps ?? []) add(`blog:${post.slug}:howto:${head(step.name)}`, `${step.name}\n${step.text}`)
  }
  for (const [slug, faqs] of Object.entries(integrationFaqs as Record<string, any[]>)) {
    for (const faq of faqs) add(`integration:${slug}:faq:${head(faq.question)}`, `${faq.question}\n${faq.answer}`)
  }
  for (const [kind, entries] of [['help', helpArticles], ['guide', guides], ['developers', developerDocs]] as const) {
    for (const entry of entries as any[]) {
      add(`${kind}:${entry.slug}:summary`, entry.summary)
      add(`${kind}:${entry.slug}:meta`, entry.metaDescription)
    }
  }
  const llmsKeys = new Map<string, number>()
  for (const line of read('public/llms.txt').split('\n')) {
    const url = line.match(/https:\/\/formy\.co\.il(\/[^\s)]*)?/)
    const key = `llms:${url ? (url[1] || '/') : head(line)}`
    const seen = (llmsKeys.get(key) ?? 0) + 1
    llmsKeys.set(key, seen)
    add(seen === 1 ? key : `${key}#${seen}`, line)
  }

  const namesPlan = (family: typeof FAMILIES[number], text: string) =>
    family.gates.map(lowestTier).some((tier) => tier !== undefined && PLAN_NAMES[tier]?.test(text))

  const misses: { unit: string, family: string, match: string }[] = []
  let familyHits = 0
  for (const unit of units) {
    for (const family of FAMILIES) {
      const match = unit.text.match(family.pattern)
      if (!match) continue
      familyHits++
      if (!namesPlan(family, unit.text)) misses.push({ unit: unit.id, family: family.id, match: match[0] })
    }
  }
  for (const row of CAPABILITY_ROWS as any[]) {
    const text = `${row.name}\n${row.line}`
    const gated = [...(row.gates ?? []), ...(row.planGates ?? [])].map((gate) => gate.feature).filter(Boolean)
    for (const family of FAMILIES) {
      const match = text.match(family.pattern)
      if (!match) continue
      familyHits++
      if (!namesPlan(family, text) && !family.gates.some((gate) => gated.includes(gate))) {
        misses.push({ unit: `capability:${row.id}`, family: family.id, match: match[0] })
      }
    }
  }

  it('keeps each family on the plan the copy names', () => {
    expect(Object.fromEntries(FAMILIES.map((family) => [family.id, family.gates.map(lowestTier)]))).toEqual({
      chat: ['basic'],
      morning: ['basic'],
      resume: ['basic'],
      sms: ['lite'],
      smtp: ['pro'],
      drive: ['lite'],
      bulk: ['lite'],
      email: ['lite'],
      team: ['lite', 'basic'],
    })
  })

  it('scans the lifted copy it is meant to guard', () => {
    expect(units.length).toBeGreaterThan(1200)
    expect(familyHits).toBeGreaterThan(60)
  })

  it('names the plan wherever lifted copy promises a gated feature', () => {
    const allowed = new Set(ALLOWED.map(({ unit, family }) => `${unit} ${family}`))
    expect(misses.filter(({ unit, family }) => !allowed.has(`${unit} ${family}`))).toEqual([])
  })

  it('keeps no stale allowlist entries', () => {
    const missed = new Set(misses.map(({ unit, family }) => `${unit} ${family}`))
    expect(ALLOWED.filter(({ unit, family }) => !missed.has(`${unit} ${family}`))).toEqual([])
    for (const entry of ALLOWED) expect(entry.reason.length, entry.unit).toBeGreaterThan(20)
  })
})
