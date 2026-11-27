import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { computed } from 'vue'
import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { legacyPackageSlug } from '../../lib/templates/legacy-template-package.js'
import { localCatalogRecords, ownTemplateContentHe } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'

const hr = getSolutionPage('hr-forms-and-recruitment')!
const copy = JSON.stringify(hr)
const plans = FALLBACK_PLAN_MATRIX.tiers
const catalog = localCatalogRecords() as Array<{
  slug: string
  structure: { properties: Array<{ id: string, type: string, required?: boolean }> }
}>

describe('employer onboarding intent', () => {
  it('starts with the existing intake template rather than manufacturing a signed bundle', () => {
    expect(hr.primaryCtaTo).toBe('/templates/employee-onboarding-form-template')
    expect(hr.bottomDescription).toContain('ללא חתימה')
    expect(hr.workflow.steps).toHaveLength(4)
    expect(hr.workflow.steps[0].description).toContain('ללא חתימה')
    expect(hr.workflow.steps[3].description).toContain('לא קישור עריכה')
    expect(hr.workflow.steps[3].description).toContain('שתי הגשות נפרדות')
  })

  const SLUG = 'employee-onboarding-form-template'
  const onboarding = ownTemplateContentHe[SLUG]
  // The cases on the page's onboarding package (the override copy, jump bar,
  // quick facts, HowTo and CreativeWork data in [slug].vue) pin the legacy
  // page, so they hold only while the template is not owned: an owned page
  // renders none of that package (lib/templates/legacy-template-package.js).
  // The owned cases carry the same intent into the template's own file.
  const legacy = !isOwnedTemplateSlug(SLUG)
  const ownedFields = () => onboarding.structure.properties
    .filter((block: { type: string }) => !block.type.startsWith('nf-'))
  const templatePageSource = readFileSync(
    new URL('../../pages/templates/[slug].vue', import.meta.url),
    'utf8',
  )
  const canonical = 'https://formy.co.il/templates/employee-onboarding-form-template'

  function pageDeclaration(name: string) {
    const start = templatePageSource.indexOf(`const ${name} = `)
    const end = templatePageSource.indexOf('\nconst ', start)
    expect(start).toBeGreaterThan(-1)
    expect(end).toBeGreaterThan(start)
    return templatePageSource.slice(start, end)
  }

  describe('onboarding editorial and structured-data agreement', () => {
    it('never brings back the single-link bundle, the digital employee file or blanket collection', () => {
      expect(onboarding).toBeDefined()
      for (const removedClaim of [
        'אפשר לשלוח את שלושתם בקישור אחד',
        'כל הפרטים נשמרים יחד בתיק העובד הדיגיטלי',
        'ברוב המקרים מומלץ לאסוף',
      ]) {
        expect(JSON.stringify(onboarding.questions) + onboarding.description).not.toContain(removedClaim)
      }
    })

    it.runIf(legacy)('keeps the actual override focused on minimal unsigned intake and separate records', () => {
      expect(onboarding).toBeDefined()
      expect(onboarding.seo_title).toContain('איסוף פרטים ללא חתימה')
      expect(onboarding.short_description).toContain('הגשה נפרדת לכל עובד')
      expect(onboarding.description).toContain('תאריך לידה, מגדר, כתובת מגורים ושלושת פרטי איש הקשר לחירום הם רשות ואפשר לשלוח את הטופס בלעדיהם')
      expect(onboarding.description).toContain('הסירו אותם לפני הפרסום אם אין להם מטרה נחוצה')
      expect(onboarding.description).toContain('אל תוסיפו צילום תעודת זהות, פרטי בנק או מידע רפואי')
      expect(onboarding.description).toContain('נמעני התראות וייצוא קבצים')
      expect(onboarding.description).toContain('מדיניות השמירה והמחיקה')
      expect(onboarding.description).toContain('לא קישור עריכה של הגשה קודמת')
      expect(onboarding.description).toContain('חתימות וה-PDF שייכים כל אחד לעובד הנכון')
      expect(onboarding.description).toContain('PDF רשמי להורדה בחינם')
      expect(onboarding.description).toContain('אינה מערכת מאושרת לניהול טופס 101 אלקטרוני')
      expect(onboarding.description).toContain('אינה מגישה טפסים לרשות המסים')
      expect(onboarding.description).toContain('תעודת חתימה ב-PDF היא אפשרות נפרדת וכבויה כברירת מחדל')
    })

    it.runIf(legacy)('keeps every existing jump target and aligns the section schema with the actual headings', () => {
      const sections = runInNewContext(
        `${pageDeclaration('employeeOnboardingPageSections')}; employeeOnboardingPageSections`,
      )
      const links = runInNewContext(
        `${pageDeclaration('employeeOnboardingJumpLinks')}; employeeOnboardingJumpLinks`,
      )
      const headings = [...onboarding.description.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g)]
      expect(headings).toHaveLength(9)
      expect(sections.map((section: { id: string }) => section.id))
        .toEqual(links.map((link: { href: string }) => link.href))
      expect(sections.map((section: { id: string, name: string }) => [section.id, section.name]))
        .toEqual(headings.map(match => [`#${match[1]}`, match[2]]))
    })

    it.runIf(legacy)('does not present a tax card or an employee-file system as an alias of this intake document', () => {
      const schemaDeclaration = pageDeclaration('templateCreativeWorkJsonLd')
      const branchStart = schemaDeclaration.indexOf('  if (isEmployeeOnboardingTemplate.value) {')
      const branchEnd = schemaDeclaration.indexOf('\n  if (', branchStart + 1)
      expect(branchStart).toBeGreaterThan(-1)
      expect(branchEnd).toBeGreaterThan(branchStart)
      const schema = runInNewContext(
        `${pageDeclaration('employeeOnboardingSeoKeywords')}; (() => {
          ${schemaDeclaration.slice(branchStart, branchEnd)}
        })()`,
        {
          baseSchema: { '@id': `${canonical}#document` },
          isEmployeeOnboardingTemplate: { value: true },
          templateCanonicalUrl: { value: canonical },
          templateFillCtaLabel: { value: 'יצירת טופס' },
        },
      )
      expect(schema.isAccessibleForFree).toBe(true)
      expect(schema.keywords).toContain('איסוף פרטי עובד ללא חתימה')
      expect(schema.alternateName).not.toContain('כרטיס עובד מקוון')
      expect(schema.alternateName).not.toContain('תיק עובד דיגיטלי')
      expect(schema.about.map((item: { name: string }) => item.name)).not.toContain('טופס 101')
      expect(schema.potentialAction[0].target.urlTemplate).toBe(canonical)
    })

    it.runIf(legacy)('describes an unsigned HowTo with real anchors, not an invented duration or signature prerequisite', () => {
      const context = {
        computed,
        isEmployeeOnboardingTemplate: { value: true },
        templateCanonicalUrl: { value: canonical },
      }
      const source = `${pageDeclaration('employeeOnboardingHowToJsonLd')}; employeeOnboardingHowToJsonLd.value`
      const howTo = runInNewContext(source, context)
      expect(howTo['@id']).toBe(`${canonical}#how-to-create-employee-onboarding-form`)
      expect(howTo.description).toContain('ללא חתימה')
      expect(howTo).not.toHaveProperty('totalTime')
      expect(howTo.tool).toHaveLength(1)
      expect(howTo.step).toHaveLength(4)
      expect(howTo.step[3].text).toContain('לא קישור עריכה')
      for (const step of howTo.step) {
        expect(onboarding.description).toContain(`id="${new URL(step.url).hash.slice(1)}"`)
      }
      expect(runInNewContext(source, {
        ...context, isEmployeeOnboardingTemplate: { value: false },
      })).toBeNull()
      expect(runInNewContext(source, {
        ...context, templateCanonicalUrl: { value: '' },
      })).toBeNull()
    })

    it.runIf(legacy)('qualifies the visible quick facts rather than promising mandatory signatures or a bundle', () => {
      const facts = runInNewContext(
        `${pageDeclaration('employeeOnboardingQuickFacts')}; employeeOnboardingQuickFacts`,
      )
      const text = JSON.stringify(facts)
      expect(text).toContain('ללא דרישת חתימה')
      expect(text).toContain('הסירו שדות שאינם נחוצים')
      expect(text).toContain('גישה, נמעני התראות ומדיניות שמירה')
      expect(text).toContain('Free מתאים לאיסוף פרטים ללא חתימה')
      expect(text).not.toContain('בקישור אחד')
    })

    it.runIf(!legacy)('keeps the owned file on unsigned payroll intake, one response per hire, with Form 101 apart', () => {
      const { description, structure } = onboarding
      expect(legacyPackageSlug(onboarding)).toBeNull()
      expect(ownedFields().some((field: { type: string }) => ['signature', 'files'].includes(field.type))).toBe(false)
      // Form 101 asks for the ID number, address and birth date, so this form does not.
      expect(ownedFields().map((field: { name: string }) => field.name).join(' '))
        .not.toMatch(/זהות|כתובת|תאריך לידה|מגדר/)
      expect(onboarding.short_description).toContain('מספר זהות וכתובת נשארים בטופס 101')
      // Payroll needs the bank account (ruled in scope), so no draft keeps it in
      // the browser, no partial response reaches the server before the hire
      // sends, search engines skip the form, and its own notice says why.
      expect(structure).toMatchObject({ auto_save: false, enable_partial_submissions: false, can_be_indexed: false })
      const notice = structure.properties.find((block: { name: string }) => block.name === 'הודעת פרטיות')
      expect(notice?.content).toContain('החוק לא מחייב אתכם למסור אותם')
      expect(notice?.content).toContain('אפשר לבקש לעיין בפרטים שלכם ולתקן אותם')
      for (const promise of [
        'אין בה חתימה',
        'כל מילוי נשמר כתגובה נפרדת',
        'את התשובות רואה מי שיש לו גישה לתגובות של הטופס בסביבת העבודה שלכם',
        '"כלול נתוני טופס"',
        '"מחיקה אוטומטית של תגובות ישנות"',
        'צילום תעודת הזהות מצורף לטופס 101',
        'את האישור עצמו לא מעלים לטופס',
        'Formy אינה מערכת מאושרת למילוי ממוחשב של טופס 101',
        'והתבנית לא ממלאת אותו במקום העובד',
      ]) {
        expect(description).toContain(promise)
      }
    })

    it.runIf(!legacy)('gives every owned section a fresh anchor of its own', () => {
      const ids = [...onboarding.description.matchAll(/<h2 id="([^"]+)">/g)].map(match => match[1])
      expect(ids).toHaveLength(10)
      expect(new Set(ids).size).toBe(ids.length)
      for (const id of ids) expect(id).toMatch(/^new-hire-/)
    })

    it.runIf(!legacy)('names the owned page for new-hire intake, not a tax card or an employee-file system', () => {
      const page = JSON.parse(readFileSync(new URL(`../../data/templates/pages/${SLUG}.json`, import.meta.url), 'utf8'))
      expect(page.keywords).toContain('טופס קליטת עובד חדש')
      for (const name of [onboarding.name, onboarding.h1, onboarding.seo_title, ...page.keywords]) {
        expect(name).not.toMatch(/כרטיס עובד|תיק עובד|טופס 101/)
      }
    })

    it.runIf(!legacy)('lays the process out as visible steps, none of them a signature', () => {
      const steps = onboarding.description
        .match(/<h2 id="new-hire-process">[^<]+<\/h2><p>.*?<\/p><ol>(.*?)<\/ol>/s)?.[1]
      expect(steps?.match(/<li>/g)).toHaveLength(4)
      expect(steps).not.toMatch(/חתימ/)
    })

    it.runIf(!legacy)('keeps the whole template on the Free plan and names the plan of each paid extra', () => {
      const answers = onboarding.questions.map((item: { answer: string }) => item.answer).join(' ')
      const fieldCount = ownedFields().length
      expect(fieldCount).toBeLessThanOrEqual(plans.free.limits.fields_per_form)
      expect(answers).toContain('כל מה שבתבנית עובד במסלול החינמי')
      expect(answers).toContain(`${fieldCount} השאלות (המסלול מאפשר עד ${plans.free.limits.fields_per_form})`)
      expect([plans.free.features.email_advanced_recipients, plans.lite.features.email_advanced_recipients])
        .toEqual([false, true])
      expect(answers).toContain('שליחת עותק של התשובות למייל של העובד דורשת מסלול לייט ומעלה')
      expect([plans.free.features.bulk_send, plans.lite.features.bulk_send]).toEqual([false, true])
      expect(answers).toContain('במסלול לייט ומעלה (לא בתקופת הניסיון) אפשר לשלוח את הטופס גם מתוך Formy')
      expect([plans.lite.features.protected_questionnaire, plans.basic.features.protected_questionnaire])
        .toEqual([false, true])
      expect(answers).toContain('"שאלון מוגן" זמין ממסלול בייסיק')
    })
  })

  it('preserves separate standalone jobs and the free official download route', () => {
    const links = hr.templateLinks.map(link => link.to)
    expect(links).toEqual(expect.arrayContaining([
      '/templates/employee-onboarding-form-template',
      '/templates/employment-agreement-form-template',
      '/templates/employment-confirmation-letter-template',
      '/templates/work-log-form-template',
      '/templates/hr-policy-acknowledgment-form-template',
      '/templates/employee-performance-appraisal-form-template',
      '/templates/performance-evaluation-form-template',
      '/templates/form-101',
    ]))
    expect(hr.templateLinks.find(link => link.to === '/templates/form-101')?.label)
      .toMatch(/PDF.*בחינם/)
    expect(hr.intro).toContain('פונה למעסיק')
    expect(hr.useCases.find(item => item.title === 'יומן עבודה שוטף')?.description)
      .toContain('תהליך עצמאי')
  })

  it('grounds unsigned intake and signing claims in the actual Free plan', () => {
    expect(plans.free.limits.forms).toBeNull()
    expect(plans.free.limits.submissions_per_month).toBeNull()
    expect(copy).toContain('הטפסים וההגשות ללא חתימה אינם מוגבלים במספר')
    expect(copy).toContain(`עד ${plans.free.limits.signed_submissions_limit} מסמכים חתומים בחודש`)
    expect(copy).toContain(`עד ${plans.free.limits.max_signing_steps} שלבי חתימה`)
    expect(plans.free.features).toMatchObject({
      signing_flows: true,
      identity_verification: true,
      evidence_chain: true,
      file_upload: false,
      team_invites: false,
      ip_tracking: false,
    })
    expect(copy).toContain('אינם יכולות בתשלום בלבד')
  })

  it('qualifies uploads, seats and document counting without charging for recipient roles', () => {
    expect(plans.lite.features).toMatchObject({
      file_upload: true, bulk_send: true, remove_branding: true,
    })
    expect(copy).toContain('זמינות מ-Lite')
    expect(copy).toContain(`Basic כולל ${plans.basic.limits.included_seats} חברים`)
    expect(copy).toContain(`Pro כולל ${plans.pro.limits.included_seats}`)
    expect(copy).toContain('אין צורך במושב צוות')
    expect(copy).toContain('מסמך אחד נספר פעם אחת')
    expect(copy).toContain('מסמכים נפרדים נספרים בנפרד')
    expect(copy).toContain('אישור, אישור קריאה וקבלת עותק אינם חתימות')
  })

  it('describes the existing policy checkbox and signer fields, not imagined signatures', () => {
    const fields = (slug: string) => catalog.find(template => template.slug === slug)!.structure.properties
    // The checkbox is the acknowledgment; the signature beside it is optional (P08).
    expect(fields('hr-policy-acknowledgment-form-template').find(field => field.type === 'signature')?.required).toBe(false)
    expect(fields('hr-policy-acknowledgment-form-template').find(field => field.type === 'checkbox')?.required).toBe(true)
    expect(fields('employment-agreement-form-template').filter(field => field.type === 'signature').map(field => field.id))
      .toEqual(['employment-agreement-signature'])
    expect(fields('employment-confirmation-letter-template').filter(field => field.type === 'signature').map(field => field.id))
      .toEqual(['employment-confirmation-signature'])
    expect(fields('work-log-form-template').find(field => field.type === 'signature')?.required).toBe(false)
    expect(copy).toContain('תיבת אישור; היא אינה חתימה אלקטרונית')
    expect(copy).toContain('חתימת מעסיק נוספת דורשת הגדרה נפרדת')
    expect(copy).toContain('בקשת ציוד אינה אישור קבלת ציוד בפועל')
  })

  it('requires minimal collection and access/retention review rather than compliance promises', () => {
    expect(copy).toContain('הסירו מה שלא נחוץ')
    expect(copy).toContain('אל תאספו צילום תעודת זהות')
    expect(copy).toContain('מדיניות שמירה ומחיקה')
    expect(copy).toContain('חברות בסביבת עבודה אינה הרשאה מצומצמת')
    expect(copy).toContain('נמעני התראות, הורדות PDF')
    expect(copy).not.toContain('שמירה תואמת לעקרונות חוק הגנת הפרטיות')
    expect(copy).not.toContain('קל לעמוד בדרישות חוק הגנת הפרטיות')
  })

  it('rules out approved 101 filing, automatic employee folders and guaranteed bundle completion', () => {
    expect(copy).toContain('אינה מערכת מאושרת לניהול טופס 101 אלקטרוני')
    expect(copy).toContain('אינה מגישה טפסים לרשות המסים')
    expect(copy).toContain('טופס הקליטה כאן נועד לאיסוף פרטים ארגוני נפרד')
    expect(copy).toContain('Formy אינה מבטיחה חבילת מסמכים בקישור מאוחד')
    expect(copy).toContain('אינה מערכת מלאה לניהול תיק עובד')
    expect(copy).toContain('התבנית אינה מבטיחה שלמות משפטית')
    expect(copy).not.toContain('ממלא את הפרטים פעם אחת, חותם על כל המסמכים ברצף')
    expect(copy).not.toContain('יש רשומה אחת לכל עובד')
    expect(hr).not.toHaveProperty('stats')
    expect(hr).not.toHaveProperty('statsNote')
  })

  it('keeps evidence, analytics entitlement, PDF certificate and recipient completion distinct', () => {
    expect(copy).toContain('כתובת IP בתיעוד חתימה אינה זהה ליכולת מעקב IP באנליטיקה')
    expect(copy).toContain('מצורפת ל-PDF כברירת מחדל בטפסים חדשים')
    expect(copy).toContain('הפקת PDF אינה מעידה לבדה על השלמת חתימה בידי העובד')
    expect(copy).toContain('בדקו את מצב התהליך של כל מסמך')
  })
})
