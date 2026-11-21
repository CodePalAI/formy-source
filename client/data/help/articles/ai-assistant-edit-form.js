/**
 * /help/ai-assistant-edit-form: changing an existing form by chatting with
 * the AI assistant in the editor, with files, tagged blocks, confirmations,
 * undo and locked blocks.
 *
 * Sources: client/data/seo/ai-form-assistant.js (labels pinned by its page
 * test; LIMITS from AiRequestLimits, AiAttachmentTypes, FormChat* classes and
 * routes/api.php), AiFormChatModal.vue, the manifest entries ai-block-lock,
 * ai-tag-fields, ai-chat-upload-document, ai-approval, ai-prefill-link,
 * ai-signing-round, ai-connect-integration and ai-form-lifecycle, and
 * api/config/plans.php (ai_generation on every plan;
 * ai_generations_per_month, ai_attachments_per_request). The assistant writes
 * Hebrew only, and responses are never sent to the AI provider (SEO #20).
 * Undo: AiFormChatModal.vue `rollback` (restores the form as it was before the
 * turn and stops when other edits came after it; a signing round or a
 * connection is saved on its own and stays), and FormVersionController, which
 * gates version history on the `analytics` plan feature. Checked 2026-10-17.
 */

import { lowestPlanName, planRows } from '../../../lib/help/plans.js'

// FormVersionController lets a workspace restore a version only with the
// `analytics` plan feature.
const versionHistoryPlan = lowestPlanName('analytics')

