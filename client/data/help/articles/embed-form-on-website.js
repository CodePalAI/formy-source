/**
 * /help/embed-form-on-website: putting a Formy form inside a page of your
 * own site, inline or as a popup.
 *
 * Sources: pages/forms/[slug]/show/share.vue (the embed section, shown only
 * after publishing), EmbedCode.vue (with the SDK bridge on in production, the
 * snippet is an iframe plus /widgets/formy-sdk.min.js; a focused form gets a
 * fixed 700px height), EmbedFormAsPopupModal.vue (popup options; refused for
 * focused forms), public/widgets/formy-sdk.js (auto-discovery, auto-resize,
 * events, setField, campaign parameters from the host page),
 * FormAnalyticsScript.vue (no owner tracking inside an iframe) and the
 * manifest entry embed-form. Live flag upstream_v2.sdk_bridge: true on
 * 2026-10-17. The barcode field's camera inside an embed: SEO #17's check of
 * 2026-10-17 (data/seo/barcode-scanner-field.js EMBED_NOTE; the snippets'
 * iframes carry no `allow`). Checked 2026-10-17.
 */

export default {
  intro: [
    'ב-Formy מטמיעים טופס באתר שלכם בהעתקת קוד אחד מלשונית השיתוף. הטופס מופיע בתוך העמוד, והגובה שלו מתאים את עצמו לתוכן, כך שאין פס גלילה פנימי. אפשר גם להציג אותו כחלון קופץ שנפתח מכפתור בפינת העמוד.',
    'הטמעה זמינה בכל המסלולים, כולל Free, ועובדת בכל אתר שמאפשר להדביק קוד HTML, בלי תוסף.',
  ],
  before: [
    'הטופס מפורסם. בטופס שהוא עדיין טיוטה, חלק ההטמעה לא מופיע.',
    'באתר שלכם יש מקום שמקבל קוד HTML: רכיב או בלוק של HTML בבונה האתר, או גישה לקוד העמוד.',
    'כדאי להחליט מראש בין טופס בתוך העמוד לבין חלון קופץ. חלון קופץ לא זמין לטופס בסגנון [[editor.presentation.focused_label]], שמציג שאלה אחת בכל פעם.',
  ],
  steps: [
    {
      title: 'פותחים את לשונית השיתוף',
      text: 'בעמוד הטופס עוברים ללשונית [[forms.show.nav.share]] וגוללים לחלק [[ui:share.embed_heading]].',
    },
    {
      title: 'מעתיקים את הקוד',
      figure: 'embedSection',
      text: 'לוחצים [[copy_content.copy_code]]. הקוד כולל את הטופס עצמו (`iframe`) וסקריפט קטן של Formy שמתאים את הגובה.',
    },
    {
      title: 'מדביקים באתר',
      text: 'באתר מוסיפים רכיב HTML במקום שבו הטופס צריך להופיע, ומדביקים את הקוד כמו שהוא. שומרים ומפרסמים את העמוד באתר.',
      note: 'כדאי לא לשנות את הקוד. הסקריפט מזהה את הטופס לפי הכתובת שבו.',
    },
    {
      title: 'רוצים חלון קופץ? משתמשים בכפתור הפופאפ',
      figure: 'embedPopupOptions',
      text: 'באותו חלק לוחצים [[ui:share.embed_popup]]. בחלון שנפתח רואים דמו חי, ותחת [[ui:share.embed_popup_customize]] בוחרים צבע, אימוג׳י, צד (למטה מימין או משמאל) ורוחב מרבי לטופס, 500 פיקסלים כברירת מחדל. מעתיקים את הקוד ומדביקים אותו בחלק `<head>` של האתר.',
    },
    {
      title: 'בודקים בעמוד החי',
      text: 'פותחים את העמוד באתר, ממלאים את הטופס עד הסוף ובודקים שהתגובה מופיעה בלשונית [[forms.show.nav.submissions]] של הטופס ב-Formy.',
    },
  ],
  check: [
    'הטופס מוצג ברוחב מלא של האזור שבו הדבקתם אותו, והגובה גדל וקטן עם התוכן, גם במעבר בין עמודים בטופס.',
    'פרמטרים של קמפיין בכתובת של העמוד באתר שלכם, כמו `utm_source` או `gclid`, נשמרים עם התגובה, גם כשהטופס מוטמע.',
    'בהטמעה בתוך העמוד, מי שמנהל את האתר יכול להאזין לאירועים של הטופס בקוד, למשל `formy.on(\'submit\', …)` אחרי שליחה מוצלחת, ולמלא שדה בעזרת `setField`. קוד החלון הקופץ לא כולל את הסקריפט הזה.',
  ],
  problems: [
    {
      problem: 'בלשונית השיתוף אין חלק הטמעה',
      fix: 'הטופס עדיין טיוטה. פרסמו אותו.',
    },
    {
      problem: 'לחיצה על [[ui:share.embed_popup]] מציגה אזהרה ולא פותחת חלון',
      fix: 'הטופס בסגנון [[editor.presentation.focused_label]]. חלון קופץ לא נתמך בסגנון הזה. הטמיעו אותו בתוך העמוד, או החליפו את סגנון הטופס ל[[editor.presentation.classic_label]].',
    },
    {
      problem: 'הטופס בעמוד נחתך או מופיע עם פס גלילה',
      fix: 'כנראה הודבק רק חלק מהקוד, בלי הסקריפט שאחרי ה-iframe, או שבונה האתר מסיר סקריפטים. העתיקו שוב את כל הקוד, ובדקו שבונה האתר משאיר את תגית ה-`script`.',
    },
    {
      problem: 'הפיקסל או Google Analytics של הטופס לא מדווחים מהעמוד באתר',
      fix: 'כלי מדידה שחיברתם לטופס ב-Formy לא נטען בתוך הטמעה, בכוונה. מדדו את העמוד באתר בכלים של האתר, או השתמשו באירוע `submit` של הסקריפט. הפרטים ב[מדריך לפיקסל ול-GA4](/help/add-meta-pixel-or-ga4).',
    },
    {
      problem: 'בטופס מוטמע, שדה [[block.barcode]] לא פותח את המצלמה',
      fix: 'קודי ההטמעה של Formy, גם בתוך העמוד וגם בחלון קופץ, לא מבקשים מהדפדפן גישה למצלמה בשביל הטופס. לכן אחרי [[forms.barcodeInput.clickToOpenCamera]] מופיע [[forms.cameraUpload.allowCameraPermission]], ושום ברקוד לא נקרא. בטופס עם [סריקת ברקוד](/features/barcode-scanner-field) שולחים את קישור הטופס עצמו, בהודעה או בקוד QR.',
    },
    {
      problem: 'אחרי שינוי הכתובת של הטופס, ההטמעה הפסיקה לעבוד',
      fix: 'הקוד מכיל את כתובת הטופס. אחרי [[ui:share.regenerate_link]] העתיקו את הקוד מחדש והחליפו אותו באתר.',
    },
  ],
  limits: {
    caption: 'הטמעת טופס לפי מסלול',
    headers: ['מה', 'זמינות'],
    rows: [
      ['טופס בתוך העמוד', 'כל המסלולים, כולל Free'],
      ['חלון קופץ', 'כל המסלולים, בטופס בסגנון [[editor.presentation.classic_label]] בלבד'],
      ['כלי מדידה של הטופס בתוך ההטמעה', 'לא נטען, בכל המסלולים'],
      ['שדה [[block.barcode]] בתוך ההטמעה', 'המצלמה לא נפתחת, בכל המסלולים'],
    ],
  },
  cannot: [
    'להפעיל בתוך הטמעה את הפיקסל, GA4 או GTM שהגדרתם לטופס ב-Formy.',
    'להציג חלון קופץ לטופס בסגנון [[editor.presentation.focused_label]].',
    'להטמיע טופס שעדיין טיוטה.',
    'לסרוק ברקוד במצלמה בתוך טופס מוטמע. לסריקה שולחים את קישור הטופס עצמו.',
  ],
  related: [
    { to: '/help/personal-prefilled-link', label: 'איך שולחים קישור אישי עם מילוי מראש' },
    { to: '/help/add-meta-pixel-or-ga4', label: 'איך מוסיפים פיקסל של מטא או Google Analytics לטופס' },
    { to: '/help/form-password-and-closing-date', label: 'איך מגדירים לטופס סיסמה ותאריך סגירה' },
    { to: '/help/set-up-brand-and-letterhead', label: 'איך מגדירים מיתוג ונייר מכתבים לכל הטפסים' },
  ],
}
