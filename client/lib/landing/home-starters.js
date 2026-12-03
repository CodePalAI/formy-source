/**
 * "Which form do you need?" The paperwork Israeli small businesses already
 * fill every week, grouped the way an owner thinks about it. Every tile opens a
 * real public template: the slug must be a template the repository defines
 * (`data/templates/content/<slug>.json`, which the API serves too) and carry
 * Hebrew content, which `test/unit/home-template-shelf.test.ts` enforces.
 *
 * `signature: true` is only set where the template itself has a signature
 * field, because the tile copy then says someone signs.
 */
export const HOME_FORM_STARTERS = [
  {
    key: 'customers',
    anchor: 'start-customers',
    title: 'לקוחות והסכמים',
    examples: 'פתיחת לקוח, הסכם שירות, הצעת מחיר',
    icon: 'contract',
    forms: [
      { slug: 'customer-onboarding-form-template', label: 'פתיחת תיק לקוח', desc: 'פרטי קשר, פרטי העסק והשירות שהלקוח צריך', icon: 'userPlus' },
      { slug: 'freelance-service-agreement-form-template', label: 'הסכם התקשרות לשירות', desc: 'מה כלול, מתי ובכמה, והלקוח חותם', icon: 'contract', signature: true },
      { slug: 'rental-agreement-form-template', label: 'חוזה שכירות', desc: 'הנכס, התקופה ודמי השכירות, עם חתימת שני הצדדים', icon: 'key', signature: true },
      { slug: 'price-quote-form-template', label: 'הצעת מחיר', desc: 'מחיר, מע״מ, תנאים ותוקף ההצעה', icon: 'receipt' },
    ],
  },
  {
    key: 'field',
    anchor: 'start-field',
    title: 'עבודה בשטח',
    examples: 'יומן עבודה, דוח טכנאי, אישור ביצוע',
    icon: 'clipboard',
    forms: [
      { slug: 'work-log-form-template', label: 'יומן עבודה יומי', desc: 'שעות, משימות וחומרים, ממולא מהנייד באתר', icon: 'clipboard', signature: true },
      { slug: 'equipment-maintenance-service-log-form-template', label: 'דוח טכנאי ותחזוקה', desc: 'איזה ציוד טופל, מה הוחלף ומה נשאר לביקור הבא', icon: 'wrench' },
      { slug: 'work-completion-confirmation-form-template', label: 'אישור ביצוע עבודה', desc: 'הלקוח מאשר בחתימה שהעבודה הושלמה', icon: 'checkCircle', signature: true },
      { slug: 'pest-control-log-form-template', label: 'יומן הדברה', desc: 'המזיק, התכשירים והאזורים בכל ביקור, וחתימת הלקוח', icon: 'bug', signature: true },
    ],
  },
  {
    key: 'team',
    anchor: 'start-team',
    title: 'צוות וקהילה',
    examples: 'הצהרת בריאות, הסכם עבודה, ועד בית',
    icon: 'people',
    forms: [
      { slug: 'health-declaration-form-template', label: 'הצהרת בריאות', desc: 'לחוג, לקייטנה או לאירוע, עם איש קשר לחירום', icon: 'heart' },
      { slug: 'employment-agreement-form-template', label: 'הסכם עבודה אישי', desc: 'תפקיד, שכר ושעות עבודה, והעובד חותם', icon: 'briefcase', signature: true },
      { slug: 'residents-meeting-protocol-form-template', label: 'פרוטוקול ועד בית', desc: 'נוכחים, החלטות והצבעות של אסיפת הדיירים', icon: 'building' },
      { slug: 'remote-work-request-form-template', label: 'בקשת עבודה מרחוק', desc: 'ימים מבוקשים וכיסוי משימות, והמנהל מחליט', icon: 'people' },
    ],
  },
]

export const HOME_STARTER_SLUGS = HOME_FORM_STARTERS.flatMap(cluster => cluster.forms.map(form => form.slug))
