/**
 * @fileoverview Page provenance for /changelog and its monthly digests (SEO +
 * GEO plan items #2 and #33), in the record shape every marketing page uses
 * (client/data/seo/page-provenance.js spreads it in).
 *
 * Kept out of client/data/changelog/ on purpose: the sitemap dates /changelog
 * by that folder and each digest by its own month file, so a re-check recorded
 * here never moves a page's lastmod.
 *
 *   capabilities  every capability id the page's entries name (their plan line
 *                 and links depend on them)
 *   lastVerified  the day the month's entries were last checked against the
 *                 history of main, the deploy-prod runs that shipped each change
 *                 and the live feature flags; null for a month nobody checked
 *
 * 2026-10-17: every entry of August, September and October (through 2026-10-16)
 * was checked against origin/main, the production deploys and
 * https://formy.co.il/api/content/feature-flags (version 22b720cfb). The claims
 * ledger is docs/seo/briefs/changelog/_batch-2026-10-17.md. The entries and
 * items dated 2026-10-17 describe changes that ship in the SEO + GEO single
 * push; they were checked against the code on the seo-geo-integration trunk
 * (da0881081) and the live flags (version ecc2f7e3d) before that push.
 *
 * 2026-10-18: the entry and items dated 2026-10-18 describe changes that ship
 * in the post-launch integration push (galtomer-post-launch-integration). They
 * were checked against the code on that branch and the live flags (version
 * 849260d54) before the push, and the rest of October against the changes it
 * brings: none of them contradicts an earlier entry.
 *
 * 2026-10-18, later: the entry ai-onboarding-video describes the
 * create-form-with-ai video, the screens that open it and the welcome message
 * that sends it, which ship in their own push
 * (galtomer-ai-onboarding-video-wiring). It was checked against the code on
 * that branch, the video's captions and YouTube upload, and the live flags
 * (version 81fe907bb: ai_features, auth.registration_phone required,
 * auth.whatsapp_welcome and auth.welcome_sms_fallback on) before the push.
 *
 * 2026-10-19: the entries running-numbers-continue-book and
 * summary-totals-breakdown describe the running-number settings and the
 * Summary tab's totals and breakdowns, which ship in their own push
 * (galtomer-running-numbers-summary-totals). They were checked against the
 * code on that branch (AutoNumberOptions.vue, api/app/Service/Forms/AutoNumber,
 * NumericStatsSummary.vue, NumericBreakdown.vue, FormSummaryService.php,
 * SubmissionReadQuery.php) and api/config/plans.php (generated_ids from Lite,
 * response_summary on every plan) before the push. The sentence that the number
 * prints on each response's PDF was checked against PdfDocumentModel.js
 * (buildPdfBlocks), which the server renderer shares, on 2026-10-19.
 *
 * 2026-10-19: the entry batch-fill describes the batch fill tab, its list,
 * rounds and AI card, which ship in their own push
 * (galtomer-batch-fill-from-a-saved-list), rebased onto main (ec5a218e1)
 * before its attested push, so its commits reach main unchanged. It was
 * checked against the code on that branch before the push; its date is the
 * deploy that ships it.
 *
 * 2026-10-19, re-cut: the video was re-cut screen-only (a title card, the same
 * product recording, an end card; no generated scene) with a new synthetic
 * narrator, and the entry's last sentence now says what that cut is made of.
 * It ships in its own push (galtomer-ai-onboarding-video-recut), checked
 * against the new cut's captions and render inputs, the code on that branch
 * and the live flags (version 25ce4ce1f: the same four switches on) before
 * the push. The rest of the entry still holds: the screens that open the
 * video, its place on /videos and the welcome message are unchanged, but for
 * the cut it sends.
 *
 * 2026-10-19, how-to videos: the entry screen-only-how-to-videos describes
 * the screen-only re-cuts of the ten other how-to videos and the welcome
 * messages that send them, which ship in their own push
 * (galtomer-ai-onboarding-video-recut). It was checked before the push
 * against:
 *   - the new cuts' captions and timelines
 *     (client/data/seo/how-to-videos.timeline.json): each is 8 to 13 seconds
 *     shorter, and the opening line and the "פתיחה" chapter are gone;
 *   - the welcome migration 2026_10_19_170000 and WelcomeSms (the SMS links
 *     the rule's own video);
 *   - the production welcome rules, read-only at 19:00: the template,
 *     signing, invitation, health declaration, rental agreement and work
 *     completion rules name the replaced vertical cuts;
 *   - the live flags (version b3cd7cf9f): auth.whatsapp_welcome and
 *     auth.welcome_sms_fallback on.
 *
 * 2026-11-10: the entries save-and-continue-later and
 * signed-pdf-to-every-party describe "שמירה והמשך אחר כך" and the signed PDF
 * a completed signing round now mails to every party. They ship first in
 * one stacked push (galtomer-continue-later-and-signed-copies), so they open
 * November, and were checked against the code on that branch before the push:
 *   - save-and-continue-later: docs/features/save-and-continue.mdx,
 *     client/lib/forms/save-for-later.js (10 questions on one page, 5 on a
 *     one-question-per-screen form, every multi-step form),
 *     SaveForLaterAction.vue, ResumeLinkNotice.vue,
 *     FormSubmissionSettings.vue, Form::offersSaveForLater (on by default,
 *     existing forms included; off with the protected preset, an update of
 *     a matching record or protected signing evidence), ResumeLinks.php
 *     (signatures never stored), ResumeLinkMail.php (email only), the
 *     30-day link in api/config/formy.php, and the draft status in the
 *     responses table, summary and export (FormSummary.vue,
 *     SubmissionExportWriter.php);
 *   - signed-pdf-to-every-party: docs/features/document-signing.mdx ("When
 *     the round ends"), SigningFlowBuilder.vue (the "בסיום הסבב" card),
 *     OutcomeRecipients.php, DeliverSignedCopiesJob.php, SigningNotifier.php,
 *     SigningOutcomeMail.php and its lines in api/resources/lang/he/messages.php
 *     (the completed_note they replace said a copy is available from the
 *     form's sender), and api/config/pdf.php (attachments up to 7 MiB, a
 *     7-day download link above that).
 * Plans: api/config/plans.php gives partial_submissions from Basic and the
 * signing flow on every plan, with no plan gate on the signed copy; the live
 * flags (version 844d3efca) give partial_submissions to Basic, Pro and
 * Enterprise only. Their date is the day the push was handed over for
 * release, and their evidence is the commit that carries both (11e8506c0).
 *
 * 2026-11-10: the entries workspace-brand-and-pdf-letterhead and
 * page-background-and-hebrew-fonts describe the workspace "מיתוג" tab, the
 * PDF letterhead, the page background and the five new Hebrew fonts. They
 * ship in the same push, from galtomer-brand-and-pdf-letterhead stacked on
 * galtomer-continue-later-and-signed-copies, and were checked against the
 * code on that branch before the push:
 *   - workspace-brand-and-pdf-letterhead: docs/features/brand-and-letterhead.mdx,
 *     client/components/workspaces/settings/Brand.vue (admins edit, other
 *     members see it), client/lib/forms/workspace-brand.js and
 *     api/app/Service/Forms/FormBrand.php (a form follows the brand while it
 *     keeps Formy's default for that setting; new forms, template copies
 *     included, start on it), BrandSourceLabel.vue ("מהמיתוג של הארגון",
 *     "חזרה למיתוג הארגון"), LetterheadEditor.vue ("קובץ מוכן" as an image or
 *     a one-page PDF, "כותרת ותחתית" from the logo, the organisation's name, a
 *     contact line and a rule), client/lib/forms/letterhead.js and
 *     client/lib/forms/pdf/buildPdfHtml.js (on every page, the signature
 *     record included), and LetterheadPreview.vue (drawn by
 *     PdfDocumentRenderer, the renderer the PDF is printed from);
 *   - page-background-and-hebrew-fonts: PageBackgroundEditor.vue and
 *     client/lib/forms/page-background.js (a colour, a gradient or an image
 *     with a focal point, brightness and a veil; the questions on a solid
 *     surface; "גוון תואם בדפי ה-PDF"), FormPageBackground.vue (nothing on a
 *     transparent form, the cover in one-question-per-screen mode), and
 *     client/lib/forms/form-typography.js with Form::FONT_FAMILIES (ten faces,
 *     the five new ones self-hosted in client/css/fonts.css).
 * Plans: api/config/plans.php gives remove_branding, the gate on the workspace
 * brand and the letterhead (WorkspaceController::saveBrandSettings and
 * FormBrand::effectiveBrand), to Lite and above; the background and the fonts
 * have no plan gate. Their date is the day the push was handed over for
 * release, and their evidence is that branch's feature commit (2ef6418b7); if
 * the push lands on a later day, or reaches main under another commit, both
 * move to what shipped.
 *
 * 2026-11-11: the entry signature-and-stamp describes "חתימה וחותמת", a
 * company stamp the signer adds and signs over in one signature field. It
 * ships in the same push, from galtomer-signature-and-stamp stacked on
 * galtomer-brand-and-pdf-letterhead, and was checked against the code on that
 * branch before the push: docs/features/signature-stamp.mdx; the field option
 * and the signing step's setting ("בלי חותמת", "רשות", "חובה"; "חותמת רשות",
 * "חותמת חובה") in he.json, FormSigningStep::stampMode and
 * SigningFlowBuilder.vue; the palette entry signature_stamp in
 * client/data/blocks_types.json (the stamp required); StampSourcePicker.vue
 * with client/lib/stamps/cleanStampPhoto.js (the paper removed on the device
 * from a light background, "התמונה המקורית" one tap away), StampMaker.vue
 * (the company's name, ח.פ. or ע.מ., an address, the shape and the ink) and
 * client/lib/stamps/rememberedStamp.js (kept on the device only when the
 * signer asks); SignatureStampComposer.vue and client/lib/stamps/placement.js
 * (drag, size and turn the stamp, then sign over it; full screen on a
 * phone); client/css/pdf.css .pdf-block__stamp-box (one box, 378px, about
 * 10 cm, nothing filled behind the signature) and the certificate's stamp
 * rows with their SHA-256 (SubmissionPdfRenderer.php,
 * SignatureStamps::certificateEntries); StoreFormSubmissionJob (stamps apply
 * only when the signer sends the form, never on an owner's edit or a batch
 * the owner fills); and the stamp rule in GenerateFormPrompt.php.
 * Plans: api/config/plans.php gives file_upload, the gate
 * (PlanPolicy::assertCanUseSignatureStamp), to Lite and above. Its date is
 * the day the push was handed over for release, and its evidence is that
 * branch's six commits; if the push lands on a later day, or reaches main
 * under other commits, both move to what shipped.
 *
 * 2026-11-26: the month was checked again against the deploy-prod runs
 * (helpful content rating of the same day). No deploy ran on 2026-11-10: the
 * four entries dated by their push's hand-over, and signature-and-stamp, first
 * went live in the run that finished at 2026-11-11T04:42Z (06:42 Israel time,
 * head 334301bcc, which contains 11e8506c0 and 2ef6418b7), so all five are
 * dated 2026-11-11 and the notes above that tie them to the hand-over no
 * longer set their date. The entry two-factor-code-paste describes pasting
 * the 2FA code (880d4bb66, narrowed by 48b4cbb26 and 892129c0b), checked
 * against client/components/global/OtpCodeInput.vue (a full pasted code
 * replaces what was typed and submits once; "הדבקת קוד" where the browser
 * can read the clipboard; the automatic read only with a granted permission
 * and only where a screen opts in), TwoFactorVerificationModal.vue and
 * TwoFactorEnableFlow.vue (they opt in) and TwoFactorCodeEntry.vue (disable
 * and recovery-code reset: never read by itself). It went live in the run
 * that finished at 2026-11-20T13:15Z (15:15 Israel time, head 48b4cbb26),
 * and two-factor auth has no plan gate.
 */

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'
import { CHANGELOG_MONTHS, CHANGELOG_PATH } from '../changelog/index.js'

