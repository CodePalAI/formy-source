/**
 * /guides/field-inspection: a periodic inspection of equipment at a client's
 * site, reported from a phone: the asset's code scanned into the form, a
 * checklist whose follow-up questions appear only for a defect, photos, a
 * signature, a PDF for the client and an alert to the office.
 *
 * Sources, checked 2026-10-17 against production version 22b720cfb
 * (/api/content/feature-flags) and the code:
 * - the barcode field: client/data/seo/barcode-scanner-field.js (decoders,
 *   formats read in the 2026-10-17 run, camera rules, embeds, offline
 *   decoding, the QR-sticker prefill pattern, what it does not do);
 * - conditional logic, file upload with "העלאה מהמצלמה", the signature field:
 *   the editor's labels in he.json and blocks_types.json; file_upload Lite and
 *   above, file size and storage by plan from the plan matrix;
 * - the copy to an address typed in the form ("שליחת עותק מהטופס"): Lite and
 *   above (editor.field_panel.submission_copy.locked);
 * - integrations run only when their conditions hold
 *   (IntegrationWrapper.vue, AbstractIntegrationHandler::logicConditionsMet);
 *   SMS notifications Lite and above, not in the trial, monthly credits by
 *   plan; Google Sheets on every plan (not a pro integration in the live
 *   flags); Drive copies uploads and drawn signatures, subfolders from Basic;
 * - a submitted response with a signature counts once against signed
 *   documents (manifest signed-documents-meter);
 * - the templates' own forms: equipment-maintenance-service-log (asset id,
 *   observed condition, follow-up; no files, no signature) and
 *   vehicle-inspection-checklist (a status per system, multiple photos, a
 *   signature).
 * Brief and claims ledger: docs/seo/briefs/guides/_batch-2026-10-17.md.
 */

import { HELP_PLAN_NAMES, formatCount, includedCell, planRows } from '../../../lib/help/plans.js'

const signed = (tier, key) => {
  const limit = tier.limits.signed_submissions_limit
  if (limit === null) return 'ללא הגבלה'
  return key === 'free' ? `${formatCount(limit)} בחודש קלנדרי` : `${formatCount(limit)} בחודש`
}
const photos = (tier) => (tier.features.file_upload === true
  ? `עד ${formatCount(tier.limits.file_size_bytes / 1000000)}MB לקובץ`
  : 'לא כלול')
const sms = (tier) => {
  if (tier.features.phone_delivery !== true) return 'לא כלול'
  const credits = tier.limits.messaging_credits_per_month
  return credits === null || credits === undefined ? 'כלול, בלי מכסה חודשית' : `${formatCount(credits)} הודעות בחודש`
}

