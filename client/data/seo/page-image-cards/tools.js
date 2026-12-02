// Share cards of the tools pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules.
export default {
  '/tools': {
    kicker: 'כלים',
    headline: 'מחשבונים ומחוללים שרצים בדפדפן',
    sub: 'מחולל חתימה, בדיקת חתימה, מחולל הצעת מחיר ומחשבוני מס ושכר',
  },
  '/tools/price-quote-generator': {
    kicker: 'כלים',
    headline: 'מחולל הצעת מחיר עם הורדה כ-PDF',
    sub: 'ממלאים פרטי עסק, לקוח ופריטים, והמע״מ וההנחה מחושבים אוטומטית',
  },
  '/tools/signature-maker': {
    kicker: 'כלים',
    headline: 'מחולל חתימה גרפית בציור או בהקלדה',
    visual: {
      shot: '/img/tools/signature-maker-desktop-mouse-he.jpg',
      alt: 'מחולל החתימה במצב ציור: חתימה על רקע משובץ, בחירת צבע ועובי והורדה כ-PNG שקוף',
      crop: [142, 236, 1013, 534],
    },
  },
  '/tools/signature-verification': {
    kicker: 'כלים',
    headline: 'בדיקת חתימה דיגיטלית: זיהוי ראשוני',
    sub: 'מחפשת בקובץ סימנים אפשריים לחתימה, ישירות בדפדפן. בדיקה ראשונית בלבד',
  },
  '/tools/tax-credit-points-calculator': {
    kicker: 'כלים',
    headline: 'מחשבון נקודות זיכוי לטופס 101',
    sub: 'מסמנים מין וילדים ומקבלים את הנקודות, את הסעיפים בחלק ח ואת שוויין',
  },
  '/tools/work-hours-calculator': {
    kicker: 'כלים',
    headline: 'מחשבון שעות עבודה ושעות נוספות',
    sub: 'מזינים כניסה, יציאה והפסקה ומקבלים שעות נטו, שעות נוספות וערך שכר',
  },
}