/**
 * The commits on main that shipped each entry, by entry id: the fact-check
 * record behind its date (the first deploy-prod run that contained them, or
 * the first deploy after the switch they needed was turned on). Not rendered,
 * so it lives here and an evidence fix never re-dates a digest. Changes that
 * shipped in the SEO + GEO single push (2026-10-17) reached main as one
 * squashed commit; they are named by their commits on the seo-geo-integration
 * branch, which that commit contains. Changes that shipped in the post-launch
 * integration push (2026-10-18) are named by their commits on the branches it
 * integrated (galtomer-mcp-consent-fix, galtomer-post-launch-product-fixes),
 * which reached main as cherry-picks with the same changes and messages.
 */
export const CHANGELOG_EVIDENCE = Object.freeze({
  'two-factor-code-paste': ['880d4bb66', '48b4cbb26', '892129c0b'],
  'save-and-continue-later': ['11e8506c0'],
  'signed-pdf-to-every-party': ['11e8506c0'],
  // The feature commit of galtomer-brand-and-pdf-letterhead (see the
  // 2026-11-10 note above).
  'workspace-brand-and-pdf-letterhead': ['2ef6418b7'],
  'page-background-and-hebrew-fonts': ['2ef6418b7'],
  // The commits of galtomer-signature-and-stamp (see the 2026-11-11 note
  // above).
  'signature-and-stamp': ['d14d359ec', '030fd51a4', '731fd6361', 'fcf3a34a3', '1036c7a33', '5968839da'],
  // Updated to the shipped commit when the push lands (see the note above).
  'screen-only-how-to-videos': ['5559be312'],
  'running-numbers-continue-book': ['3061a7a7f'],
  'summary-totals-breakdown': ['3061a7a7f'],
  'batch-fill': ['338985b03', '9c08005d7', '2bed8ba84', '372e60bd6', '830f34afc', 'eb3f6582e', '1fa9f92a7', '5cbc1cf2f', 'dc44b7e92', 'b462e23d5'],
  'ai-onboarding-video': ['7ff58e2c0', '2edc1dab0', 'b033e339c'],
  'ai-connection-simple-approval': ['23823fc36', '915ad11a0'],
  'sms-to-fixed-numbers': ['8171076cb'],
  'ai-connections-guide-current-steps': ['2e3a1532a', '270aeb5f8'],
  'document-studio-pilot': ['e710adf5d'],
  'templates-rebuilt': ['06c6ef652', 'd721a4166'],
  'template-videos': ['56ec5a028', '22b720cfb'],
  'ai-assistant-prepares-and-asks': ['71d8c828c', '4d24b4ec2', '4ab474ae5', '6e0208061'],
  'october-fixes': ['3e80acc31', '8066bf00d', '29f7f5273', '5b49881a3', 'feb211fe8', 'c29501f26', '53a167897', '187bba283', '19176f767', '8569614f7', '7f8eb3439', 'be730a3fb', 'b7a402128', '2872364ec', '07da36c73'],
  'morning-connect-by-approval': ['d6bab04a0', '40dbe8994'],
  'text-size-and-font': ['8216747cd'],
  'trial-by-one-click': ['f4f3da33e', '3209df9fb'],
  'ai-reads-more-file-types': ['d7e23cc2f', '1f56d6704'],
  'form-fixes-september': ['fc837b042', '29cf8b072', '93dca0c6e'],
  'basic-trial-14-days': ['b05beb8b7'],
  'connect-chatgpt-claude': ['f7844657a', '43e48a546'],
  'sign-original-pdf': ['bb93725d9'],
  'certificate-on-by-default': ['922b5917a'],
  'ai-several-files': ['0e24e4526', 'ad163bbf2', 'd938f4ad6'],
  'sheets-pick-from-drive': ['f7834b58b', '15cd6af7f'],
  'dashboard-find-replace-and-pdf': ['83ab92c0a', '445f849b9'],
  'signature-check-from-response': ['da78ce55c'],
  'ai-assistant-settings-and-emails': ['779f5b9cc', '75d2472be'],
  'cover-image-and-logo': ['cc58cdf89'],
  'drive-checked-uploads-and-sheets-links': ['9f67727cf', '6019e7096'],
  'sms-notifications': ['bf8bd1b11', '755add9c3'],
  'item-lists': ['8990b9049', '05a684176', '2485b3c2e'],
  'pdf-brand-colour': ['9b862aa54'],
  'sheets-numbers-and-item-rows': ['700f6fff5', '8769e673b'],
  'templates-september': ['087060b8f', '552379997'],
  'help-panel-and-integration-requests': ['9c169ec7a', '2618197f3'],
  'responses-screen-and-exports': ['4d2ae3002'],
  'facebook-sign-in': ['9007c3605', '47549d592'],
  'automation-and-api-section': ['075e0808f'],
  'google-drive-file-delivery': ['74035e7a7', 'e16f803d1'],
  'google-sign-in': ['d781477dc'],
  'new-form-creation-screen': ['85047008d', 'db4408a1b', 'fa1cb7740'],
  'paper-form-photo-to-form': ['1580615af'],
  'bot-protection-checkbox': ['9fed4ea7e', '61a4ae0b6'],
  'contacts-and-bulk-send': ['b9cd62423', 'e9141cf68', 'b589df71f'],
  'signing-rounds-every-plan': ['f1b496d57', '9fb08bd00', 'b948d9637'],
  'subscription-management': ['3d2eaaf57', '462e01e25', '0c50faaa0'],
  'audio-block': ['0ac47ee79', 'cc3aae34b', '97ea3767b'],
  'calculated-fields': ['d2ae24375', 'ce5d30e24'],
  'input-masks-option-images-auto-next': ['2b3e4cb4a', '9fc1e8803'],
})

