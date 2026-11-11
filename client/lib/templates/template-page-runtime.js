// What /templates/{slug} runs for a template that has a video, a page override
// or a cover file. useTemplatePageExtras loads this module only for such a
// page, so the shared page chunk, and every page without extras, carries
// none of it.

export {
  applyEnhancedConfigOverride,
  applyHowToOverride,
  applyStructuredDataOverride,
  applyTemplatePageOverride,
  mergeCitations,
  officialSourceIsBasedOn,
  officialSourceUrlRemap,
  ownedDefinedTermSet,
  ownedEnhancedConfig,
  ownedHowTo,
  ownedSectionsItemList,
  remapJsonLdStrings,
  resolveOfficialSource,
  templateSourceCitations,
} from './template-page-override.js'
export { buildTemplateVideoObject } from './template-video-data.js'
export {
  applyTemplateCover,
  TEMPLATE_COVER_HERO_SIZES,
  TEMPLATE_COVER_IMAGE_SIZE,
  templateCoverOgImage,
  templateCoverPicture,
} from './template-cover.js'
export { TEMPLATE_VIDEO_PORTRAIT_MEDIA, templateMediaConfig, templatePosterUrls } from './template-media.js'
// A cover is a generated still, and its files say so in IPTC
// (scripts/template-videos/build-cover.mjs). The page repeats it in its primary
// image's JSON-LD and in its provenance note (SEO + GEO plan item #6).
export { COVER_AI_DISCLOSURE, SCHEMA_DIGITAL_SOURCE_TYPE } from '../seo/ai-media.js'
export { israelMidnightIso } from '../video/media-time.js'
