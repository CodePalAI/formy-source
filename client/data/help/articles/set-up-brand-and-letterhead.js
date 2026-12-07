/**
 * /help/set-up-brand-and-letterhead: one brand for every form in a workspace
 * (logo, accent colour, font, page background and the PDF letterhead), a
 * form's own choice, and the way back to the brand.
 *
 * Sources: client/components/workspaces/settings/Brand.vue,
 * client/components/open/forms/components/form-components/FormCustomization.vue
 * and design/BrandSourceLabel.vue, client/lib/forms/workspace-brand.js,
 * letterhead.js, page-background.js and form-typography.js,
 * api/app/Service/Forms/FormBrand.php, the manifest entries pdf-letterhead,
 * workspace-brand, page-background and form-fonts, and api/config/plans.php
 * (remove_branding from Lite; PlanPolicy::TRIAL_WITHHELD_FEATURES leaves it
 * in the trial). Checked 2026-11-10.
 */

export default {
  intro: [
    'מיתוג הארגון ב-Formy הוא חמש הגדרות שקובעים פעם אחת לכל סביבת העבודה: לוגו, צבע מודגש, גופן, רקע לעמוד ונייר מכתבים ל-PDF. כל טופס בסביבת העבודה משתמש בהן כל עוד לא שיניתם בו את אותה הגדרה, וטופס חדש, גם מתבנית, מתחיל בהן.',
    'נייר המכתבים מודפס בכל עמוד של קובץ ה-PDF של התגובה, כולל העותק החתום ועמוד תיעוד החתימה. מיתוג הארגון ונייר המכתבים כלולים ממסלול Lite, גם בתקופת הניסיון. רקע לעמוד וגופן לטופס אחד זמינים בכל המסלולים, כולל Free.',
  ],
  before: [
    'רק מנהלים של סביבת העבודה עורכים את המיתוג. חברים אחרים רואים אותו ולא יכולים לשנות.',
    'הכינו לוגו, רצוי PNG עם רקע שקוף. לנייר מכתבים מוכן: PDF של עמוד אחד, PNG או JPG, בגודל עמוד A4 מלא או רק פס הכותרת.',
    'במסלול Free הלשונית [[brand.workspace.tab]] מציעה שדרוג. רקע וגופן לטופס אחד מגדירים בכל מסלול, בלשונית [[editor.tabs.design]] של הטופס.',
  ],
  steps: [
    {
      title: 'פותחים את מיתוג הארגון',
      text: 'בסרגל הצד לוחצים על שם סביבת העבודה, בוחרים [[dashboard.workspace.settings]] ועוברים ללשונית [[brand.workspace.tab]].',
      note: 'אפשר להגיע לשם גם מעורך הטופס: בראש הלשונית [[editor.tabs.design]], בכרטיס של מיתוג הארגון, לוחצים [[brand.editor.card_edit]], או [[brand.editor.card_set_up]] כשעוד אין מיתוג.',
    },
    {
      title: 'בוחרים לוגו, צבע וגופן',
      text: 'בשדה [[brand.workspace.logo]] מעלים את הלוגו, ב[[brand.workspace.color]] בוחרים את צבע המותג או מקלידים את הקוד שלו, למשל 1E3A8A, וב[[brand.workspace.font]] בוחרים אחד מעשרה גופנים עם עברית מלאה. כל גופן מוצג בבורר בעברית, והוא משמש גם בקובץ ה-PDF.',
      figure: 'brandWorkspace',
    },
    {
      title: 'בוחרים רקע לעמוד',
      text: 'ב[[brand.workspace.background]] בוחרים [[brand.background.type_color]], [[brand.background.type_gradient]] או [[brand.background.type_image]]. השאלות תמיד מוצגות על משטח אחיד, ו-Formy בודקת שהוא בולט מהרקע. בתמונה גוררים את [[brand.background.focal_point]] אל מה שחשוב בה, כדי שיישאר בתמונה בכל גודל מסך.',
      note: 'תמונה עמוסה נרגעת עם [[brand.background.overlay]]. בטלפון נטענת גרסה קלה של התמונה.',
    },
    {
      title: 'מגדירים נייר מכתבים',
      text: 'ב[[brand.workspace.letterhead]] בוחרים [[brand.letterhead.mode_composed]] וממלאים [[brand.letterhead.composed_name]] ו[[brand.letterhead.composed_contact]], או בוחרים [[brand.letterhead.mode_artwork]] ומעלים את הקובץ של הארגון. בקובץ מוכן Formy מודדת לבד כמה מקום להשאיר לתוכן, ואפשר לשנות את זה ב[[brand.letterhead.margins_title]].',
      note: 'כשעורכים את הנייר, התצוגה המקדימה עוברת ל[[brand.workspace.preview_pdf]] ומציגה עמוד ראשון ועמוד המשך כפי שיודפסו, מאותו מנוע שמפיק את קובצי ה-PDF. [[brand.letterhead.preview_open_large]] מציגה אותם בגדול.',
      figure: 'brandLetterhead',
    },
    {
      title: 'שומרים',
      text: 'לוחצים [[brand.workspace.save]]. המיתוג חל מיד על כל הטפסים בסביבת העבודה, גם על טפסים שכבר פורסמו, בכל הגדרה שהטופס לא שינה בעצמו.',
    },
    {
      title: 'כשטופס צריך משהו אחר',
      text: 'בלשונית [[editor.tabs.design]] של הטופס, ליד כל הגדרה שמגיעה מהמיתוג כתוב [[brand.source.workspace]]. משנים אותה בטופס, והשינוי חל רק עליו. כדי לחזור, לוחצים [[brand.source.follow]] ליד אותה הגדרה, או [[brand.editor.card_follow_all]] בכרטיס שבראש הלשונית כדי להחזיר את כל ההגדרות בבת אחת.',
    },
  ],
  check: [
    'פתחו טופס מסביבת העבודה בקישור הציבורי שלו, בטלפון ובמחשב. הלוגו, הצבע, הגופן והרקע צריכים להופיע.',
    'שלחו תגובת בדיקה ופתחו את קובץ ה-PDF שלה. נייר המכתבים צריך להופיע בכל עמוד, והתוכן לא נוגע בכותרת או בתחתית.',
    'בטופס עם חתימה, בדקו גם את עמוד תיעוד החתימה בסוף הקובץ. גם הוא מודפס על הנייר.',
  ],
  sections: [
    {
      title: 'נייר מכתבים לטופס אחד',
      paragraphs: [
        'אפשר לתת לטופס נייר משלו גם בלי מיתוג לכל הטפסים: בלשונית [[editor.tabs.design]], בקבוצה [[brand.letterhead.title]]. אם הנייר מתאים לכל הארגון, מנהל לוחץ [[brand.editor.letterhead_everywhere_cta]], והנייר נשמר במיתוג הארגון לכל טופס שאין לו נייר משלו.',
        'בטופס שיש לו רקע לעמוד אפשר להדליק [[brand.background.pdf_paper]]: דפי ה-PDF מקבלים גוון בהיר של הרקע. תמונה לא מודפסת, רק הגוון שלה, וכשיש נייר מכתבים, הנייר הוא הרקע של ה-PDF.',
      ],
    },
    {
      title: 'עשרת הגופנים',
      table: {
        caption: 'הגופנים שאפשר לבחור, לפי סגנון',
        headers: ['סגנון', 'גופנים'],
        rows: [
          ['בלי תגים', 'Rubik (ברירת המחדל), Heebo, Assistant, Noto Sans Hebrew, IBM Plex Sans Hebrew, Miriam Libre'],
          ['עם תגים', 'Frank Ruhl Libre, David Libre, Noto Serif Hebrew'],
          ['מעוגל', 'Fredoka'],
        ],
      },
      notes: [
        'את הגופן של טופס אחד בוחרים בלשונית [[editor.tabs.design]], בקבוצה [[editor.form_settings.customization.text_section]], ב[[editor.form_settings.customization.font]]. אפשר גם לבקש מ[[editor.ai_chat.button]] למשל "תחליף לגופן עם תגים".',
      ],
    },
  ],
  problems: [
    {
      problem: 'הלשונית [[brand.workspace.tab]] פתוחה, אבל אי אפשר לשנות בה כלום',
      fix: 'רק מנהלים של סביבת העבודה עורכים את המיתוג. בקשו ממנהל לשנות אותו, או לתת לכם הרשאת מנהל.',
    },
    {
      problem: 'שיניתי את המיתוג, וטופס אחד לא השתנה',
      fix: 'ההגדרה שונתה בטופס הזה, ולכן הוא שומר על הבחירה שלו. בלשונית [[editor.tabs.design]] של הטופס לוחצים [[brand.source.follow]] ליד ההגדרה, או [[brand.editor.card_follow_all]] כדי להחזיר את כל ההגדרות שלו למיתוג.',
    },
    {
      problem: 'התוכן ב-PDF נוגע בנייר המכתבים',
      fix: 'ב[[brand.letterhead.margins_title]] מגדילים את המרווח למעלה, למטה או בצדדים, ובודקים שוב בתצוגה המקדימה.',
    },
    {
      problem: 'הרקע לא מופיע בטופס',
      fix: 'בטופס מוגדר [[editor.form_settings.customization.transparent_background]] ב[[editor.form_settings.customization.advanced_options]], כדי שישתלב באתר שבו הוא מוטמע. ובתצוגת שאלה אחת בכל פעם, תמונה שהעליתם לשדה [[editor.form_settings.customization.cover_background]] בקבוצה [[editor.form_settings.customization.branding]] מוצגת במקום רקע העמוד.',
    },
    {
      problem: 'שיניתי את נייר המכתבים, ועותק חתום מלפני השינוי נשאר כמו שהיה',
      fix: 'כך זה אמור לעבוד: עותק חתום נשאר בעיצוב שבו נחתם, כולל נייר המכתבים, כדי שהמסמך יישאר בדיוק כמו שהחותמים ראו אותו. תגובות חדשות יוצאות בעיצוב החדש.',
    },
    {
      problem: 'העליתי PDF של כמה עמודים',
      fix: 'Formy משתמשת בעמוד הראשון שלו. אם הנייר נמצא בעמוד אחר, שמרו אותו כקובץ של עמוד אחד והעלו שוב. קובץ מוגן בסיסמה אי אפשר לקרוא.',
    },
    {
      problem: 'אחרי מעבר למסלול Free, נייר המכתבים כבר לא מודפס',
      fix: 'ההגדרות נשמרות, אבל ב-Free הטפסים חוזרים לעיצוב שלהם וה-PDF מודפס בלי הנייר. בעורך מופיע [[brand.letterhead.dormant_title]], ואחרי שדרוג הכול חוזר מיד.',
    },
  ],
  limits: {
    caption: 'מיתוג ונייר מכתבים לפי מסלול',
    headers: ['מה', 'מסלול'],
    rows: [
      ['לוגו, צבע, גופן ורקע לעמוד בטופס אחד', 'כל המסלולים, כולל Free'],
      ['גוון תואם לרקע בדפי ה-PDF', 'כל המסלולים, כולל Free'],
      ['נייר מכתבים ל-PDF', 'מ-Lite, גם בתקופת הניסיון'],
      ['מיתוג ארגוני לכל הטפסים', 'מ-Lite, גם בתקופת הניסיון. עורכים אותו מנהלים של סביבת העבודה'],
    ],
  },
  limitNotes: [
    'כל סביבת עבודה מקבלת מיתוג משלה. סוכנות שעובדת עם כמה לקוחות מגדירה מיתוג נפרד בסביבת העבודה של כל לקוח. כמה סביבות עבודה בחשבון אחד זמינות ממסלול Pro.',
  ],
  cannot: [
    'להעלות גופן משלכם. בוחרים מתוך עשרת הגופנים.',
    'להדפיס נייר מכתבים של כמה עמודים, למשל עמוד ראשון שונה מהשאר: אותו נייר חוזר בכל עמוד.',
    'לשים את נייר המכתבים על המיילים. הוא חל על קובצי ה-PDF בלבד.',
    'לבקש מעוזר ה-AI להעלות או לבנות נייר מכתבים. העוזר מחליף גופן ומדליק גוון תואם ב-PDF; את הנייר מגדירים בעורך.',
  ],
  related: [
    { to: '/help/embed-form-on-website', label: 'איך מטמיעים טופס באתר' },
    { to: '/help/ai-assistant-edit-form', label: 'איך משתמשים בעוזר ה-AI כדי לערוך טופס' },
    { to: '/help/signing-round-signer-order', label: 'איך מגדירים סבב חתימות עם סדר חותמים' },
    { to: '/features/pdf-export', label: 'ייצוא PDF בעברית' },
  ],
}
