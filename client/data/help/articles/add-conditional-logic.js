/**
 * /help/add-conditional-logic: a question that appears, becomes required or
 * is filled in only when an earlier answer calls for it, and page branching.
 *
 * Sources: docs/features/conditional-logic.mdx, FormFieldEdit.vue
 * (editor.field_panel.advanced_logic), FormBlockLogicEditor.vue (actions via
 * form_logic.actions.*, the hidden/required warnings), ConditionEditor.client.vue
 * and ColumnCondition.vue (comparators, groups, and/or, deleted-field
 * warnings), ConditionSummaryButton.vue (the incomplete-condition warning),
 * FormLogicOverview.vue (the check panel), the manifest entry
 * conditional-logic, and api/config/plans.php (no plan gate). The video
 * /videos/conditional-logic-show-hide-field shows the same task.
 * Checked 2026-10-17.
 */

export default {
  intro: [
    'ב-Formy לוגיקה מותנית קובעת ששדה יופיע, יוסתר, יהפוך לחובה או יתמלא לבד לפי תשובה קודמת. למשל: השדה "מספר הזמנה" מופיע רק למי שבחר "תלונה" בשאלה "סוג הפנייה", ורק אז הוא חובה. בטופס של כמה עמודים אפשר גם לדלג לעמוד אחר.',
    'לוגיקה מותנית זמינה בכל המסלולים, כולל Free. היא נבדקת בזמן המילוי, ושוב בשרת כשהטופס נשלח.',
  ],
  before: [
    'השאלה שקובעת (בדוגמה: "סוג הפנייה") נמצאת בטופס לפני השדה שתלוי בה.',
    'לכל שדה יש כלל אחד, שיכול לכלול כמה תנאים וכמה פעולות.',
    'כדי ששדה יופיע רק לפעמים, הוא צריך להיות מוסתר כברירת מחדל, והכלל מציג אותו.',
  ],
  steps: [
    {
      title: 'מסתירים את שדה ההמשך',
      text: 'בוחרים בעורך את השדה "מספר הזמנה", ובהגדרות שלו, תחת [[editor.field_state.label]], בוחרים [[editor.field_state.hidden]].',
    },
    {
      title: 'פותחים את הלוגיקה של השדה',
      text: 'באותן הגדרות פותחים [[editor.field_panel.advanced_logic]]. לכלל יש שני חלקים: [[editor.logic.when_true]] ו[[editor.logic.then]].',
    },
    {
      title: 'מגדירים את התנאי',
      text: 'בוחרים את השדה "סוג הפנייה", את ההשוואה [[form_logic.comparators.equals]] ואת הערך "תלונה". ההשוואות שמוצעות תלויות בסוג השדה: בתאריך יש לפני ואחרי, בתיבת סימון יש מסומן או לא מסומן.',
      note: 'כמה תנאים מחברים עם [[form_logic.operators.and]] או [[form_logic.operators.or]], ו[[form_logic.add_group]] מקבצת תנאים כמו סוגריים.',
    },
    {
      title: 'בוחרים מה לעשות',
      figure: 'logicEditor',
      text: 'תחת [[editor.logic.actions_title]] מסמנים [[form_logic.actions.show_block]], וכדי שהשדה יהיה חובה בדיוק כשהוא מופיע, גם [[form_logic.actions.require_answer]].',
      note: 'האפשרויות תלויות במצב השדה. בשדה שמוצג תמיד יופיעו במקום [[form_logic.actions.show_block]] האפשרויות [[form_logic.actions.hide_block]] ו[[form_logic.actions.disable_block]], בשדה מושבת [[form_logic.actions.enable_block]], ובשדה חובה [[form_logic.actions.make_it_optional]]. בשדות טקסט, אימייל, קישור, טלפון, מספר, תאריך, בחירה, דירוג, סקאלה ומחוון יש גם [[form_logic.actions.set_value]], שממלא ערך ונועל את השדה כל עוד הכלל מתקיים.',
    },
    {
      title: 'בטופס של כמה עמודים: מדלגים לעמוד',
      text: 'הכלל של מעבר עמוד יושב על בלוק מעבר העמוד עצמו, תחת אותה [[editor.field_panel.advanced_logic]], עם הפעולה [[form_logic.actions.skip_to_page]]. אפשר לדלג רק קדימה.',
    },
    {
      title: 'בודקים את כל הכללים יחד',
      figure: 'logicOverview',
      text: 'בסרגל העליון של העורך לוחצים [[editor.logic_overview.button]]. נפתחת רשימה של כל הכללים בטופס, כמשפטים. ב[[editor.logic_overview.trial_title]] עונים על השאלות שהכללים קוראים, ורואים איזה כלל [[editor.logic_overview.firing]].',
    },
  ],
  check: [
    'בתצוגה המקדימה של העורך בוחרים "תלונה" ורואים את "מספר הזמנה" מופיע, ובוחרים תשובה אחרת ורואים אותו נעלם.',
    'שאלות שהוסתרו, או שנמצאות בעמוד שדילגו עליו, לא נבדקות כחובה, ותשובה שהוקלדה בהן לפני שהוסתרו לא נשמרת.',
    'המילוי לדוגמה בבדיקת הלוגיקה לא נשלח כתגובה, והוא נמחק כשסוגרים את החלון.',
  ],
  problems: [
    {
      problem: 'מופיע [[editor.logic.incomplete_warning]]',
      fix: 'בתנאי חסרה השוואה, או ערך כשההשוואה צריכה אחד. השלימו אותו. תנאי שלא הושלם לא נבדק בכלל, כדי שכלל חצי כתוב לא יסתיר שדות בטעות.',
    },
    {
      problem: 'שדה שהוגדר כחובה לא חוסם את השליחה כשהוא מוסתר',
      fix: 'כך זה עובד: מתחת לפעולות כתוב תמיד [[editor.logic.hidden_not_required]] שדה שמוסתר ברגע השליחה לא נבדק כחובה. אם הוא צריך להיות חובה כשהוא מופיע, סמנו בכלל [[form_logic.actions.show_block]] יחד עם [[form_logic.actions.require_answer]].',
    },
    {
      problem: 'העורך מזהיר שבלי [[form_logic.actions.show_block]] ההגדרה [[form_logic.actions.require_answer]] לא תשפיע',
      fix: 'השדה מוסתר בהגדרות שלו, והכלל רק הופך אותו לחובה. סמנו בכלל גם [[form_logic.actions.show_block]].',
    },
    {
      problem: 'כלל מפנה לשדה שנמחק או שסוגו השתנה',
      fix: 'העורך מסמן את התנאי, ו[[editor.logic_overview.button]] מציגה אותו עם קישור לשדה. בחרו שדה קיים או מחקו את התנאי.',
    },
    {
      problem: 'אי אפשר לבחור שדה חתימה או רשימת פריטים בתנאי',
      fix: 'לשדות האלה אין השוואות, ולכן הם לא מופיעים ברשימה. התנו על שדה אחר, למשל תיבת סימון שמאשרת שחתמו.',
    },
  ],
  limits: {
    caption: 'לוגיקה מותנית',
    headers: ['מה', 'פרט'],
    rows: [
      ['מסלולים', 'כל המסלולים, כולל Free'],
      ['כללים לשדה', 'כלל אחד לכל שדה, עם כמה תנאים וכמה פעולות'],
      ['דילוג בין עמודים', 'קדימה בלבד'],
      ['בלוקים של תצוגה (טקסט, תמונה, וידאו, מפריד)', 'אפשר רק להציג או להסתיר'],
    ],
  },
  limitNotes: [
    'אותו עורך תנאים משמש גם להפעלת סבב חתימות רק לחלק מהתגובות, ולמסכי סיום שונים לפי התשובות.',
  ],
  cannot: [
    'לדלג אחורה לעמוד קודם.',
    'להתנות על שדה חתימה או על רשימת פריטים.',
    'להשאיר שדה מוסתר כחובה.',
  ],
  related: [
    { to: '/help/add-calculated-field', label: 'איך מוסיפים שדה מחושב לטופס' },
    { to: '/help/ai-assistant-edit-form', label: 'איך משתמשים בעוזר ה-AI כדי לערוך טופס' },
    { to: '/help/signing-round-signer-order', label: 'איך מגדירים סבב חתימות עם סדר חותמים' },
  ],
}
