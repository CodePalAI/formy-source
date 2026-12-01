/**
 * @fileoverview Real screenshots of the "built with" chips on a template page
 * (SEO + GEO plan item #10), shown on /templates (until 26 Nov 2026 on
 * /features/form-templates, which merged there).
 *
 * Captured on 2026-10-16 from a local run of Formy on the seo-geo-integration
 * trunk (d21b74222), Chromium in Hebrew at 1440×900 and 390×844, both at 2x:
 * the section "מה כבר בנוי בטופס" of /templates/rental-agreement-form-template,
 * a public template page, so the picture holds no one's data. The cookie notice
 * and the floating help button were hidden for the shot.
 *
 * Metadata is stripped from every file. /img/** is served as immutable, so new
 * bytes need new file names. Each shot is WebP with a JPEG fallback, at the
 * width and height declared here (client/test/unit/template-built-with-screenshots.test.ts
 * checks both).
 */

export const TEMPLATE_BUILT_WITH_SCREENSHOTS_CAPTURED_AT = '2026-10-16'

/** The template page the shots show. */
export const TEMPLATE_BUILT_WITH_SCREENSHOT_PAGE = '/templates/rental-agreement-form-template'

const shot = (name, width, height) => Object.freeze({
  webp: `/img/product/${name}.webp`,
  jpg: `/img/product/${name}.jpg`,
  width,
  height,
})

export const TEMPLATE_BUILT_WITH_SCREENSHOTS = Object.freeze({
  // A desktop browser; the phone shot replaces it below 640px.
  desktop: shot('template-built-with-he', 1600, 361),
  phone: shot('template-built-with-phone-he', 780, 666),
  // One alt for both: the same section, in a row or stacked.
  alt: 'הקטע "מה כבר בנוי בטופס" בעמוד התבנית של חוזה שכירות ב-Formy: המשפט "היכולות של Formy שהטופס בתבנית הזו כבר משתמש בהן. הן מגיעות איתו כשמשתמשים בתבנית, ואפשר לשנות כל אחת מהן בעורך." ושלושה קישורים: "שדות חתימה", "העלאת קבצים · לייט ומעלה" ו"PDF להורדה בעמוד התודה".',
  caption: 'בעמוד של כל תבנית כתוב מה כבר בנוי בטופס שלה, וליד כל יכולת המסלול שהיא דורשת כשהיא לא בחינמי. כל יכולת מקשרת לעמוד שמסביר אותה. צילום מסך מעמוד התבנית של חוזה שכירות.',
})
