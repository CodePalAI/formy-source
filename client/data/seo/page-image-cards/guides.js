// Share cards of the guides pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules.
export default {
  '/guides': {
    kicker: 'מדריכי תהליך',
    headline: 'עבודה מקצה לקצה ב-Formy',
    sub: 'קליטת עובד חדש, השכרת דירה, מהצעת מחיר לחשבונית ודוח ביקורת בשטח',
  },
  '/guides/apartment-rental': {
    kicker: 'מדריך',
    headline: 'השכרת דירה בחתימה דיגיטלית',
    visual: { phone: '/templates/rental-agreement-form-template' },
  },
  '/guides/employee-onboarding': {
    kicker: 'מדריך',
    headline: 'קליטת עובד חדש מרחוק',
    visual: { phone: '/templates/employee-onboarding-form-template' },
  },
  '/guides/field-inspection': {
    kicker: 'מדריך',
    headline: 'דוח ביקורת בשטח מהטלפון',
    visual: { phone: '/templates/equipment-maintenance-service-log-form-template' },
  },
  '/guides/quote-to-invoice': {
    kicker: 'מדריך',
    headline: 'מהצעת מחיר לחשבונית',
    visual: { phone: '/templates/price-quote-form-template' },
  },
}
