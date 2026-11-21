// The figures inside the text of template pages (docs/seo/images/README.md,
// "Figures inside template pages"), by page. Each sits in the section of the
// page's description whose heading it names (`section`): at the section's end,
// or just past the element of the section whose words hold `after`. Each is a
// capture of the product (a still cut to `crop`) or a diagram, never a phone:
// the page shows its own form's phone figure already. The rest is as for the
// figures inside blog posts (page-image-cards/blog.js): `alt`, `caption`, an
// optional `link`, and the words of the page the figure shows (`quotes`).
//
// scripts/seo/page-images/families/blog-figures.mjs checks every entry
// against the page's text as the repository gives it, so only a page whose
// description comes from the repository (data/templates/pages/<slug>.json, or
// an owned content file) can list figures here.
export const templatePageFigures = Object.freeze({
  '/templates/form-250': {
    figures: [
      {
        id: 'three-forms',
        section: 'עצמאי שנפגע בעבודה: טופס 283',
        diagram: 'work-injury-forms',
        alt: 'תרשים השוואה. טופס 250: המעסיק ממלא וחותם, והעובד מציג אותו בקופת החולים. טופס 283: העצמאי ממלא, חותם ומוסר לקופת החולים. טופס 284: המעסיק ממלא וחותם, ובתביעה של עצמאי ממלא אותו התובע עצמו',
        caption: 'תרשים של שלושת הטפסים לפי העמוד הזה: בל/250 ובל/283 הם לטיפול הרפואי הראשוני, של שכיר ושל עצמאי, ובל/284 שייך לתביעה לדמי פגיעה בטופס בל/211.',
        quotes: [
          'טופס 250 הוא ההפניה לטיפול הרפואי הראשוני',
          'המעסיק או מי שהוא מינה ממלא את הטופס על כל פרטיו',
          'חותם עליו המעסיק או בא כוחו המוסמך',
          'והעובד מאשר בחתימתו את פרטי התאונה בחלק 3',
          'שהמעסיק ממלא, חותם ומוסר לעובד שכיר שנפגע בתאונת עבודה',
          'עובד שכיר פונה לקופה שבה הוא חבר עם טופס בל/250',
          'עם הטופס העובד פונה לקופת החולים שבה הוא חבר',
          'יש לו טופס משלו לטיפול רפואי ראשוני: בל/283',
          'על העובד העצמאי למלא את הטופס על כל פרטיו ולמסור אותו לקופת החולים בה הוא חבר',
          'הטופס הולך לקופת החולים, לא לביטוח הלאומי',
          'בהצהרה שבטופס הוא מאשר זאת בחתימתו',
          'בביטוח הלאומי זה טופס בל/284, "הצהרת המעסיק על פגיעה בעבודה"',
          'הטופס "מיועד לעובד השכיר", והמעסיק ממלא אותו וחותם עליו',
          'בתביעה של עצמאי, לפי הכותרת שבטופס, ממלא אותו התובע עצמו',
          'טופס 284 שייך לתביעה לדמי פגיעה, שהעובד מגיש בטופס בל/211',
          'לתביעה מקוונת, או לתביעה בנייר שחסר בה מידע, מצרפים את הצהרת המעסיק בטופס בל/284',
        ],
      },
    ],
  },
  '/templates/form-501': {
    figures: [
      {
        id: 'employer-phone',
        section: 'מה התבנית ב-Formy עושה, ומה לא',
        after: 'התבנית אוספת אותם בטופס אחד שהמעסיק ממלא גם מהנייד',
        capture: 'form-501-phone',
        crop: { x: 0, y: 116, width: 390, height: 696 },
        alt: 'הטופס מהתבנית בטלפון, ממולא בפרטים לדוגמה: סוג האישור הצבאי הוא "טופס 3010", בפירוט השכר נראות ארבע מתוך שש השורות, 10,000 ש"ח בכל אחת, ובצירוף המסמכים הועלו שני קבצים לדוגמה, אישור שירות ותלוש שכר',
        caption: 'צילום מסך מ-14.11.2026 של הטופס מהתבנית בטלפון, עם פרטים בדויים: סוג האישור הצבאי, השכר בחודשים שקדמו לשירות, ואישור שירות ותלוש שכר לדוגמה שהועלו מהנייד. העלאת קבצים דורשת מסלול לייט ומעלה.',
        quotes: [
          'התבנית אוספת אותם בטופס אחד שהמעסיק ממלא גם מהנייד',
          'פירוט השכר בחודשים שקדמו לשירות, אישור השירות ותלושי השכר',
          'העלאת קבצים זמינה ממסלול לייט',
        ],
      },
      {
        id: 'claim-response',
        section: 'מה התבנית ב-Formy עושה, ומה לא',
        capture: 'form-501-response',
        crop: { x: 274, y: 118, width: 390, height: 563 },
        alt: 'חלון פרטי התגובה ב-Formy עם תביעה לדוגמה: תאריכי השירות, 21 ימי שירות, אישור צבאי מסוג "טופס 3010", פירוט השכר בשש שורות של 10,000 ש"ח לחודש, ושני הקבצים שהמעסיק העלה',
        caption: 'צילום מסך מ-14.11.2026 של קטע מאותה תביעה בדויה כפי שהיא מגיעה ב-Formy: תגובה נפרדת עם הפרטים שהמעסיק מילא, והקבצים שהעלה מצורפים אליה.',
        quotes: [
          'כל תביעה מגיעה כתגובה נפרדת עם הקבצים שהמעסיק העלה',
        ],
      },
      {
        id: 'claim-pdf',
        section: 'מה התבנית ב-Formy עושה, ומה לא',
        capture: 'form-501-pdf',
        crop: { x: 446, y: 614, width: 390, height: 352 },
        alt: 'קטע מ-PDF של תביעה לדוגמה שהופק ב-Formy: תחת "נתוני שכר (החודשים שקדמו לשירות)" שש שורות של שכר חודשי, 10,000 ש"ח בכל אחת, ותחת "צירוף מסמכים" שמות שני הקבצים שצורפו',
        caption: 'קטע מ-PDF שהופק ב-Formy ב-14.11.2026 מאותה תביעה בדויה: פירוט השכר ושמות הקבצים שצורפו. PDF כזה אפשר להפיק מכל תגובה, בכל המסלולים.',
        quotes: [
          'ובכל המסלולים אפשר להפיק ממנה PDF עם כל הפרטים',
        ],
      },
    ],
  },
})
