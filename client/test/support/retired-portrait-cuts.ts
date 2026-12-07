// Vertical cuts the WhatsApp welcome sent before a newer cut replaced them,
// kept for one release: the API migration that moves the rules can run before
// every new client task serves the new files, and a welcome sent just before
// it still names the old one. Remove each with the release after, with its
// poster and captions, once production names it in no welcome rule, and move
// it to REMOVED_PORTRAIT_CUTS.
export const RETIRED_PORTRAIT_CUTS: string[] = []

// Replaced vertical cuts that are gone. The suite keeps them out of public/,
// the catalog, the welcome rules the migrations leave and the client's test
// fixtures.
// - The ten how-to videos' cuts with generated scenes, replaced by their
//   screen-only cuts on 2026-10-19
//   (2026_10_19_170000_point_whatsapp_welcome_rules_at_screen_only_how_to_videos.php),
//   removed on 2026-10-24.
export const REMOVED_PORTRAIT_CUTS = [
  'registration-form-from-scratch-portrait.2f0fdb8e',
  'form-with-signature-from-template-portrait.e34ec0b3',
  'send-form-for-signature-whatsapp-portrait.45e799a4',
  'signing-round-rental-agreement-portrait.a4005db5',
  'digital-health-declaration-portrait.a7fb725e',
  'view-responses-download-pdf-portrait.52de5422',
]
