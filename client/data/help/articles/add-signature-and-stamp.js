/**
 * /help/add-signature-and-stamp: asking a signer for their company stamp in a
 * signature field, so they sign over it, as on stamped paperwork.
 *
 * Sources: data/blocks_types.json (the "חתימה וחותמת" block: a signature with
 * signature_stamp "required" and its help text), FieldOptions.vue (the
 * off / optional / required setting, gated on file_upload with the Lite tag)
 * and SigningFlowStepRow.vue (the same setting on a sign step),
 * components/forms/heavy/signature-stamp/SignatureStampComposer.vue and
 * StampSourcePicker.vue (the three ways, the photo cleanup with the original
 * one tap away, the full-screen sheet on phones, the keys), lib/stamps/
 * cleanStampPhoto.js (25MB, no SVG, cleaned on the device),
 * lib/stamps/rememberedStamp.js (this browser only, after an opt-in),
 * api/app/Services/Signature/SignatureStamps.php (PNG re-encode, 2MB and 2,400
 * pixels a layer, the evidence record), SignatureEvidenceVerifier (the stamp
 * files check), lib/forms/pdf/buildPdfHtml.js (one box, the caption, the
 * certificate rows), api/app/Service/Plans/PlanPolicy.php (a published form
 * whose owner lost file uploads signs as a plain signature) and
 * api/config/plans.php (file_upload: Lite and up). Checked 2026-11-10 against
 * a local run of the branch.
 */

import { includedCell, lowestPlanName, planRows } from '../../../lib/help/plans.js'

const stampPlan = lowestPlanName('file_upload')