export default {
  answer: [
    'דוח ביקורת בשטח ב-Formy הוא טופס אחד שהבודק פותח בטלפון ליד הציוד: סורק את הברקוד או קוד ה-QR שעל המדבקה, מסמן בכל סעיף תקין או לא תקין, מצלם ליקוי, חותם ושולח. Formy שומרת כל דוח כתגובה עם PDF, שולחת עותק ללקוח במייל, מעתיקה את התמונות לתיקייה של האתר ב-Google Drive ומתריעה למשרד ב-SMS רק כשנמצא ליקוי.',
    `קורא הברקוד, הצ׳קליסט עם לוגיקה מותנית וה-PDF זמינים בכל המסלולים, כולל ${HELP_PLAN_NAMES.free}. תמונות, עותק PDF ללקוח במייל והתראת SMS זמינים ממסלול ${HELP_PLAN_NAMES.lite}, ותיקייה לכל אתר ב-Drive מ-${HELP_PLAN_NAMES.basic}. דוח בלי חתימה לא מוגבל; דוח חתום נספר במכסת המסמכים החתומים.`,
  ],
  facts: [
    { term: 'בשטח', detail: 'טלפון עם דפדפן ואינטרנט. בלי אפליקציה.' },
    { term: 'ברקודים שנקראים', detail: 'QR, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏Code 128 ו-Code 39.' },
    { term: 'בכל המסלולים', detail: 'סריקה, צ׳קליסט עם לוגיקה, PDF לכל דוח וגיליון ב-Google Sheets.' },
    { term: 'מ-Lite', detail: 'תמונות, עותק PDF ללקוח במייל, התראת SMS ו-Drive.' },
    { term: 'לא כלול', detail: 'תזמון ביקורות, רשימת נכסים, עבודה בלי רשת ותעודה של בודק מוסמך.' },
  ],
  chain: {
    title: 'התהליך במבט אחד',
    intro: 'דוח אחד הוא תגובה אחת לטופס. כל השלבים קורים מאליהם אחרי שהבודק לוחץ שליחה, לפי מה שהגדרתם פעם אחת:',
    table: {
      caption: 'דוח ביקורת בשטח ב-Formy: מה קורה בכל שלב ובאיזה מסלול',
      headers: ['שלב', 'מי פועל', 'מה קורה ב-Formy', 'מסלול'],
      rows: [
        ['פתיחת הדוח', 'הבודק', 'פותח את הטופס מאייקון במסך הבית, או סורק מדבקת QR שמביאה את מספר הנכס מוכן', 'כל המסלולים'],
        ['זיהוי הציוד', 'הבודק', 'סורק את הברקוד שעל הציוד לשדה בטופס', 'כל המסלולים'],
        ['הצ׳קליסט', 'הבודק', 'מסמן תקין או לא תקין. שאלות הפירוט מופיעות רק לליקוי', 'כל המסלולים'],
        ['תמונות', 'הבודק', 'מצלם את הליקוי מתוך הטופס', `${HELP_PLAN_NAMES.lite} ומעלה`],
        ['חתימה', 'הבודק או נציג הלקוח', 'חותם בטופס לפני השליחה. דוח חתום נספר במכסה', 'כל המסלולים'],
        ['אחרי השליחה', 'Formy', 'PDF לכל דוח, עותק ללקוח במייל, תמונות לתיקיית האתר ב-Drive, שורה ב-Google Sheets ו-SMS למשרד כשיש ליקוי', `PDF וגיליון בכל המסלולים. עותק ללקוח, Drive ו-SMS מ-${HELP_PLAN_NAMES.lite}. תיקייה לכל אתר מ-${HELP_PLAN_NAMES.basic}`],
      ],
    },
    figure: 'barcodeScanned',
  },
  before: {
    title: 'לפני שמתחילים: מה הדוח מתעד, ומה הוא לא',
    paragraphs: [
      'דוח בטופס מתעד את מה שהבודק רשם וצילם, מתי ובאיזה טלפון. הוא לא קובע שהציוד עומד בתקן, ולא מחליף בדיקה שהדין מחייב לבצע בידי בודק מוסמך. למשל, לפי פקודת הבטיחות בעבודה, בודק מוסמך שבדק מכונת הרמה או דוד קיטור מוסר תוך 14 יום תסקיר בטופס שנקבע לסוג הבדיקה, חתום בידו, עם העתק למפקח העבודה האזורי. דוח ב-Formy לא מחליף תסקיר כזה. אם הבדיקה שלכם מוסדרת, התאימו את סעיפי הטופס לדרישה הרשמית, ובדקו מול הגורם המוסמך אם דוח דיגיטלי מתקבל.',
      'לפני הביקור הראשון כדאי להחליט שלושה דברים: מה מזהה כל פריט ציוד (ברקוד קיים, מדבקת QR שתדביקו, או מספר שמקלידים), מי מקבל את הדוח, ומה נחשב ליקוי שמחייב התראה.',
    ],
    list: [
      'ברקוד: אם על הציוד כבר יש מדבקה עם ברקוד, בודקים מה סוג הקוד. מדבקות נכסים הן לרוב Code 128, Code 39 או QR, ואת הסוג מסמנים בשדה.',
      'אין מדבקות? אפשר להדביק על כל פריט קוד QR שמוביל לטופס עם מספר הנכס כבר בתוכו. Formy לא מדפיסה מדבקות: את הקוד יוצרים מהקישור בכל מחולל QR.',
    ],
  },
  stagesTitle: 'שלב אחר שלב',
  stages: [
    {
      id: 'form',
      title: 'בונים את טופס הביקורת עם שדה סריקה',
      summary: 'מתחילים מתבנית יומן הטיפולים בציוד או מתבנית בדיקת הרכב, ומחליפים את מספר הנכס שמקלידים בשדה [[block.barcode]] שקורא את המדבקה.',
      steps: [
        'פותחים את [תבנית יומן הטיפולים בציוד](/templates/equipment-maintenance-service-log-form-template) ומשתמשים בה. לצ׳קליסט עם סטטוס לכל מערכת ותמונות (מ-Lite), [תבנית בדיקת הרכב](/templates/vehicle-inspection-checklist-form-template) קרובה יותר.',
        'בעורך לוחצים [[editor.field_panel.add_field]] ובוחרים [[block.barcode]] מתוך [[editor.field_panel.input_fields]]. נותנים לשדה שם כמו מספר הנכס.',
        'בהגדרות השדה, ב[[editor.field_options.decoders]], מסמנים את סוג המדבקה שלכם. שדה חדש קורא [[editor.field_options.decoder_qr]], [[editor.field_options.decoder_ean13]] ו[[editor.field_options.decoder_ean8]]; למדבקות נכסים מוסיפים [[editor.field_options.decoder_code128]] או [[editor.field_options.decoder_code39]].',
        'משאירים לצד הסריקה שדה טקסט רגיל למספר הנכס, למקרה שהמדבקה קרועה. בשדה הסריקה עצמו אין הקלדה.',
        `מוסיפים שדות לאתר, ללקוח ולכתובת המייל של הלקוח, שהעותק יישלח אליה (מ-${HELP_PLAN_NAMES.lite}).`,
      ],
      notes: [
        '[[editor.field_options.decoder_upce]] מופיע ברשימה, אבל בבדיקה מ-17 באוקטובר 2026 השדה לא קרא קודים מהסוג הזה.',
        'כבר יש לכם צ׳קליסט ביקורת מודפס או בקובץ Word? במקום תבנית, אפשר [להמיר אותו לטופס עם AI](/features/paper-form-to-digital), לבדוק את הטיוטה מול המקור ולהוסיף לה את שדה הסריקה.',
      ],
      figures: ['barcodeEditor'],
    },
    {
      id: 'checklist',
      title: 'צ׳קליסט ששואל על פירוט רק כשיש ליקוי',
      summary: `לכל סעיף שאלת בחירה עם תקין, לא תקין ולא רלוונטי. שדה הפירוט ושדה התמונה (מ-${HELP_PLAN_NAMES.lite}) מוסתרים, ומופיעים כחובה רק כשבסעיף נבחר לא תקין.`,
      steps: [
        'מוסיפים לכל סעיף בדיקה שאלת [[block.select]] עם האפשרויות תקין, לא תקין ולא רלוונטי.',
        'מוסיפים אחרי הסעיפים שדה פירוט הליקוי, ותחת [[editor.field_state.label]] בוחרים [[editor.field_state.hidden]].',
        'בהגדרות שדה הפירוט פותחים [[editor.field_panel.advanced_logic]]. ב[[editor.logic.when_true]] בוחרים את הסעיף, את ההשוואה [[form_logic.comparators.equals]] ואת הערך לא תקין. תחת [[editor.logic.actions_title]] מסמנים [[form_logic.actions.show_block]] ו[[form_logic.actions.require_answer]].',
        'עושים אותו דבר לשדה התמונות, ובודקים את כל הכללים יחד בכפתור [[editor.logic_overview.button]], עם [[editor.logic_overview.trial_title]].',
      ],
      notes: [
        'אפשר גם להתנות על הקוד שנסרק, למשל להציג שאלה רק כשהקוד מתחיל במספר מסוים, או רק אחרי שנסרק קוד בכלל.',
      ],
      figures: ['logicEditor'],
      help: '/help/add-conditional-logic',
    },
    {
      id: 'photos',
      title: 'תמונות של הליקוי, מתוך הטופס',
      summary: `שדה [[block.files]] עם [[editor.field_options.allow_camera_uploads]] פותח את המצלמה בתוך הטופס, ו[[editor.field_options.allow_multiple_files]] מאפשרת כמה תמונות לליקוי אחד. העלאת קבצים זמינה ממסלול ${HELP_PLAN_NAMES.lite}.`,
      steps: [
        `מוסיפים שדה [[block.files]], ובהגדרות שלו מפעילים [[editor.field_options.allow_camera_uploads]] ו[[editor.field_options.allow_multiple_files]].`,
        'ב[[editor.field_options.allowed_file_types]] כותבים `jpg,jpeg,png,heic` כדי לקבל רק תמונות.',
        'מגבלת הגודל לכל קובץ היא 10MB ב-Lite, ‏25MB ב-Basic, ‏50MB ב-Pro ו-100MB ב-Unlimited, ואפשר להקטין אותה ב[[editor.field_options.max_file_size]].',
      ],
      notes: [
        'המצלמה נפתחת רק בקישור של הטופס עצמו, בכתובת מאובטחת ואחרי שהבודק אישר גישה למצלמה. בטופס שמוטמע באתר הסריקה והמצלמה לא נפתחות, ולכן שולחים לבודקים את הקישור עצמו.',
      ],
      figures: ['barcodeDenied'],
    },
    {
      id: 'signature',
      title: 'חתימה, ורק כשהיא באמת נחוצה',
      summary: 'שדה [[block.signature]] בסוף הטופס מאפשר לבודק, או לנציג הלקוח שליד הציוד, לחתום באצבע לפני השליחה. כל דוח עם חתימה נספר כמסמך חתום אחד במכסה של המסלול.',
      steps: [
        'מוסיפים שדה [[block.signature]] ונותנים לו שם שאומר מי חותם, למשל חתימת הבודק או חתימת נציג הלקוח.',
        'אם החתימה לא נדרשת בכל ביקור, אפשר להשאיר אותה רשות. דוח שנשלח בלי חתימה לא נספר במכסה.',
        'צריך שגם מישהו במשרד יאשר את הדוח? מוסיפים בהגדרות הטופס [[editor.signing.title]] עם שלב [[editor.signing.action_approve]]. אישור לא נספר במכסה.',
      ],
      notes: [
        'בכל מסלול, דוח חתום מנצל יחידה אחת מהמכסה החודשית, גם כשגם הבודק וגם הלקוח חותמים. עם 100 ביקורים חתומים בחודש צריך מסלול שהמכסה שלו גדולה מ-100.',
      ],
      figures: ['formSigned'],
    },
    {
      id: 'field',
      title: 'בשטח: מסך הבית, מדבקת QR ומילוי שלא הולך לאיבוד',
      summary: 'הבודק פותח את הטופס מאייקון במסך הבית, או סורק מדבקת QR שמביאה את מספר הנכס מוכן. השם שלו נזכר בטלפון, והמילוי נשמר בדפדפן אם הדף נסגר באמצע.',
      steps: [
        'בלשונית [[forms.show.nav.share]], ב[[forms.share.home_screen.title]], יש הוראות להוספת הטופס כאייקון במסך הבית של אייפון או אנדרואיד.',
        'למדבקה לכל פריט: יוצרים ב[[forms.share.url_prefill.cta]] קישור שבו מספר הנכס כבר כתוב, והופכים אותו לקוד QR במחולל QR. סריקה של המדבקה במצלמת הטלפון פותחת את הדוח של הפריט הזה.',
        'בשדה שם הבודק מסמנים [[editor.field_options.remember_on_device]]. הבודק בוחר אם הטלפון יזכור את השם לדוח הבא.',
        'בהגדרות הטופס, ב[[editor.settings_modal.submission]], מפעילים [[editor.form_settings.submission.auto_save]]: מה שהוקלד נשמר בדפדפן, ואם הדף נסגר, הבודק ממשיך מאותה נקודה באותו טלפון.',
      ],
      notes: [
        'אחרי ששדה הסריקה מוצג על המסך, הסריקה עובדת גם בלי קליטה. השליחה צריכה חיבור, ואין תור ששולח את הדוח לבד כשהקליטה חוזרת: מחכים לקליטה ושולחים.',
      ],
      figures: ['barcodeScanning'],
      help: '/help/personal-prefilled-link',
    },
    {
      id: 'after',
      title: 'אחרי השליחה: PDF ללקוח, תמונות ל-Drive ו-SMS כשיש ליקוי',
      summary: `מה שקורה אחרי שהבודק שולח נקבע פעם אחת, בהגדרות הטופס ובלשונית [[forms.show.nav.integrations]]. כל חיבור יכול לרוץ על כל דוח, או רק כשמתקיים תנאי, למשל ליקוי. העותק ללקוח, Drive וה-SMS זמינים ממסלול ${HELP_PLAN_NAMES.lite}.`,
      steps: [
        'PDF: בהגדרות הטופס, בלשונית [[editor.settings_modal.submission]], ב[[editor.form_settings.pdf.title]], מפעילים [[editor.form_settings.pdf.enable]]. גם בלי זה אפשר להוריד כל דוח כ-PDF מהתגובה.',
        `עותק ללקוח (מ-${HELP_PLAN_NAMES.lite}): בהגדרות שדה המייל של הלקוח פותחים [[editor.field_panel.submission_copy.title]] ולוחצים [[editor.field_panel.submission_copy.enable]]. אחרי כל שליחה, עותק PDF של הדוח, כולל החתימה, נשלח לכתובת שבשדה.`,
        `תמונות ל-Drive (מ-${HELP_PLAN_NAMES.lite}): מוסיפים את Google Drive, וב[[integrations.google_drive.folder_path]] בוחרים את שדה האתר ואחריו את שדה מספר הנכס. תיקיות לפי שדות זמינות מ-${HELP_PLAN_NAMES.basic}.`,
        'גיליון: חיבור Google Sheets מוסיף שורה לכל דוח, עם הקוד שנסרק כטקסט. זמין בכל המסלולים.',
        `SMS למשרד כשיש ליקוי (מ-${HELP_PLAN_NAMES.lite}): מוסיפים [[ui:integrations.sms]], בוחרים [[integrations.sms.mode_fixed]] וכותבים עד 10 מספרים. ב[[integrations.logic.title]] מגדירים תנאי: אחד הסעיפים שווה ללא תקין.`,
      ],
      notes: [
        'ל-Drive עוברים התמונות ותמונת החתימה בלבד. התשובות וה-PDF נשארים ב-Formy. SMS נשלח רק למספרים שאישרתם שבעליהם הסכימו לקבל אותו, ומנצל קרדיטים מהמכסה החודשית של המסלול.',
      ],
      figures: ['smsFixed'],
      help: '/help/turn-on-sms-notifications',
    },
    {
      id: 'history',
      title: 'היסטוריה לכל פריט ציוד',
      summary: 'כל הדוחות נמצאים בלשונית [[forms.show.nav.submissions]], עם עמודה לקוד שנסרק. מחפשים את מספר הנכס כדי לראות את כל הביקורות שלו, ומייצאים ל-Excel.',
      steps: [
        'בלשונית [[forms.show.nav.submissions]] מקלידים בחיפוש את מספר הנכס, ורואים את כל הדוחות שנסרקו עבורו.',
        'לוחצים [[editor.export.button]] ובוחרים [[editor.export.formats.xlsx]]. בקובץ Excel הקוד נשמר כטקסט, כך שאפס בהתחלה לא נמחק.',
        'את כל התמונות של תקופה מורידים בייצוא [[editor.export.formats.attachments_zip]].',
      ],
      figures: ['barcodeResponses'],
      help: '/help/export-responses-to-excel',
    },
  ],
  where: {
    title: 'מה נשמר איפה',
    intro: `דוח ביקורת אחד מגיע לכמה מקומות. כך זה נראה כשהטופס מחובר לכל החיבורים בשלב 6 (עותק ללקוח, Drive ו-SMS מ-${HELP_PLAN_NAMES.lite}, ותיקייה לכל אתר מ-${HELP_PLAN_NAMES.basic}):`,
    table: {
      caption: 'איפה נשמר כל חלק בדוח ביקורת ב-Formy',
      headers: ['מה', 'ב-Formy', 'אצל הלקוח', 'ב-Google Drive וב-Sheets'],
      rows: [
        ['התשובות והקוד שנסרק', 'בתגובה, בחיפוש ובייצוא', 'ב-PDF שנשלח אליו', 'שורה ב-Sheets'],
        ['התמונות', 'בתגובה, ובייצוא [[editor.export.formats.attachments_zip]]', 'בתוך ה-PDF, כשהן תמונות', 'קבצים בתיקיית האתר והנכס ב-Drive'],
        ['החתימה', 'בתגובה וב-PDF, עם תעודת ההשלמה', 'בתוך ה-PDF', 'תמונת החתימה ב-Drive'],
        ['ה-PDF של הדוח', 'בתגובה, להורדה בכל עת', `במייל, אם הפעלתם [[editor.field_panel.submission_copy.title]] (מ-${HELP_PLAN_NAMES.lite})`, 'לא עובר ל-Drive'],
        ['ההתראה על ליקוי', 'באירועים של חיבור ה-SMS', 'לא', 'לא'],
      ],
    },
    notes: [
      'מחיקת דוח ב-Formy לא מוחקת את העותקים שכבר נשלחו: התמונות ב-Drive, השורה ב-Sheets והמייל ללקוח נשארים.',
    ],
  },
  plans: {
    title: 'מסלולים ועלות: כמה דוחות בחודש',
    intro: `דוחות בלי חתימה לא מוגבלים בשום מסלול. דוח עם חתימה נספר כמסמך חתום אחד. ב-${HELP_PLAN_NAMES.free} אין תמונות, ולכן ביקורת עם צילומים מתחילה ב-${HELP_PLAN_NAMES.lite}.`,
    table: {
      caption: 'דוחות ביקורת בשטח לפי מסלול, לפי טבלת המסלולים של Formy',
      headers: ['מסלול', 'דוחות חתומים', 'תמונות', 'עותק PDF ללקוח', 'התראת SMS', 'תיקייה לכל אתר'],
      rows: planRows([
        signed,
        photos,
        includedCell('email_advanced_recipients'),
        sms,
        includedCell('drive_folder_routing'),
      ]),
    },
    notes: [
      `ב-${HELP_PLAN_NAMES.free} טופס יכול לכלול עד 30 שדות. במסלולים בתשלום אין מגבלה כזו. תקופת הניסיון של 14 יום היא במסלול ${HELP_PLAN_NAMES.basic}, ו-SMS לא כלול בה.`,
      'נפח האחסון של התמונות תלוי במסלול: 500MB ב-Lite, ‏5GB ב-Basic ו-20GB ב-Pro.',
    ],
  },
  cannotTitle: 'מה התהליך הזה לא עושה',
  cannot: [
    'לא מתזמן ביקורות ולא מזכיר לבודק שהגיע מועד בדיקה. את לוח הביקורות מנהלים במקום אחר.',
    'לא מחזיק רשימת נכסים ולא בודק את הקוד מול מלאי: הקוד נשמר כפי שנקרא.',
    'לא עובד בלי רשת. הסריקה עובדת אחרי ששדה הסריקה מוצג על המסך, אבל השליחה דורשת חיבור.',
    'לא סורק כמה קודים ברצף לאותו שדה, ולא פותח את המצלמה בטופס שמוטמע באתר.',
    'לא מאמת מיקום GPS. כתובת שמוקלדת בטופס היא מה שהבודק כתב.',
    'לא מפיק תעודה של בודק מוסמך ולא קובע עמידה בתקן.',
    'לא מפיק הצעת מחיר או חשבונית על תיקון הליקוי. זה טופס נפרד, שמוסבר ב[מדריך מהצעת מחיר לחשבונית](/guides/quote-to-invoice).',
    'לא שולח SMS למספר בלי הסכמה, ולא שולח וואטסאפ.',
  ],
  templatesIntro: 'אלה התבניות הקרובות ביותר. בכולן מוסיפים את שדה הסריקה בעצמכם: אף תבנית בגלריה עדיין לא כוללת אותו.',
  templates: [
    { slug: 'equipment-maintenance-service-log-form-template', title: 'יומן טיפולים ותחזוקת ציוד', role: 'מזהה הנכס, מיקום, הטכנאי, המצב לפני הטיפול ואחריו ופעולת המשך. בלי תמונות ובלי חתימה.' },
    { slug: 'vehicle-inspection-checklist-form-template', title: 'טופס בדיקת רכב', role: 'סטטוס לכל מערכת ברכב, תמונות של ליקויים וחתימת הבודק או הלקוח.' },
    { slug: 'facility-cleaning-checklist-form-template', title: 'צ׳ק ליסט ניקיון למקום', role: 'משימות עם בוצע או לא בוצע, דיווח על ליקוי ותמונה שלו.' },
    { slug: 'incoming-quality-inspection-form-template', title: 'ביקורת קבלה של חומר נכנס', role: 'תוצאת בדיקה מול קריטריון, תמונה של הממצא וחתימת הבודק.' },
  ],
  faq: [
    {
      question: 'צריך אפליקציה כדי לסרוק ברקוד בטופס?',
      answer: 'לא. השדה פותח את המצלמה בדפדפן של הטלפון, בקישור של הטופס, אחרי שהבודק מאשר גישה למצלמה. בטופס שמוטמע באתר הסריקה לא נפתחת.',
    },
    {
      question: 'אילו ברקודים השדה קורא?',
      answer: 'QR, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏Code 128 ו-Code 39, לפי מה שמסמנים בהגדרות השדה. UPC-E מופיע ברשימה אבל לא נקרא בבדיקה, ו-Data Matrix לא ברשימה בכלל.',
    },
    {
      question: 'אפשר לעבוד בלי קליטה?',
      answer: 'חלקית. אחרי ששדה הסריקה מוצג על המסך, הסריקה עובדת גם בלי רשת. שליחת הדוח דורשת חיבור, ואם המילוי שמור בדפדפן, אפשר לחזור אליו ולשלוח כשהקליטה חוזרת.',
    },
    {
      question: 'איך מקבלים התראה רק כשמשהו לא תקין?',
      answer: 'מוסיפים התראת SMS או התראת מייל, ובהגדרות שלה קובעים תנאי: אחד הסעיפים שווה ללא תקין. החיבור רץ רק על דוחות שעומדים בתנאי. SMS זמין ממסלול Lite ומנצל קרדיטים חודשיים.',
    },
    {
      question: 'הלקוח מקבל את הדוח אוטומטית?',
      answer: 'כן, ממסלול Lite: מפעילים שליחת עותק מהטופס בשדה המייל של הלקוח, והוא מקבל PDF של הדוח, כולל החתימה, אחרי כל שליחה. ב-Free אפשר להוריד את ה-PDF ולשלוח אותו בעצמכם.',
    },
    {
      question: 'כמה דוחות אפשר לשלוח בחודש?',
      answer: 'דוחות בלי חתימה לא מוגבלים. דוח עם חתימה נספר כמסמך חתום: 5 בחודש ב-Free, ‏25 ב-Lite, ‏150 ב-Basic ו-500 ב-Pro, ובלי הגבלה ב-Unlimited.',
    },
    {
      question: 'איפה נשמרות התמונות?',
      answer: 'בתגובה ב-Formy, ואם הטופס מחובר ל-Google Drive, גם בתיקייה ב-Drive שלכם. צירוף תמונות והחיבור ל-Drive זמינים ממסלול Lite, וממסלול Basic אפשר לבנות תיקייה לכל אתר ובתוכה תיקייה לכל פריט, לפי התשובות בטופס.',
    },
    {
      question: 'אפשר לראות את כל הביקורות של פריט אחד?',
      answer: 'כן. בלשונית התגובות מחפשים את מספר הנכס, ורואים את כל הדוחות שנסרקו עבורו. אפשר גם לייצא אותם ל-Excel.',
    },
    {
      question: 'דוח כזה מחליף בדיקה של בודק מוסמך?',
      answer: 'לא. הדוח מתעד את מה שהבודק רשם וצילם. כשדין או תקן מחייבים בדיקה של בודק מוסמך או טופס מסוים, הדוח ב-Formy לא מחליף אותם.',
    },
    {
      question: 'מה עושים כשהמדבקה קרועה ואי אפשר לסרוק?',
      answer: 'מקלידים את המספר בשדה טקסט רגיל שהוספתם ליד שדה הסריקה. בשדה הסריקה עצמו אין הקלדה, וסורק חיצוני שמתחבר כמקלדת מקליד לשדה טקסט, לא לשדה הסריקה.',
    },
  ],
  sources: [
    { label: 'פקודת הבטיחות בעבודה [נוסח חדש], התש"ל-1970, סעיף 119א (תסקיר של בודק מוסמך)', url: 'https://he.wikisource.org/wiki/%D7%A4%D7%A7%D7%95%D7%93%D7%AA_%D7%94%D7%91%D7%98%D7%99%D7%97%D7%95%D7%AA_%D7%91%D7%A2%D7%91%D7%95%D7%93%D7%94', note: 'נוסח הפקודה בספר החוקים הפתוח (ויקיטקסט), גרסה מ-19 באוגוסט 2026. נקרא ב-17 באוקטובר 2026' },
  ],
  related: [
    { to: '/features/barcode-scanner-field', label: 'שדה סריקת ברקוד בטופס' },
    { to: '/features/conditional-logic', label: 'לוגיקה מותנית בטפסים' },
    { to: '/features/file-upload', label: 'העלאת קבצים ותמונות בטופס' },
    { to: '/features/google-drive-integration', label: 'קבצים מטופס לתיקייה ב-Google Drive' },
    { to: '/features/sms-notifications', label: 'התראות SMS על תגובות' },
    { to: '/solutions/field-service-forms', label: 'טפסים לבעלי מקצוע ושירות בשטח' },
    { to: '/guides/quote-to-invoice', label: 'מדריך תהליך: מהצעת מחיר לחשבונית' },
  ],
}
