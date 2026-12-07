// Share cards of the changelog pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules.
export default {
  '/changelog': {
    kicker: 'מה חדש ב-Formy',
    headline: 'יומן השינויים במוצר',
    sub: 'יכולות חדשות, שיפורים ותיקונים מאוגוסט 2026, עם היום שבו עלו לאוויר',
  },
  '/changelog/2026-08': {
    kicker: 'מה חדש ב-Formy',
    headline: 'העדכונים באוגוסט 2026',
    visual: {
      shot: '/img/product/signing-round-settings-he.jpg',
      alt: 'הגדרות סבב החתימות של טופס: המתג מופעל, וסדר הסבב מתחיל במשיב הטופס',
      crop: [225, 30, 955, 595],
    },
  },
  '/changelog/2026-09': {
    kicker: 'מה חדש ב-Formy',
    headline: 'העדכונים בספטמבר 2026',
    visual: {
      shot: '/img/product/original-pdf-respondent-phone-he.jpg',
      alt: 'הסכם מתן שירותים לדוגמה שמוצג בתוך טופס, וקישור להורדת ה-PDF המקורי',
      crop: [30, 90, 720, 480],
    },
  },
  '/changelog/2026-10': {
    kicker: 'מה חדש ב-Formy',
    headline: 'העדכונים באוקטובר 2026',
    visual: {
      shot: '/img/product/ai-assistants-consent-choice-he.jpg',
      alt: 'השאלה "מה עוזר AI לדוגמה יוכל לראות", כשנבחר "את הטפסים בלבד", בלי התגובות שהתקבלו',
      crop: [446, 330, 420, 230],
    },
  },
  '/changelog/2026-11': {
    kicker: 'מה חדש ב-Formy',
    headline: 'העדכונים בנובמבר 2026',
    visual: {
      shot: '/img/product/help-letterhead-he.jpg',
      alt: 'הגדרות נייר המכתבים ל-PDF: "כותרת ותחתית", שם הארגון "המאפייה של נועה" ושורת פרטי קשר',
      crop: [380, 95, 640, 530],
    },
  },
}
