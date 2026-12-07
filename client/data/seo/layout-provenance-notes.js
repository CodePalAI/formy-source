/**
 * @fileoverview Feature pages whose own component does not render
 * <ContentProvenanceNote>, with the date the note shows, if any. The
 * default layout shows the note for them above the site footer
 * (components/global/LayoutProvenanceNote.vue), so every product page says how
 * it was written (docs/seo/page-brief-and-definition-of-done.md, WHO-2 and H2).
 *
 * A page shows one date. Where the page already shows its updated date
 * (PageUpdatedNote or its own "עודכן לאחרונה" line), the value is null and the
 * note carries no date: it says only how the page was written. A page in
 * LAYOUT_NOTE_BYLINE_PAGES renders Tomer Gal's byline, so its note says he is
 * responsible for the page and AI tools helped with the draft and research
 * (R); every other page's note says it was written with AI assistance (I)
 * (docs/seo/decision-log/2026-11-27-authorship-narrow.md). Otherwise the value mirrors `lastVerified` in
 * data/seo/page-provenance.js, which stays the source: that module imports half
 * the site's catalogs, and the layout is in every page's bundle.
 * test/unit/aeo-page-provenance-note.test.ts fails when a value breaks that
 * rule, when a page listed here renders its own note (it would show twice), or
 * when a feature page shows neither.
 */
export const LAYOUT_PROVENANCE_NOTES = Object.freeze({
  '/features/accessibility': '2026-10-16',
  '/features/ai-assistants': null,
  '/features/ai-form-builder': null,
  '/features/anti-spam-captcha': null,
  '/features/appointment-booking': null,
  '/features/approval-workflow': null,
  '/features/calculated-fields': null,
  '/features/conditional-logic': null,
  '/features/custom-domain': null,
  '/features/digital-signature': null,
  '/features/document-studio': null,
  '/features/email-notifications': null,
  '/features/embed-forms': null,
  '/features/file-upload': null,
  '/features/form-analytics': null,
  '/features/google-sheets-integration': null,
  '/features/hebrew-rtl-forms': null,
  '/features/multi-step-forms': null,
  '/features/payment-forms': null,
  '/features/pdf-export': null,
  '/features/privacy-compliance': '2026-10-16',
  '/features/qr-code-forms': null,
  '/features/quiz-builder': null,
  '/features/repeatable-items': null,
  '/features/send-for-signature': null,
  '/features/sms-notifications': null,
  '/features/team-collaboration': null,
  '/features/webhooks': null,
  '/features/white-label': null,
  '/features/zapier-make-integration': null,
})

/**
 * The layout-noted pages that render Tomer Gal's byline in their own
 * component. test/unit/authorship-notes.test.ts keeps this list equal to the
 * listed pages whose source has a rel="author" byline.
 */
export const LAYOUT_NOTE_BYLINE_PAGES = Object.freeze([
  '/features/ai-assistants',
  '/features/calculated-fields',
  '/features/digital-signature',
  '/features/privacy-compliance',
  '/features/repeatable-items',
  '/features/send-for-signature',
  '/features/sms-notifications',
])

/** The check date ('YYYY-MM-DD' or null) for a path, or undefined when the layout shows no note there. */
export function layoutProvenanceNoteFor(path) {
  const key = String(path || '').split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  return Object.hasOwn(LAYOUT_PROVENANCE_NOTES, key) ? LAYOUT_PROVENANCE_NOTES[key] : undefined
}

/** Whether the layout's note on a path is R (the page renders his byline). */
export function layoutNoteHasByline(path) {
  const key = String(path || '').split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  return LAYOUT_NOTE_BYLINE_PAGES.includes(key)
}