export default {
  intro: [
    'ב-Formy שדה חתימה יכול לבקש מהחותם גם את חותמת החברה, כמו על מסמך מודפס: החותם מוסיף את החותמת, מזיז אותה למקום וחותם מעליה, באותו שדה. ב-PDF החותמת והחתימה מודפסות יחד בתיבה אחת, ובתעודת החתימה מופיעה החותמת עם טביעת ה-SHA-256 שלה.',
    `חתימה וחותמת זמינה ממסלול ${stampPlan}, כמו העלאת תמונה של חתימה. אתם קובעים אם לבקש חותמת, ורק החותם מוסיף אותה.`,
  ],
  before: [
    `המסלול הוא ${stampPlan} או גבוה ממנו. במסלול החינמי ההגדרה מופיעה בעורך עם התג [[plan_limits.plan_labels.lite]], ולחיצה עליה מסבירה איך משדרגים.`,
    'החליטו מי צריך לשים חותמת: מי שממלא את הטופס, חותם בסבב החתימות, למשל החברה השנייה בהסכם, או שניהם.',
    'לחותם צריכה להיות החותמת: חותמת גומי על דף, תמונה שלה, או לפחות שם החברה והמספר שלה כדי ליצור חותמת בטופס.',
  ],
  steps: [
    {
      title: 'מוסיפים את השדה',
      text: 'בעורך לוחצים [[editor.field_panel.add_field]] ובוחרים [[block.signature_stamp]]. זה שדה חתימה שהחותמת בו חובה, עם טקסט עזרה שמבקש מהחותם להוסיף את החותמת ולחתום מעליה.',
      note: 'אפשר גם לכתוב לעוזר ה-AI בעורך שצריך חתימה וחותמת של החברה, והוא משתמש באותה הגדרה.',
    },
    {
      title: 'או מבקשים חותמת בשדה חתימה קיים',
      text: 'בהגדרות של שדה [[block.signature]], תחת [[editor.field_options.signature_stamp.title]], בוחרים [[editor.field_options.signature_stamp.off]] לחתימה רגילה, [[editor.field_options.signature_stamp.optional]] כשהחותם יכול להוסיף חותמת אבל לא חייב, או [[editor.field_options.signature_stamp.required]] כשחתימה בלי חותמת לא נשלחת.',
      note: 'כדי שאי אפשר יהיה לשלוח את הטופס בלי לחתום בכלל, הופכים את השדה עצמו לשדה חובה, כמו כל שאלה בטופס.',
    },
    {
      title: 'בסבב חתימות, קובעים לכל שלב חתימה',
      text: 'בחלק [[editor.signing.title]], בכל שלב שהפעולה בו היא [[editor.signing.action_sign]], בוחרים תחת [[editor.signing.stamp]] את [[editor.signing.stamp_off]], [[editor.signing.stamp_optional]] או [[editor.signing.stamp_required]]. כך גם החותם בשלב הזה חותם מעל החותמת שלו.',
      note: 'איפה מגדירים את הסבב ואת השלבים מוסבר [במדריך לסבב חתימות](/help/signing-round-signer-order).',
    },
    {
      title: 'החותם מוסיף את החותמת',
      text: 'בטופס החותם לוחץ [[forms.signatureStamp.controls.addStamp]] ובוחר אחת משלוש דרכים: [[forms.signatureStamp.picker.photo.title]], [[forms.signatureStamp.picker.maker.title]] מתוך שם החברה, ח.פ. או ע.מ., כתובת, צורה וצבע דיו, או [[forms.signatureStamp.picker.remembered.title]], אם בפעם הקודמת סימן [[forms.signatureStamp.picker.remember]].',
      note: 'בצילום או בסריקה של חותמת על דף בהיר, הנייר נעלם על המכשיר של החותם ונשארת רק הדיו. אפשר לעבור בין [[forms.signatureStamp.picker.result.cleaned]] ל[[forms.signatureStamp.picker.result.original]] לפני שלוחצים [[forms.signatureStamp.picker.use]].',
    },
    {
      title: 'ממקם את החותמת וחותם מעליה',
      figure: 'stampSheet',
      text: 'החותם גורר את החותמת למקום, משנה את הגודל בשתי אצבעות או בגלגלת העכבר, ומסובב אותה אם צולמה בזווית. אחר כך הוא לוחץ [[forms.signatureStamp.controls.signOver]] וחותם. בטלפון השדה נפתח במסך מלא אחרי לחיצה על [[forms.signatureStamp.overlay.open]], ו[[forms.signatureStamp.overlay.done]] מחזיר לטופס.',
      note: 'במקלדת: החיצים מזיזים, פלוס ומינוס משנים גודל, הסוגריים המרובעים מסובבים ו-Enter מסיים.',
    },
    {
      title: 'בודקים בתצוגה המקדימה ומפרסמים',
      text: 'בתצוגה המקדימה של העורך מוסיפים חותמת, חותמים מעליה ומבטלים פעולה עם [[forms.signatureStamp.controls.undo]]. אם הכול נראה טוב, שומרים ומפרסמים.',
    },
  ],
  check: [
    'בתגובה, בלשונית [[forms.show.nav.submissions]], החתימה מופיעה מעל החותמת. בקובץ ה-PDF שתיהן מודפסות יחד בתיבה אחת, ברוחב של כ-10 ס"מ, עם הכיתוב [[editor.preview.pdf.stamp_caption]].',
    'בתעודת החתימה שבסוף ה-PDF מופיעה כל חותמת בתמונה קטנה, עם השאלה, הדרך שבה נוספה וטביעת ה-SHA-256 שלה, וביומן הביקורת שבה רשום מתי החותם הוסיף אותה. בבדיקת המסמך, השורה [[verify.fields.stampIntegrity]] בודקת שקובצי החותמת לא השתנו.',
  ],
  problems: [
    {
      problem: 'מופיע [[forms.signatureStamp.errors.missingStamp]]',
      fix: 'השדה מוגדר עם חותמת [[editor.field_options.signature_stamp.required]], ולכן הטופס לא נשלח בלי חותמת. אם החותמת לא באמת נחוצה לכל החותמים, שנו ל[[editor.field_options.signature_stamp.optional]].',
    },
    {
      problem: 'מופיע [[forms.signatureStamp.errors.missingSignature]]',
      fix: 'החותם הוסיף חותמת ועוד לא חתם. הוא לוחץ [[forms.signatureStamp.controls.signOver]] וחותם בתוך המסגרת.',
    },
    {
      problem: 'בצילום נשאר רקע, או שחסר חלק מהחותמת',
      fix: 'צלמו את החותמת על דף לבן, באור טוב ובלי צל. כשהרקע לא נראה כמו דף לבן, Formy משאירה את התמונה כמו שהיא ואומרת את זה. תמיד אפשר לבחור [[forms.signatureStamp.picker.result.original]].',
    },
    {
      problem: 'מופיע [[forms.signatureStamp.picker.errors.svg]]',
      fix: 'קובצי SVG לא מתקבלים, גם לא קובץ שהורד מכלי ליצירת חותמות. שמרו את החותמת כ-PNG או JPG, או צלמו אותה.',
    },
    {
      problem: `ההגדרה נעולה עם התג [[plan_limits.plan_labels.lite]]`,
      fix: `חתימה וחותמת כלולה ממסלול ${stampPlan}. לחיצה על ההגדרה מראה איך משדרגים. טופס שכבר מבקש חותמת ממשיך לקבל חתימות רגילות אם המסלול יורד, ותגובות שנחתמו עם חותמת שומרות אותה.`,
    },
    {
      problem: 'החותמת שנשמרה במכשיר לא מופיעה',
      fix: 'היא נשמרת רק בדפדפן שבו החותם בחר לזכור אותה. בדפדפן אחר, בגלישה בסתר או אחרי ניקוי נתוני הגלישה, מוסיפים אותה מחדש.',
    },
  ],
  limits: {
    caption: 'חתימה וחותמת לפי מסלול',
    headers: ['מסלול', 'חתימה וחותמת'],
    rows: planRows([includedCell('file_upload', { yes: 'כלולה', no: 'לא כלולה' })]),
  },
  limitNotes: [
    'תמונת חותמת שהחותם בוחר יכולה להיות עד 25MB. היא מוכנה על המכשיר שלו, ובשרת כל שכבה מוגבלת ל-2MB ול-2,400 פיקסלים בצד הארוך ונשמרת מחדש כ-PNG, בלי המידע הנלווה שהיה בקובץ.',
    'ה-PDF מקטין את התיבה של החתימה והחותמת כשהעמודה צרה, ולא מגדיל אותה מעבר לכ-10 ס"מ.',
  ],
  cannot: [
    'לבדוק שהחותמת שייכת לחברה, או שלחותם יש סמכות לחתום בשמה. החותמת היא תמונה שהחותם מוסיף, כחלק מחתימה אלקטרונית רגילה עם תיעוד.',
    'להוסיף חותמת בשם החותם. גם בעל הטופס לא יכול לשים חותמת במקומו.',
    'לשים את החותמת מחוץ לשדה, למשל בפינת העמוד. החותמת והחתימה תמיד יחד, בתיבה של השדה.',
  ],
  related: [
    { to: '/help/signing-round-signer-order', label: 'איך מגדירים סבב חתימות עם סדר חותמים' },
    { to: '/help/check-signed-document', label: 'איך בודקים מסמך שנחתם ב-Formy' },
  ],
}
