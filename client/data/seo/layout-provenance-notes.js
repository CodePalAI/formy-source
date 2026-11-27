/**
 * @fileoverview Feature pages whose own component does not render
 * <ContentProvenanceNote>, with the date the note shows, if any. The
 * default layout shows the note for them above the site footer
 * (components/global/LayoutProvenanceNote.vue), so every product page says how
 * it was written and who approved it (docs/seo/page-brief-and-definition-of-done.md, WHO-2 and H2).
 *
 * A page shows one date. Where the page already shows its updated date
 * (PageUpdatedNote or its own "עודכן לאחרונה" line), the value is null and the
 * note carries no date: it says only who wrote the page, that AI tools helped
 * with the draft and research, and that he edited and approved it. Otherwise the value mirrors `lastVerified` in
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
  '/features/crm-integration': null,
  '/features/custom-domain': null,
  '/features/digital-signature': null,
  '/features/document-studio': null,
  '/features/email-notifications': null,
  '/features/embed-forms': null,
  '/features/file-upload': null,
  '/features/form-analytics': null,
  '/features/form-branding': null,
  '/features/form-templates': null,
  '/features/google-sheets-integration': null,
  '/features/hebrew-rtl-forms': null,
  '/features/monday-integration': null,
  '/features/multi-step-forms': null,
  '/features/notion-integration': null,
  '/features/payment-forms': null,
  '/features/pdf-export': null,
  '/features/privacy-compliance': '2026-10-16',
  '/features/qr-code-forms': null,
  '/features/quiz-builder': null,
  '/features/repeatable-items': null,
  '/features/send-for-signature': null,
  '/features/slack-integration': null,
  '/features/sms-notifications': null,
  '/features/team-collaboration': null,
  '/features/unlimited-responses': null,
  '/features/webhooks': null,
  '/features/white-label': null,
  '/features/zapier-make-integration': null,
})

/** The check date ('YYYY-MM-DD' or null) for a path, or undefined when the layout shows no note there. */
export function layoutProvenanceNoteFor(path) {
  const key = String(path || '').split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  return Object.hasOwn(LAYOUT_PROVENANCE_NOTES, key) ? LAYOUT_PROVENANCE_NOTES[key] : undefined
}
