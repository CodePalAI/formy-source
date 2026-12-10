/**
 * @fileoverview The feature and tool pages that render Tomer Gal's byline, so
 * the work table on /authors/tomer-gal counts the pages he is responsible
 * for (docs/seo/decision-log/2026-11-27-authorship-narrow.md). Imported only
 * by pages/authors/tomer-gal.vue and its tests; test/unit/bylined-pages.test.ts
 * keeps each list equal to the page files that render rel="author".
 */
export const BYLINED_FEATURE_PAGES = Object.freeze([
  '/features/ai-assistants',
  '/features/ai-form-assistant',
  '/features/barcode-scanner-field',
  '/features/calculated-fields',
  '/features/conversion-tracking',
  '/features/digital-signature',
  '/features/form-access-controls',
  '/features/google-drive-integration',
  '/features/morning-integration',
  '/features/paper-form-to-digital',
  '/features/prefilled-links',
  '/features/privacy-compliance',
  '/features/quote-acceptance',
  '/features/repeatable-items',
  '/features/responses-and-exports',
  '/features/save-and-resume',
  '/features/send-for-signature',
  '/features/sms-notifications',
])

export const BYLINED_TOOL_PAGES = Object.freeze([
  '/tools/signature-maker',
  '/tools/signature-verification',
  '/tools/tax-credit-points-calculator',
])
