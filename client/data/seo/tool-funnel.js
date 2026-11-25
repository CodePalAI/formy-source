/**
 * Business-buyer next step for each free tool under /tools/*.
 *
 * WHY THIS EXISTS
 * The /tools family is product-led SEO: the tools rank, get used, and then the
 * visitor leaves. An audit on 2026-08-15 found that 13 of 17 tool pages linked
 * to no commercial destination at all (no /pricing, /features/*, /solutions/*
 * or /compare/*), so a tool session had nowhere to go except another free tool
 * or the blog.
 *
 * Every entry below answers one question: "this person just used a free
 * calculator — what is the paid job that only a *business* has?" The employee
 * or private individual who computes their own net salary is not a buyer. The
 * employer who onboards that employee is. Each `body`
 * is written for the second person, never the first.
 *
 * `cta.to` must always be a commercial destination so the tool passes link
 * equity into the money pages. `signup` is only set for pages that have no
 * registration CTA of their own — everywhere else the page already renders one
 * and a second would compete with it.
 *
 * The firearms tools and the salary, recreation-pay, unemployment and
 * reserve-duty calculators were retired on 2026-11-05: they did a job no Formy
 * customer comes for (docs/seo/decision-log/2026-11-05-helpful-content-tools-retire.md).
 * The VAT calculator moved into the price quote generator the same day
 * (docs/seo/decision-log/2026-11-05-helpful-content-vat-merge.md).
 *
 * Pinned by test/unit/tool-funnel-contract.test.ts.
 */
export const toolFunnelSteps = {
 'price-quote-generator': {
  heading: 'שולחים הצעות מחיר יותר מפעם בשבוע?',
  body: 'הורדת ההצעה נשארת חינמית. לעבודה חוזרת אפשר להגדיר בנפרד טופס שבו העסק מכין את ההצעה וסבב שבו הלקוח מקבל קישור אישי לאישור או לחתימה. שמירת ההצעה בטופס אינה אישור הלקוח; הפרטים וה-PDF מהמחולל אינם מועברים אוטומטית, ותשלום וחשבוניות מטופלים בנפרד.',
  cta: { to: '/features/quote-acceptance', label: 'איך הלקוח מאשר הצעת מחיר בקישור' },
  signup: null,
 },
 'work-hours-calculator': {
  heading: 'מרכזים שעות של יותר מעובד אחד?',
  body: 'דיווח שעות שמגיע בהודעות ובאקסל הופך לחישוב ידני בסוף כל חודש. טופס דיווח שעות דיגיטלי אוסף את הנתונים מכל העובדים למקום אחד ומגיע מוכן להעברה לחשב השכר.',
  cta: { to: '/solutions/hr-forms-and-recruitment', label: 'טפסי משאבי אנוש דיגיטליים' },
  signup: null,
 },
 'tax-credit-points-calculator': {
  heading: 'אוספים הצהרות נקודות זיכוי מעובדים או מלקוחות?',
  body: 'הצהרת נקודות זיכוי דורשת פרטים אישיים, מסמכים מאמתים וחתימה של המצהיר. אפשר לאסוף את שלושתם בטופס דיגיטלי אחד במקום בדפים סרוקים ובצילומי מסך.',
  cta: { to: '/solutions/forms-for-accountants', label: 'איסוף טפסים חתומים מלקוחות' },
  signup: null,
 },
}

export const getToolFunnelStep = (slug) => toolFunnelSteps[slug] || null
