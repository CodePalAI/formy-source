// The site's main navigation menu (SEO + GEO plan item #11).
//
// One list, read by both headers: the home page's own header
// (pages/index.vue) and the shared Navbar of every other public page
// (components/global/Navbar.vue). On a wide screen each group opens from its
// own button (components/global/SiteNavMenu.vue); below the `lg` breakpoint
// the "תפריט" button opens every group at once
// (components/global/SiteNavSheet.vue), so a phone reaches every link a
// desktop does.
//
// What belongs here: the hubs people look for in a header, grouped the way
// they look for them, and two flagship capabilities. Not every capability:
// /features is the directory of all of them, and the site footer and the
// HTML sitemap (/sitemap) carry the rest. Each target is an indexable page in
// lib/seo/indexability-contract.js; test/unit/site-navigation.test.ts checks
// that, and that no link repeats.
//
// The descriptions show under each link in the desktop panels. Each one says
// only what the page it points to says (checked 2026-10-17); keep them short
// and keep Latin names behind a Hebrew prefix (ל-, ה-) so a right-to-left
// line keeps them in order.
export const SITE_NAV_GROUPS = Object.freeze([
  Object.freeze({
    id: 'product',
    title: 'המוצר',
    links: Object.freeze([
      { to: '/features', label: 'כל היכולות', description: 'מה Formy עושה, לפי משימה ולפי מסלול' },
      { to: '/features/digital-signature', label: 'חתימה דיגיטלית', description: 'חתימה בתוך הטופס או על PDF קיים' },
      { to: '/features/ai-form-builder', label: 'בניית טופס עם AI', description: 'מתארים את הטופס בעברית ומקבלים טיוטה' },
      { to: '/templates', label: 'תבניות טפסים', description: 'תבניות מוכנות בעברית, לפי סוג ולפי תחום' },
      { to: '/integrations', label: 'אינטגרציות', description: 'חיבור ל-Google Sheets, ל-Make, ל-Slack ועוד' },
      { to: '/changelog', label: 'מה חדש', description: 'השינויים במוצר, לפי היום שבו עלו' },
    ]),
  }),
  Object.freeze({
    id: 'solutions',
    title: 'פתרונות',
    links: Object.freeze([
      { to: '/solutions', label: 'פתרונות לפי תחום', description: 'קליניקות, בתי ספר, נדל״ן, רואי חשבון ועוד' },
      { to: '/templates/israeli-government-forms', label: 'טפסים ממשלתיים', description: 'טפסי רשות המסים והביטוח הלאומי, עם הסבר וקישור למקור' },
      { to: '/compare', label: 'השוואה לכלים אחרים', description: 'Formy בהשוואה ל-Google Forms, ל-Jotform ועוד' },
      { to: '/tools', label: 'כלים ומחשבונים חינם', description: 'מחשבוני שכר ומס, חתימה וחותמת להורדה' },
    ]),
  }),
  Object.freeze({
    id: 'resources',
    title: 'משאבים',
    links: Object.freeze([
      { to: '/help', label: 'מרכז העזרה', description: 'איך עושים פעולה ב-Formy, שלב אחר שלב' },
      { to: '/guides', label: 'מדריכי תהליך', description: 'תהליך עסקי שלם, מהטופס הראשון ועד הסוף' },
      { to: '/videos', label: 'סרטוני הדרכה', description: 'הדגמות קצרות בעברית, עם כתוביות' },
      { to: '/blog', label: 'בלוג', description: 'מדריכים לטפסים, לחתימות ולמיסים' },
      { to: '/developers', label: 'תיעוד למפתחים', description: 'ה-API, ה-Webhooks, ההטמעה וה-MCP, באנגלית' },
      { to: '/about', label: 'אודות ועובדות', description: 'מחירים, אחסון המידע, סוג החתימה ויצירת קשר' },
    ]),
  }),
])

export const SITE_NAV_LINKS = Object.freeze(SITE_NAV_GROUPS.flatMap((group) => group.links))