export default {
  intro: [
    'ב-Formy עוזר ה-AI שבעורך משנה טופס קיים לפי מה שכותבים לו: מוסיף ומסדר שדות, מנסח מחדש, מוסיף לוגיקה ושדות מחושבים, מכין סבב חתימות או קישורים אישיים, ומחבר את הטופס לשירותים. כל שינוי מופיע מיד בעורך, ואפשר לבטל אותו.',
    'העוזר זמין בכל המסלולים, כולל Free, ונספר במכסת בקשות ה-AI החודשית של המסלול. אפשר לכתוב לו בעברית או באנגלית, והוא כותב את הטופס בעברית.',
  ],
  before: [
    'פותחים את הטופס בעורך. העוזר עובד על הטופס הזה בלבד.',
    'חלקים שאסור לשנות, כמו תנאי שירות או הצהרת חתימה, כדאי לנעול לפני שמבקשים שינויים (שלב 6).',
    'התשובות שהגיעו לטופס לא נשלחות לספק ה-AI. העוזר רואה את מבנה הטופס, לא את התגובות.',
  ],
  steps: [
    {
      title: 'פותחים את העוזר',
      text: 'בעורך לוחצים [[editor.ai_chat.button]]. נפתח החלון [[editor.ai_chat.title]].',
    },
    {
      title: 'כותבים מה לשנות',
      text: 'בשדה [[editor.ai_chat.prompt_label]] כותבים את הבקשה כמו שהייתם אומרים אותה, למשל "הוסיפו שדה טלפון חובה אחרי השם, ושדה עיר עם רשימת בחירה". Enter שולח, Shift+Enter פותח שורה חדשה.',
      note: 'כדי לכוון לשדה מסוים, מקלידים @ ובוחרים אותו מהרשימה.',
    },
    {
      title: 'מצרפים מסמך, אם יש',
      text: 'לוחצים [[editor.ai_chat.document.attach]], גוררים קובץ לחלון או מדביקים צילום מסך. העוזר קורא את הקובץ כחלק מההודעה, למשל כדי להוסיף לטופס את השדות של טופס נייר.',
    },
    {
      title: 'קוראים מה השתנה',
      text: 'מתחת לתשובה מופיעה שורת סיכום, למשל [[editor.ai_chat.outcomes.changed]] או [[editor.ai_chat.outcomes.partial]], ומה לא שונה ולמה. השינויים עצמם כבר מופיעים בעורך.',
    },
    {
      title: 'מאשרים פעולות שדורשות אישור',
      text: 'מחיקה של בלוקים, פרסום או סגירה של הטופס, שמירת סבב חתימות וחיבור לשירות לא קורים לבד. העוזר מציג כרטיס, ולוחצים [[editor.ai_chat.confirm.accept]], [[editor.ai_chat.requests.confirm_lifecycle]], [[editor.ai_chat.requests.confirm_publish]], [[editor.ai_chat.signing_round.confirm]] או [[editor.ai_chat.requests.confirm_connection]] לפי הכרטיס. [[editor.ai_chat.confirm.decline]] משאיר הכול כמו שהיה.',
    },
    {
      title: 'נועלים חלקים שאסור לגעת בהם',
      text: 'בוחרים בלוק בעורך, ובהגדרות שלו, תחת [[editor.field_panel.ai_lock_title]], מפעילים [[editor.field_panel.ai_lock_label]]. העוזר יוכל להוסיף בלוקים סביבו, אבל לא לשנות, להזיז או למחוק אותו.',
    },
    {
      title: 'מבטלים אם צריך',
      text: 'מתחת לכל תשובה שבה העוזר שינה משהו יש [[editor.ai_chat.rollback]], שמחזיר את הטופס למצב שלפני השינוי. אם העוזר שינה עוד דברים בהודעות שאחריה, הכפתור מבטל גם אותם, וכתוב עליו כמה. סבב חתימות או חיבור שאישרתם נשמרים מיד, והביטול לא מבטל אותם.',
      note: `הביטול זמין בשיחה הפתוחה. אחרי רענון של העמוד הוא כבר לא מופיע, וגרסה קודמת של הטופס משחזרים מהיסטוריית הגרסאות (ממסלול ${versionHistoryPlan}), או מתקנים ידנית.`,
    },
  ],
  check: [
    'בדקו את הטופס בתצוגה המקדימה של העורך לפני שמפרסמים, במיוחד שדות חובה, אפשרויות בחירה ולוגיקה.',
    'קישורים אישיים שהעוזר מכין מופיעים בכרטיס עם [[editor.ai_chat.prefill_links.copy]], ובו כתוב: [[editor.ai_chat.prefill_links.send_yourself]]',
    'שאלה שלא דורשת שינוי מסומנת [[editor.ai_chat.outcomes.answer]], ובקשה לתכנון [[editor.ai_chat.outcomes.plan]].',
  ],
  problems: [
    {
      problem: 'מופיע [[ai_quota.exhausted_title]]',
      fix: 'כל הודעה לעוזר היא בקשת AI אחת מהמכסה, והמכסה נגמרה. אפשר להמשיך לערוך ידנית, לחכות לתחילת החודש, או לעבור למסלול עם יותר בקשות. הודעה שלא שינתה כלום בטופס, כמו שאלה שקיבלה תשובה, חוזרת למכסה, עד 6 פעמים בחודש. הודעה שנכשלה אצלנו חוזרת תמיד.',
    },
    {
      problem: 'מופיע [[editor.ai_chat.rate_limited]]',
      fix: 'אפשר לשלוח עד 10 הודעות בדקה. המתינו רגע ושלחו שוב.',
    },
    {
      problem: 'מתחת ל[[editor.ai_chat.rollback]] מופיע שבוצעו עריכות נוספות מאז השינוי',
      fix: 'הביטול מחזיר את הטופס בדיוק למצב שלפני השינוי, ולכן הוא נעצר כשמאז ערכתם את הטופס בעצמכם, כדי לא למחוק את העריכות שלכם. השתמשו בביטול הפעולות הרגיל בסרגל העורך, או תקנו ידנית.',
    },
    {
      problem: 'העוזר כתב שבלוק לא שונה כי הוא נעול',
      fix: 'הבלוק נעול מפני שינויי AI. אם השינוי בכל זאת נחוץ, כבו את [[editor.field_panel.ai_lock_label]] בבלוק, או שנו אותו ידנית.',
    },
    {
      problem: 'רק חלק מהבקשה בוצע',
      fix: 'מופיע [[editor.ai_chat.outcomes.partial]], ובסיכום כתוב מה לא בוצע ולמה, למשל יכולת שלא כלולה במסלול. נסחו את מה שנשאר כבקשה נפרדת.',
    },
    {
      problem: 'הקובץ לא מצורף',
      fix: 'אפשר לצרף צילום, PDF,‏ Word,‏ Excel,‏ PowerPoint או קובץ טקסט, עד 15MB לקובץ ועד 40MB לכל הקבצים בהודעה. מספר הקבצים בהודעה: 3 ב-Free, ‏5 ב-Lite, ‏8 ב-Basic ו-10 מ-Pro (הפירוט בטבלה למטה).',
    },
    {
      problem: 'בחלון העוזר מופיעה הודעה שעריכה בשיחה כלולה בכל המסלולים',
      fix: 'ההודעה הזו מופיעה כשיכולות ה-AI כבויות בחשבון. בדקו את פרטי המסלול, או פנו למנהל סביבת העבודה.',
    },
  ],
  limits: {
    caption: 'עוזר ה-AI לפי מסלול, לפי טבלת המסלולים של Formy',
    headers: ['מסלול', 'בקשות AI בחודש', 'קבצים בהודעה'],
    rows: planRows([
      (tier) => (tier.limits.ai_generations_per_month === null ? 'ללא מכסה חודשית' : String(tier.limits.ai_generations_per_month).replace(/\B(?=(\d{3})+(?!\d))/g, ',')),
      (tier) => String(tier.limits.ai_attachments_per_request),
    ]),
  },
  limitNotes: [
    'בכל המסלולים: הודעה עד 20,000 תווים, עד 10 הודעות בדקה, עד 15MB לקובץ ו-40MB לכל הקבצים בהודעה, ועד 40 עמודים שנקראים בבקשה. עד 5 קישורים אישיים ועד 3 חיבורים בהודעה אחת.',
    'סבב חתימות שהעוזר מכין מוגבל למספר השלבים של המסלול (3 ב-Free, ‏5 ב-Lite, ‏10 ב-Basic וללא תקרה מ-Pro), ולעולם לא יותר מ-20 משתתפים.',
  ],
  cannot: [
    'לשנות בלוק שנעלתם מפני AI.',
    'לפרסם, לסגור, למחוק בלוקים, לשמור סבב חתימות או לחבר שירות בלי שתאשרו.',
    'לשלוח קישורים או הודעות לאנשים. הוא רק מכין אותם, ואתם שולחים.',
    'לכתוב את הטופס בשפה אחרת מעברית.',
    'לקרוא את התגובות שהגיעו לטופס.',
  ],
  related: [
    { to: '/help/pdf-to-online-form', label: 'איך מעבירים טופס PDF לטופס מקוון' },
    { to: '/help/connect-chatgpt-or-claude', label: 'איך מחברים את ChatGPT או Claude ל-Formy' },
    { to: '/help/add-conditional-logic', label: 'איך מוסיפים לוגיקה מותנית לטופס' },
    { to: '/help/set-up-brand-and-letterhead', label: 'איך מגדירים מיתוג ונייר מכתבים לכל הטפסים' },
  ],
}
