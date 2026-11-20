// Share cards of the solutions pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules. A page's hero, beside its title,
// shows the same templates as its card, larger ("Heroes" there). The merges and
// fitness-forms, whose hero is a capture of its own flow, have none.
export default {
  '/solutions': {
    kicker: 'הפתרונות של Formy',
    headline: 'טפסים לפי תחום ולפי משימה',
    sub: 'בתי ספר, עמותות, רואי חשבון ותיווך, וגם הרשמה לאירועים, סקרים ולידים',
  },
  '/solutions/agency-forms': {
    kicker: 'סוכנויות ופרילנסרים',
    headline: 'קליטת לקוח, הצעת מחיר והסכם סודיות',
    visual: {
      phones: [
        '/templates/customer-onboarding-form-template',
        '/templates/price-quote-form-template',
        '/templates/non-disclosure-agreement-nda-request-template',
      ],
    },
    hero: {
      phones: [
        '/templates/customer-onboarding-form-template',
        '/templates/price-quote-form-template',
        '/templates/non-disclosure-agreement-nda-request-template',
      ],
    },
  },
  '/solutions/customer-feedback-survey': {
    kicker: 'משוב לקוחות',
    headline: 'סקר שביעות רצון עם CSAT ו-NPS',
    visual: {
      phones: [
        '/templates/customer-feedback-and-survey-form-template',
        '/templates/product-feedback-feature-evaluation-survey-template',
      ],
    },
    hero: {
      phones: [
        '/templates/customer-feedback-and-survey-form-template',
        '/templates/product-feedback-feature-evaluation-survey-template',
      ],
    },
  },
  '/solutions/customer-service-forms': {
    kicker: 'שירות לקוחות',
    headline: 'פניות, תלונות ומשוב במקום אחד',
    visual: {
      phones: [
        '/templates/customer-support-and-inquiry-form-template',
        '/templates/customer-complaint-form-template',
        '/templates/customer-feedback-and-survey-form-template',
      ],
    },
    hero: {
      phones: [
        '/templates/customer-support-and-inquiry-form-template',
        '/templates/customer-complaint-form-template',
        '/templates/customer-feedback-and-survey-form-template',
      ],
    },
  },
  '/solutions/digital-forms': {
    kicker: 'עסקים בישראל',
    headline: 'טופס דיגיטלי עם חתימה דיגיטלית',
    visual: {
      phones: [
        '/templates/field-trip-permission-slip-form-template',
        '/templates/rental-agreement-form-template',
        '/templates/work-log-form-template',
      ],
    },
    hero: {
      phones: [
        '/templates/field-trip-permission-slip-form-template',
        '/templates/rental-agreement-form-template',
        '/templates/work-log-form-template',
      ],
    },
  },
  '/solutions/event-registration': {
    kicker: 'מארגני אירועים',
    headline: 'רישום לאירועים ואישור הגעה',
    visual: {
      phones: [
        '/templates/business-event-registration-form-template',
        '/templates/graduation-rsvp-guest-registration-template',
        '/templates/alumni-reunion-rsvp-and-information-form-template',
      ],
    },
    hero: {
      phones: [
        '/templates/business-event-registration-form-template',
        '/templates/graduation-rsvp-guest-registration-template',
        '/templates/alumni-reunion-rsvp-and-information-form-template',
      ],
    },
  },
  '/solutions/field-service-forms': {
    kicker: 'בעלי מקצוע ושירות בשטח',
    headline: 'דיווח שטח ואישור לקוח מהנייד',
    visual: {
      phones: [
        '/templates/work-completion-confirmation-form-template',
        '/templates/work-log-form-template',
      ],
    },
    hero: {
      phones: [
        '/templates/work-completion-confirmation-form-template',
        '/templates/work-log-form-template',
      ],
    },
  },
  '/solutions/fitness-forms': {
    kicker: 'חדרי כושר ומאמנים',
    headline: 'הצהרת בריאות והסכם אימון אישי',
    visual: {
      phones: [
        '/templates/gym-health-declaration-form-template',
        '/templates/personal-trainer-agreement-form-template',
      ],
    },
  },
  '/solutions/forms-for-accountants': {
    kicker: 'רואי חשבון',
    headline: 'קליטת לקוח ואיסוף מסמכים למשרד',
    visual: {
      phones: [
        '/templates/expense-reimbursement-form-template',
        '/templates/customer-onboarding-form-template',
        '/templates/form-135',
      ],
    },
    hero: {
      phones: [
        '/templates/expense-reimbursement-form-template',
        '/templates/customer-onboarding-form-template',
        '/templates/form-135',
      ],
    },
  },
  '/solutions/forms-for-nonprofits': {
    kicker: 'עמותות',
    headline: 'תרומות, מתנדבים, חברים ובקשות מענק',
    visual: {
      phones: [
        '/templates/donation-form-template',
        '/templates/volunteer-application-form-template',
        '/templates/membership-registration-template',
      ],
    },
    hero: {
      phones: [
        '/templates/donation-form-template',
        '/templates/volunteer-application-form-template',
        '/templates/membership-registration-template',
      ],
    },
  },
  '/solutions/forms-for-schools': {
    kicker: 'בתי ספר',
    headline: 'רישום תלמידים, אישורי הורים ודיווחי היעדרות',
    visual: {
      phones: [
        '/templates/student-enrollment-application-form-template',
        '/templates/field-trip-permission-slip-form-template',
        '/templates/student-absence-reporting-form-template',
      ],
    },
    hero: {
      phones: [
        '/templates/student-enrollment-application-form-template',
        '/templates/field-trip-permission-slip-form-template',
        '/templates/student-absence-reporting-form-template',
      ],
    },
  },
  '/solutions/google-forms-alternative': {
    kicker: 'מעבר בין מערכות',
    headline: 'מעבר מגוגל פורמס: מה להעביר ומה לבדוק',
    sub: 'בודקים קודם טופס אחד: שאלות, מקטעים, לוגיקה, קבצים והמשך הטיפול',
  },
  '/solutions/hr-forms-and-recruitment': {
    kicker: 'משאבי אנוש',
    headline: 'קליטת עובדים: מתחילים מפרטים נחוצים',
    sub: 'טופס פרטים בלי חתימה, ואישור מדיניות או הסכם עבודה רק לפי הצורך',
  },
  '/solutions/lead-generation-forms': {
    kicker: 'לידים ופניות',
    headline: 'איסוף לידים והכנה לשיחת המשך',
    visual: {
      phones: [
        '/templates/client-inquiry-service-request-form-template',
        '/templates/newsletter-subscription-and-updates-preferences-template',
        '/templates/sales-lead-capture-form-template',
      ],
    },
    hero: {
      phones: [
        '/templates/client-inquiry-service-request-form-template',
        '/templates/newsletter-subscription-and-updates-preferences-template',
        '/templates/sales-lead-capture-form-template',
      ],
    },
  },
  '/solutions/online-form-builder': {
    kicker: 'בניית טפסים',
    headline: 'מערכת לבניית טפסים מקוונים',
    sub: 'עורך גרירה, ולידציות, לוגיקה מותנית, חתימה דיגיטלית ותבניות מוכנות',
  },
  '/solutions/online-survey-builder': {
    kicker: 'סקרים ושאלונים',
    headline: 'מערכת ליצירת סקרים אונליין',
    visual: {
      phones: [
        '/templates/employee-feedback-and-satisfaction-survey-template',
        '/templates/course-evaluation-survey-template',
        '/templates/patient-satisfaction-survey-template',
      ],
    },
    hero: {
      phones: [
        '/templates/employee-feedback-and-satisfaction-survey-template',
        '/templates/course-evaluation-survey-template',
        '/templates/patient-satisfaction-survey-template',
      ],
    },
  },
  '/solutions/real-estate-forms': {
    kicker: 'נדל״ן ותיווך',
    headline: 'מהפנייה לנכס ועד פרוטוקול המסירה',
    visual: {
      phones: [
        '/templates/rental-agreement-form-template',
        '/templates/rental-enquiry-application-form-template',
        '/templates/rental-property-condition-inspection-form-template',
      ],
    },
    hero: {
      phones: [
        '/templates/rental-agreement-form-template',
        '/templates/rental-enquiry-application-form-template',
        '/templates/rental-property-condition-inspection-form-template',
      ],
    },
  },
  '/solutions/registration-form-builder': {
    kicker: 'אירועים, קורסים וקהילות',
    headline: 'טופס הרשמה דיגיטלי',
    sub: 'מתאימים שדות, אוספים פרטי קשר והעדפות, ומעבירים כל הרשמה להמשך טיפול',
  },
}
