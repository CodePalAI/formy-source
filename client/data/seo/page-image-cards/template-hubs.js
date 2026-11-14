// Share cards of the template hub pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules.
export default {
  '/templates': {
    kicker: 'תבניות',
    headline: 'מאגר תבניות טפסים לפי סוג ותחום',
    visual: {
      phones: [
        '/templates/rental-extension-addendum-form-template',
        '/templates/maintenance-agreement-form-template',
        '/templates/personal-data-deletion-request-form-template',
      ],
    },
  },
  '/templates/industries/automotive_forms': {
    kicker: 'תבניות',
    headline: 'טפסי רכב למוסכים, סוכנויות וצי רכב',
    visual: {
      phones: [
        '/templates/vehicle-inspection-checklist-form-template',
        '/templates/vehicle-handover-form-template',
        '/templates/car-sale-agreement-form-template',
      ],
    },
  },
  '/templates/industries/childcare_forms': {
    kicker: 'תבניות',
    headline: 'טפסים לגן ולמעון יום',
    visual: {
      phones: [
        '/templates/childcare-registration-form-template',
        '/templates/childcare-incident-record-form-template',
        '/templates/field-trip-permission-slip-form-template',
      ],
    },
  },
  '/templates/industries/construction_forms': {
    kicker: 'תבניות',
    headline: 'טפסים לקבלנים ולאתר בנייה',
    visual: {
      phones: [
        '/templates/work-log-form-template',
        '/templates/pre-task-safety-assessment-form-template',
        '/templates/construction-punch-list-form-template',
      ],
    },
  },
  '/templates/industries/human_resources_forms': {
    kicker: 'תבניות',
    headline: 'טפסי משאבי אנוש וגיוס עובדים',
    visual: {
      phones: [
        '/templates/job-application-form-template',
        '/templates/job-interview-evaluation-form-template',
        '/templates/hr-policy-acknowledgment-form-template',
      ],
    },
  },
  '/templates/industries/manufacturing_forms': {
    kicker: 'תבניות',
    headline: 'טפסים לתעשייה ולייצור',
    visual: {
      phones: [
        '/templates/incoming-quality-inspection-form-template',
        '/templates/equipment-maintenance-service-log-form-template',
        '/templates/work-log-form-template',
      ],
    },
  },
  '/templates/industries/real_estate_forms': {
    kicker: 'תבניות',
    headline: 'טפסים למשכירים ולוועד הבית',
    visual: {
      phones: [
        '/templates/rental-agreement-form-template',
        '/templates/building-committee-receipt-template',
        '/templates/residents-meeting-protocol-form-template',
      ],
    },
  },
  '/templates/industries/retail_forms': {
    kicker: 'תבניות',
    headline: 'טפסים לחנות: תיקונים והחזרות',
    visual: {
      phones: [
        '/templates/product-return-and-exchange-form-template',
        '/templates/customer-repair-intake-form-template',
        '/templates/delivery-receipt-form-template',
      ],
    },
  },
  '/templates/industries/summer_camps_forms': {
    kicker: 'תבניות',
    headline: 'טפסים לקייטנה: הרשמה והצהרת בריאות',
    visual: {
      phones: [
        '/templates/sports-camp-registration-form-template',
        '/templates/health-declaration-form-template',
        '/templates/field-trip-permission-slip-form-template',
      ],
    },
  },
  '/templates/israeli-government-forms': {
    kicker: 'תבניות',
    headline: 'מאגר טפסים ממשלתיים נפוצים',
    // The card and the hero show the same forms, of both authorities the hub
    // covers: 116 and 119 of the Tax Authority, 250 of the National Insurance
    // Institute. Each one's first screen tells the reader it is not the
    // official filing.
    visual: {
      phones: [
        '/templates/form-116',
        '/templates/form-250',
        '/templates/form-119',
      ],
    },
    hero: {
      phones: [
        '/templates/form-116',
        '/templates/form-250',
        '/templates/form-119',
      ],
    },
  },
  '/templates/survey-templates': {
    kicker: 'תבניות',
    headline: 'דוגמאות לסקרים, מסודרות לפי מטרה',
    visual: {
      phones: [
        '/templates/customer-feedback-and-survey-form-template',
        '/templates/employee-feedback-and-satisfaction-survey-template',
        '/templates/course-evaluation-survey-template',
      ],
    },
  },
}
