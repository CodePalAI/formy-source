/**
 * Hebrew SEO, H1 and link copy for the published integration guides.
 *
 * Map keyed by integration slug. Each entry provides:
 *   - h1:          the visible <h1> shown above the article body. Kept
 *                  short and benefit-driven.
 *   - meta_title:  ≤55 chars Hebrew. The page composes ` - Formy` in
 *                  app.vue's titleTemplate, so 55 + 9 = 64 max. We aim
 *                  for ≤55 to leave Google headroom in mobile SERPs.
 *   - description: ≤155 chars Hebrew. Single sentence answering "what
 *                  will I be able to do after reading this?" in the
 *                  language the user searched in.
 *   - card_title:  the guide's short name: the label of its link on
 *                  `/integrations` ("מדריך הגדרה: <card_title>") and in the
 *                  HTML sitemap. The guide page itself never shows it, so the
 *                  sitemap does not date the guide by it.
 *   - unlisted:    optional. The article renders, but `noindex, follow`,
 *                  with no link from `/integrations` and no sitemap entry.
 *                  Keep it out of `INTEGRATION_CATALOG` and
 *                  `PUBLISHED_INTEGRATION_SLUGS` while it is set.
 *   - schema:      optional TechArticle extras (`datePublished`,
 *                  `dateModified`, `about`, `mentions`) for the article route.
 *   - og_card:     optional branded share card id from
 *                  `data/seo/og-card-definitions.js`.
 *
 * Every published guide is bundled with the app: `PUBLISHED_INTEGRATION_SLUGS`
 * (lib/seo/indexability-contract.js), `INTEGRATION_CATALOG`
 * (lib/integrations/catalog.js), this map and the article components in
 * `client/pages/integrations/[slug].vue` must list the same slugs. An
 * `unlisted` guide has its entry here and its article component, and is in
 * neither list until it is listed.
 */

