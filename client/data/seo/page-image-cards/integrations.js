// Share cards of the integrations pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules.
export default {
  '/integrations': {
    kicker: 'אינטגרציות',
    headline: 'מה מתחבר לטופס, איך ובאיזה מסלול',
    visual: {
      shot: '/img/product/integrations-tab-he.jpg',
      alt: 'לשונית האינטגרציות של טופס, עם ארבע אינטגרציות פעילות והתראת אימייל בראש הרשימה',
      crop: [860, 20, 740, 392],
    },
  },
  '/integrations/how-to-add-a-payment-field-and-start-accepting-payments-with-stripe': {
    kicker: 'אינטגרציות',
    headline: 'חיבור Stripe: זמינות וזכאות לתשלום בטופס',
    sub: 'גבייה בתוך הטופס אינה זמינה כעת; המדריך מתאר את החיבור ואת תנאי הזכאות',
  },
  '/integrations/how-to-connect-your-form-with-make': {
    kicker: 'אינטגרציות',
    headline: 'חיבור טפסי Formy ל-Make',
    sub: 'מדביקים ב-Formy כתובת Webhook מ-Make, וכל תגובה חדשה נשלחת לתרחיש',
  },
  '/integrations/how-to-connect-your-form-with-monday': {
    kicker: 'אינטגרציות',
    headline: 'חיבור טופס ל-monday.com: פריט חדש לכל תגובה',
    sub: 'דרך Make: כל תגובה, גם בטופס עם חתימה, נכנסת כפריט עם קישור ל-PDF',
  },
  '/integrations/how-to-connect-your-form-with-zapier': {
    kicker: 'אינטגרציות',
    headline: 'חיבור טופס Formy ל-Zapier דרך Webhook',
    sub: 'ל-Formy אין אפליקציה ב-Zapier: מחברים ל-Catch Hook ובודקים ביעד',
  },
  '/integrations/how-to-enable-discord-notifications-for-your-form': {
    kicker: 'אינטגרציות',
    headline: 'התראות Discord לטפסי Formy',
    sub: 'הודעה בערוץ Discord בכל פעם שמתקבלת תגובה חדשה לטופס',
  },
  '/integrations/how-to-enable-slack-notifications-on-your-form': {
    kicker: 'אינטגרציות',
    headline: 'התראות Slack לטפסי Formy',
    sub: 'בוחרים סביבת עבודה וערוץ, ומקבלים הודעה על כל תגובה חדשה',
  },
  '/integrations/how-to-integrate-google-sheets-with-your-form': {
    kicker: 'אינטגרציות',
    headline: 'חיבור Google Sheets לטפסי Formy',
    sub: 'שולחים תגובות לגיליון חדש או לגיליון שבחרתם, ובודקים שהן מגיעות',
  },
  '/integrations/how-to-receive-form-submissions-in-telegram': {
    kicker: 'אינטגרציות',
    headline: 'קבלת תגובות לטופס ב-Telegram',
    sub: 'מחברים חשבון Telegram דרך הבוט של Formy ומקבלים כל תגובה חדשה',
  },
  '/integrations/how-to-send-an-email-submission-confirmation-to-form-respondents': {
    kicker: 'אינטגרציות',
    headline: 'אישור באימייל למי שמילא את הטופס',
    sub: 'עותק של התשובות לכתובת שהמשיב הזין בטופס, בנושא ובנוסח שלכם',
  },
  '/integrations/how-to-trigger-a-webhook-on-a-new-form-submission': {
    kicker: 'אינטגרציות',
    headline: 'הפעלת Webhook כשמתקבלת תגובה חדשה',
    sub: 'כל תגובה נשלחת לכתובת שלכם, ואפשר להגביל את השליחה לפי תנאים',
  },
}
