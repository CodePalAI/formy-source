/**
 * The font families a PDF can draw, and the weights of each.
 *
 * Every family here is bundled with the app under public/fonts/pdf and
 * embedded into the document (pdfFonts.js), so the renderer never fetches a
 * font. scripts/fetch-pdf-fonts.mjs downloads exactly this list from Google
 * Fonts, every script subset included, and regenerates
 * pdfFontManifest.generated.js; a unit test fails when the two drift apart.
 *
 * `BASE_PDF_FONT_FAMILIES` is what every document draws: Rubik for the body
 * (Hebrew and Latin), Heebo and Inter as its fallbacks for scripts Rubik
 * lacks, and JetBrains Mono for ids, hashes and timestamps. The curated form
 * fonts follow, so a form printing in its own face embeds that one too.
 */

import { FORM_FONTS, PDF_WEIGHTS } from '../form-typography.js'

export const BASE_PDF_FONT_FAMILIES = Object.freeze([
  Object.freeze({ family: 'Rubik', weights: PDF_WEIGHTS }),
  Object.freeze({ family: 'Heebo', weights: PDF_WEIGHTS }),
  Object.freeze({ family: 'Inter', weights: PDF_WEIGHTS }),
  Object.freeze({ family: 'JetBrains Mono', weights: '500' }),
])

const curatedFamilies = FORM_FONTS
  .filter(font => font.value !== null)
  .map(font => Object.freeze({ family: font.family, weights: font.pdfWeights || PDF_WEIGHTS }))

/** Every bundled family, base first, each once. */
export const PDF_FONT_SPECS = Object.freeze([
  ...BASE_PDF_FONT_FAMILIES,
  ...curatedFamilies.filter(spec => !BASE_PDF_FONT_FAMILIES.some(base => base.family === spec.family)),
])