/** The day each month's entries were last checked against production. */
export const CHANGELOG_MONTH_VERIFIED_AT = Object.freeze({
  '2026-08': '2026-10-17',
  '2026-09': '2026-10-17',
  '2026-10': '2026-10-19',
  '2026-11': '2026-11-26',
})

const record = (capabilities, lastVerified) => Object.freeze({
  capabilities: Object.freeze(capabilities),
  lastVerified,
  author: 'tomer-gal',
  approvedBy: STANDING_APPROVAL.approval,
})

const capabilitiesOf = (entries) => [...new Set(entries.flatMap((entry) => entry.capabilities || []))]
const months = CHANGELOG_MONTHS.filter((month) => month.entries?.length)
const verifiedDates = months.map((month) => CHANGELOG_MONTH_VERIFIED_AT[month.slug] ?? null)

/**
 * /changelog shows every month, so it counts as checked only on the oldest
 * month's check date, and as unchecked while any month is unchecked.
 */
const indexVerifiedAt = verifiedDates.includes(null) ? null : [...verifiedDates].sort()[0] ?? null

export const CHANGELOG_PROVENANCE = Object.freeze({
  [CHANGELOG_PATH]: record(capabilitiesOf(months.flatMap((month) => month.entries)), indexVerifiedAt),
  ...Object.fromEntries(months.map((month) => [
    `${CHANGELOG_PATH}/${month.slug}`,
    record(capabilitiesOf(month.entries), CHANGELOG_MONTH_VERIFIED_AT[month.slug] ?? null),
  ])),
})