export default {
  'how-to-add-a-payment-field-and-start-accepting-payments-with-stripe': {
    h1: 'אינטגרציית Stripe — זמינות וזכאות לתשלום בטופס',
    meta_title: 'Stripe לטפסי Formy — זכאות העסק ומגבלות החיבור',
    description: 'גבייה בתוך הטופס אינה זמינה כעת באתר. אפשר לקשר לעמוד התשלום של העסק מהודעת התודה, בכל המסלולים. המדריך מסביר מה חיבור Stripe ידרוש ואילו עסקים זכאים.',
    card_title: 'Stripe: בדיקת זמינות וזכאות',
  },
  'how-to-connect-your-form-with-zapier': {
    h1: 'חיבור טופס Formy ל-Zapier דרך Webhook',
    meta_title: 'חיבור Formy ל-Zapier דרך Webhook — מדריך הגדרה',
    description: 'ל-Formy אין אפליקציה ב-Zapier: מחברים טופס דרך Webhook ל-Catch Hook של Webhooks by Zapier. שלבי הגדרה, מיפוי שדות, ניסיונות חוזרים ובדיקה ביעד.',
    card_title: 'Zapier דרך Webhook',
  },
  'how-to-connect-your-form-with-make': {
    h1: 'אינטגרציית Make לטפסי Formy',
    meta_title: 'אינטגרציית Make לטפסי Formy — אוטומציה בלי קוד',
    description: 'חברו טופס Formy ל-Make עם כתובת Webhook אחת: שליחה מיידית של כל תגובה, מיפוי שדות יציב, והמשך תהליך ל-CRM, לגיליון או למודל שפה.',
    card_title: 'אוטומציות עם Make',
  },
  // Written in this repo; Formy has no native monday.com app, so the route is
  // the Make card plus a downloadable Make blueprint.
  'how-to-connect-your-form-with-monday': {
    // No-break spaces keep "פריט חדש לכל תגובה" on one line, so the heading
    // breaks at the colon.
    h1: 'חיבור טופס ל-monday.com: פריט\u00A0חדש\u00A0לכל\u00A0תגובה',
    meta_title: 'חיבור טופס ל-monday.com דרך Make, כולל PDF חתום',
    description: 'מחברים טופס Formy ל-monday.com דרך Make: כל תגובה, גם טופס עם חתימה, יוצרת פריט בלוח עם קישור ל-PDF. כולל תרחיש מוכן לייבוא ומדריך בעברית.',
    card_title: 'monday.com דרך Make',
    og_card: 'monday-integration',
    schema: {
      datePublished: '2026-10-15',
      dateModified: '2026-10-16',
      about: [
        {
          '@type': 'Brand',
          name: 'monday.com',
          url: 'https://monday.com',
          sameAs: [
            'https://en.wikipedia.org/wiki/Monday.com',
            'https://www.wikidata.org/wiki/Q65073369',
          ],
        },
      ],
      mentions: [
        { '@type': 'Brand', name: 'Make', url: 'https://www.make.com' },
      ],
    },
  },
  'how-to-enable-discord-notifications-for-your-form': {
    h1: 'התראות Discord לטפסי Formy',
    meta_title: 'התראות Discord לטפסי Formy — לערוץ שבחרתם',
    description: 'קבלו התראה ב-Discord בכל פעם שמתקבלת תגובה חדשה לטופס Formy. מדריך מהיר עם Webhook, בחירת ערוץ ופירמוט הודעה — בלי קוד. זמין ממסלול Basic.',
    card_title: 'התראות Discord',
  },
  'how-to-enable-slack-notifications-on-your-form': {
    h1: 'התראות Slack לטפסי Formy',
    meta_title: 'התראות Slack לטפסי Formy — לערוץ הצוות שלכם',
    description: 'קבלו התראה ב-Slack בכל פעם שמתקבלת תגובה חדשה לטופס Formy. מדריך הגדרה מהיר עם בחירת סביבת עבודה, ערוץ ופורמט הודעה — בלי קוד. זמין ממסלול Basic.',
    card_title: 'התראות Slack',
  },
  'how-to-integrate-google-sheets-with-your-form': {
    h1: 'אינטגרציית Google Sheets לטפסי Formy',
    meta_title: 'Google Sheets לטפסי Formy — חיבור ובדיקת מסירה',
    description: 'חיבור Google Sheets ב-Free לגיליון חדש או לגיליון שבחרתם בבורר Google. המסירה מתבצעת בתור משימות ועלולה להיכשל; בדקו שתי פניות ונהלו את ההמשך ידנית.',
    card_title: 'חיבור ל-Google Sheets',
  },
  'how-to-receive-form-submissions-in-telegram': {
    h1: 'קבלת תגובות לטופס Formy ב-Telegram',
    meta_title: 'התראות Telegram לטפסי Formy — חשבון מחובר',
    description: 'חברו חשבון Telegram דרך הבוט של Formy וקבלו כל תגובה חדשה לטופס. מדריך עם בחירת החשבון, שמירה ובדיקת ההתראה. זמין ממסלול Basic.',
    card_title: 'התראות Telegram',
  },
  'how-to-send-an-email-submission-confirmation-to-form-respondents': {
    h1: 'שליחת אישור באימייל למשיבים לטופס Formy',
    meta_title: 'אישורי אימייל למשיבים בטופס Formy — מדריך הגדרה',
    description: 'איך שולחים למי שמילא טופס Formy אישור באימייל עם עותק התשובות: הפעלה בשדה האימייל או בהתראת אימייל, נושא, תוכן ושולח. זמין ממסלול Lite.',
    card_title: 'אישורי אימייל',
  },
  'how-to-trigger-a-webhook-on-a-new-form-submission': {
    h1: 'הפעלת Webhook כשמתקבלת תגובה חדשה בטופס Formy',
    meta_title: 'Webhook לטפסי Formy — שליחת תגובות בזמן אמת',
    description: 'חברו טפסי Formy לכל מערכת עם Webhook: שליחת נתוני תגובה בזמן אמת לכתובת היעד שלכם, תנאי הפעלה ובדיקות — בלי קוד.',
    card_title: 'Webhook מותאם',
  },
}
