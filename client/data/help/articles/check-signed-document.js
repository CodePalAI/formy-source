/**
 * /help/check-signed-document: checking a document that was signed through
 * Formy against the record Formy keeps of it.
 *
 * Sources: client/pages/verify.vue (labels, the 50 MB PDF check, results),
 * ViewSubmissionModal.vue (the response's verify button, signed responses
 * only), lib/forms/pdf/PdfDocumentModel.js and buildPdfHtml.js (the
 * certificate prints the response reference and a /verify?ref= link),
 * SignatureEvidenceVerificationController.php (public, rate-limited, looks
 * the reference up), the manifest entry signature-verification and
 * docs/features/signature-verification.mdx (what the check does not prove).
 * Checked 2026-10-17. The legal class of the signature links section 1 of the
 * Electronic Signature Law on Nevo (the edition current on 30.09.2026, read
 * 2026-11-05); its registry entry is in client/data/seo/ymyl-sources.js.
 */

export default {
  intro: [
    'ב-Formy בודקים מסמך חתום מול הרשומה ש-Formy שמרה כשהוא נחתם: Formy מחשבת מחדש את טביעת האצבע של התשובות שנחתמו, בודקת את יומן הפעולות של החתימה, ואם תבחרו, משווה גם קובץ PDF לעותק שבארכיון. כך יודעים אם משהו השתנה מאז החתימה.',
    'הבדיקה חינמית ולא דורשת חשבון: מספיק המזהה שמופיע בתעודת החתימה. היא לא בודקת את הזהות המשפטית של החותם ולא את התוקף המשפטי של המסמך.',
  ],
  before: [
    'בעלי הטופס: מספיקה גישה ללשונית התגובות של הטופס.',
    'מי שקיבל PDF חתום: צריך את קובץ ה-PDF או לפחות את המזהה מתעודת החתימה שבסופו.',
    'קובץ שנחתם במערכת אחרת לא נבדק כאן. בשבילו יש את [בודק הקבצים החינמי](/tools/signature-verification), שקורא את הקובץ בדפדפן ומסביר באיזה כלי להמשיך.',
  ],
  steps: [
    {
      title: 'בעלי הטופס: פותחים את התגובה החתומה',
      text: 'בלשונית [[forms.show.nav.submissions]] של הטופס מוצאים את התגובה ולוחצים [[forms.submissions.actions.view]].',
    },
    {
      title: 'לוחצים על בדיקת החתימה',
      text: 'בחלון התגובה לוחצים [[forms.submissions.actions.verify_signature]]. בלשונית חדשה נפתח הדף [[verify.title]], והמזהה של התגובה כבר ממולא בו.',
      note: 'הכפתור מופיע רק בתגובות חתומות.',
    },
    {
      title: 'קיבלתם PDF? מוצאים את המזהה בתעודה',
      figure: 'completionCertificate',
      text: 'בסוף ה-PDF החתום מופיע [[editor.preview.pdf.certificate.title]]. זה מסמך ש-Formy מפיקה, ואינו תעודה דיגיטלית של גורם מאשר. יש בו [[editor.preview.pdf.certificate.label_reference]], ואחרי המילים [[editor.preview.pdf.certificate.verify_note]] מופיע קישור לבדיקה. פותחים את הקישור, או נכנסים ל[דף הבדיקה](/verify) ומדביקים את המזהה המלא בשדה [[verify.fields.reference]].',
    },
    {
      title: 'אפשר להשוות גם את הקובץ עצמו',
      text: 'כדי לבדוק שקובץ ה-PDF שבידיכם הוא העותק שנשמר, בוחרים אותו בשדה [[verify.pdfFileLabel]]. הקובץ נשאר בדפדפן, ורק טביעת ה-SHA-256 שלו נשלחת ל-Formy. הקובץ צריך להיות PDF קריא, עד 50 MB.',
      note: 'רוצים לבדוק רק את הרשומה? [[verify.removePdf]] מסירה את הקובץ.',
    },
    {
      title: 'מריצים את הבדיקה',
      text: 'לוחצים [[verify.verifyButton]]. בזמן הבדיקה הכפתור מציג [[verify.checking]].',
    },
  ],
  check: [
    'התוצאה מופיעה בכותרת אחת מארבע: [[verify.verdict.validTitle]] (כל הבדיקות עברו), [[verify.verdict.invalidTitle]] (בדיקה אחת לפחות נכשלה, ואין להתייחס לרשומה כמאומתת), [[verify.verdict.partialTitle]] (התשובות תואמות, אבל אי אפשר היה לבדוק את יומן הפעולות) או [[verify.verdict.unavailableTitle]] (אין מספיק תיעוד כדי לבדוק).',
    'מתחת לכותרת מופיעה כל בדיקה בנפרד, למשל [[verify.fields.documentIntegrity]], [[verify.fields.auditTrail]] ו[[verify.fields.pdfMatch]], ולצד כל אחת מצב כמו [[verify.state.verified]], [[verify.state.failed]] או [[verify.state.absent]].',
    'תוצאה טובה אומרת שהרשומה ב-Formy לא השתנתה מאז החתימה. היא לא אומרת מי חתם מבחינה משפטית, ואינה חוות דעת על תוקף המסמך.',
  ],
  checkFigures: ['recordCheck'],
  problems: [
    {
      problem: 'מופיע [[verify.notFoundTitle]]',
      fix: 'המזהה לא נמצא. העתיקו אותו שוב, במלואו, מתעודת החתימה. המזהה הוא רצף ארוך של אותיות לטיניות, ספרות ומקפים, וקל לפספס בו תו.',
    },
    {
      problem: 'מופיע [[verify.pdfMismatchTitle]]',
      fix: 'הקובץ שבחרתם שונה מהעותק שנשמר, למשל גרסה אחרת של אותו מסמך או קובץ שנשמר מחדש בתוכנה אחרת. בקשו את הקובץ המקורי מהשולח. קובץ שונה לא אומר בעצמו שהרשומה ב-Formy שונתה.',
    },
    {
      problem: 'מופיע [[verify.pdfFileError]]',
      fix: 'הקובץ אינו PDF, ריק, פגום או גדול מ-50 MB. אפשר להסיר אותו ולבדוק רק את הרשומה.',
    },
    {
      problem: 'מופיע [[verify.rateLimited]]',
      fix: 'יש מגבלה על מספר הבדיקות בדקה מאותה כתובת IP, ולכן גם בדיקות של עמיתים באותה רשת משרדית נספרות יחד. המתינו דקה ונסו שוב.',
    },
    {
      problem: 'בחלון התגובה אין [[forms.submissions.actions.verify_signature]]',
      fix: 'התגובה לא נחתמה, למשל כי בטופס אין שדה חתימה או שהמשיב לא חתם. אין רשומת חתימה לבדוק.',
    },
  ],
  limits: {
    caption: 'מה צריך לבדיקה ומה נשלח ל-Formy',
    headers: ['נושא', 'פרט'],
    rows: [
      ['מסלול', 'כל המסלולים. הבדיקה חינמית'],
      ['מי יכול לבדוק', 'כל מי שיש לו את המזהה, גם בלי חשבון ב-Formy'],
      ['קובץ להשוואה', 'לא חובה. PDF בלבד, עד 50 MB'],
      ['מה נשלח ל-Formy', 'המזהה, ואם בחרתם קובץ, רק טביעת ה-SHA-256 שלו'],
    ],
  },
  limitNotes: [
    'שמרו את המזהה בדיסקרטיות: מי שמחזיק בו יכול לראות את סיכום הבדיקה של הרשומה.',
  ],
  cannot: [
    'לקבוע את הזהות המשפטית של החותם או את סמכותו לחתום. גם קוד אימות במייל מוכיח רק גישה לתיבת המייל.',
    'לקבוע שהמסמך תקף משפטית. החתימה ב-Formy היא חתימה אלקטרונית רגילה, לא חתימה אלקטרונית מאושרת: לפי סעיף 1 ל[חוק חתימה אלקטרונית, התשס"א-2001](https://www.nevo.co.il/law_html/law00/72042.htm) (בנוסח המעודכן ליום 30.09.2026, שקראנו ב-5 בנובמבר 2026), חתימה מאושרת היא חתימה מאובטחת שגורם מאשר הרשום במרשם הנפיק לה תעודה, ו-Formy אינה גורם מאשר.',
    'לבדוק תעודה דיגיטלית, ביטול תעודה או חותמת זמן של גורם חיצוני.',
    'לבדוק קבצים שנחתמו מחוץ ל-Formy. לזה יש את [בודק הקבצים](/tools/signature-verification), שגם הוא לא מבצע אימות קריפטוגרפי.',
  ],
  related: [
    { to: '/help/signing-round-signer-order', label: 'איך מגדירים סבב חתימות עם סדר חותמים' },
    { to: '/help/export-responses-to-excel', label: 'איך מייצאים תשובות לאקסל' },
  ],
}
