/**
 * @fileoverview How Formy says which of its media were made with generative AI
 * (SEO + GEO plan item #6).
 *
 * What is AI-made on the site, as of 2026-10-19
 * (docs/seo/decision-log/2026-10-16-ai-disclosure-and-iptc.md):
 *   - Template covers: a generated still (the template-videos kit). Every file
 *     carries IPTC `trainedAlgorithmicMedia` (scripts/template-videos/build-cover.mjs).
 *   - Template video posters: a generated photo under Formy's badge and headline.
 *   - The template videos: a real screen recording of Formy, between a
 *     generated opening and closing scene, narrated by a synthetic voice.
 *     From 2026-10-19 they are re-cut screen-only, a batch at a time: a
 *     re-cut one's data file says `screenOnly: true`, and its poster has no
 *     generated photo.
 *   - The how-to videos are screen-only (the AI onboarding video since
 *     2026-10-18, the other ten since 2026-10-19): title cards around the
 *     recording, the voice their only generated part, and posters with no
 *     generated photo.
 * Product screens are never generated: every screenshot and every product
 * frame in a video is a capture of the running product.
 *
 * Google asks for context on how content was made, including image metadata
 * (https://developers.google.com/search/docs/fundamentals/using-gen-ai-content),
 * and reads the IPTC Digital Source Type from an image file
 * (https://developers.google.com/search/docs/appearance/structured-data/image-license-metadata#iptc-photo-metadata).
 * The JSON-LD repeats the same code through schema.org `digitalSourceType`,
 * next to visible text that says the same thing.
 *
 * Plain ESM with no imports, so build scripts can read it too.
 */

const IPTC_BASE = 'http://cv.iptc.org/newscodes/digitalsourcetype/'

/**
 * IPTC NewsCodes "Digital Source Type"
 * (https://cv.iptc.org/newscodes/digitalsourcetype/), the codes Formy uses.
 */
export const IPTC_DIGITAL_SOURCE_TYPE = Object.freeze({
  // "Created using Generative AI": a template cover.
  trainedAlgorithmicMedia: `${IPTC_BASE}trainedAlgorithmicMedia`,
  // "Composite including generative AI elements": a video poster (a generated
  // photo with Formy's badge and headline on it), and a video (a real screen
  // recording between generated scenes, with a synthetic voice; a screen-only
  // cut is still a composite, because its voice is generated).
  compositeSynthetic: `${IPTC_BASE}compositeSynthetic`,
})

/** The same codes as schema.org `IPTCDigitalSourceEnumeration` members. */
export const SCHEMA_DIGITAL_SOURCE_TYPE = Object.freeze({
  trainedAlgorithmicMedia: 'https://schema.org/TrainedAlgorithmicMediaDigitalSource',
  compositeSynthetic: 'https://schema.org/CompositeSyntheticDigitalSource',
})

/**
 * One XMP packet whose only statement is the IPTC digital source type, as
 * build-cover.mjs writes it. The begin attribute holds a byte order mark, as
 * XMP requires.
 */
export function digitalSourceTypeXmp(code) {
  const uri = IPTC_DIGITAL_SOURCE_TYPE[code]
  if (!uri) throw new Error(`unknown IPTC digital source type "${code}"`)
  return [
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    + '<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"'
    + ` Iptc4xmpExt:DigitalSourceType="${uri}"/></rdf:RDF></x:xmpmeta>`,
    '<?xpacket end="r"?>',
    '',
  ].join('\n')
}

/**
 * What a template video is made of, said where the video plays and in its
 * VideoObject and sitemap description. The template-videos kit narrates every
 * cut with a synthetic voice and opens and closes it with generated scenes of
 * generated people; the product part is a screen recording on a demo
 * workspace. A how-to video with no generated scene says
 * SCREEN_ONLY_VIDEO_AI_DISCLOSURE instead (videoAiDisclosure).
 */
export const VIDEO_AI_DISCLOSURE = 'הקריינות בסרטון היא קול סינתטי שנוצר ב-AI, וגם סצנות הפתיחה והסיום, כולל האנשים שבהן, נוצרו ב-AI. המסכים של Formy בסרטון הם הקלטה אמיתית של המוצר, עם נתוני הדגמה.'

/**
 * The same, for a cut with no generated scene: title cards around the screen
 * recording, so the voice is the only AI-made part (`screenOnly` in
 * data/seo/how-to-videos.catalog.js).
 */
export const SCREEN_ONLY_VIDEO_AI_DISCLOSURE = 'הקריינות בסרטון היא קול סינתטי שנוצר ב-AI. המסכים של Formy בסרטון הם הקלטה אמיתית של המוצר, עם נתוני הדגמה.'

/** The disclosure that is true of this video. */
export function videoAiDisclosure(video) {
  return video?.screenOnly ? SCREEN_ONLY_VIDEO_AI_DISCLOSURE : VIDEO_AI_DISCLOSURE
}

/** A video's description followed by the disclosure, for search and players. */
export function withVideoAiDisclosure(description, disclosure = VIDEO_AI_DISCLOSURE) {
  const text = String(description || '').replace(/\s+/g, ' ').trim()
  if (!text) return disclosure
  return `${/[.!?:]$/.test(text) ? text : `${text}.`} ${disclosure}`
}

/**
 * The disclosure under a list of videos (the template videos of an industry
 * hub), true of every video in it: some may be screen-only and some not.
 */
export function videosAiDisclosure(videos) {
  const list = Array.isArray(videos) ? videos : []
  const screenOnly = list.filter((video) => video?.screenOnly).length
  const scenes = screenOnly === 0
    ? ', וגם סצנות הפתיחה והסיום, כולל האנשים שבהן, נוצרו ב-AI'
    : screenOnly < list.length ? ', ובחלקם גם סצנות הפתיחה והסיום, כולל האנשים שבהן, נוצרו ב-AI' : ''
  return `בסרטונים האלה הקריינות היא קול סינתטי שנוצר ב-AI${scenes}. המסכים של Formy בהם הם הקלטה אמיתית של המוצר, עם נתוני הדגמה.`
}

/** Said on a template page whose hero is a generated cover. */
export const COVER_AI_DISCLOSURE = 'התמונה בראש העמוד נוצרה ב-AI.'
