/**
 * @fileoverview Page provenance for marketing pages whose text lives in their
 * own component file: the static pages in `STATIC_MARKETING_SITEMAP_ENTRIES`
 * and the `/integrations/*` setup guides (SEO + GEO plan item #2).
 *
 * Every record has the same four fields
 * (docs/seo/page-brief-and-definition-of-done.md, "Page provenance"):
 *
 *   capabilities  the ids of the capabilities whose state the page's claims
 *                 depend on, including a capability the page says is not
 *                 available. A manifest id (client/data/capabilities.js) when
 *                 there is one; otherwise a row id of the /features directory
 *                 (client/data/seo/capability-directory.js) or a
 *                 `CODE_CAPABILITIES` id below.
 *   lastVerified  'YYYY-MM-DD', the day the page's claims were last checked
 *                 against production, or null when nobody has checked them.
 *                 Never a publication or update date, and never a guess.
 *   author        an author id from client/data/authors.js.
 *   approvedBy    the approval, word for word (`STANDING_APPROVAL.approval`).
 *
 * Pages rendered from a catalog carry the same record in the catalog entry
 * (`provenance`, the line after `slug`): blog-posts.js, solution-pages.js,
 * comparison-pages.js and how-to-videos.catalog.js. Template pages and their
 * hubs follow a family rule, and /features reads the capability directory
 * (client/scripts/seo/page-provenance-inventory.mjs).
 *
 * Why this file rather than a field inside each page component: the sitemap
 * dates a static page by the git history of its .vue file, so a provenance edit
 * there would re-date the page without changing a word a reader sees. Records
 * here change no page file; catalog records are left out of the entries' dated
 * text by scripts/seo/lastmod-entry-parsers.mjs.
 *
 * The `lastVerified` of a /features/* page that renders no ContentProvenanceNote
 * of its own is mirrored in data/seo/layout-provenance-notes.js, which the
 * default layout reads to show the note; a test fails until both agree.
 *
 * Seeded on 2026-10-16:
 *   - /features/* and /integrations/*: the capability ids and the check date of
 *     the truth audit (docs/seo/audits/2026-10-truth-audit.json, plan item #1),
 *     its `code:` tags written as directory or CODE_CAPABILITIES ids;
 *     /features/ai-assistants, /features/calculated-fields,
 *     /features/repeatable-items, /features/prefilled-links,
 *     /features/quote-acceptance, /features/form-access-controls,
 *     /features/conversion-tracking, /features/ai-form-assistant,
 *     /features/responses-and-exports, /features/google-drive-integration,
 *     /features/barcode-scanner-field and /features/paper-form-to-digital from
 *     their own data modules (items #21, #12, #13, #14, #15, #16, #18, #20,
 *     #19, #22, #17 and #35);
 *     /features/sms-notifications and /authors/tomer-gal from their briefs
 *     (items #23 and #5); /integrations from its directory data (item #9);
 *     /changelog and its monthly digests from changelog-provenance.js (item
 *     #33, 2026-10-17); /about from FORMY_FACTS_REVIEWED_AT in
 *     lib/seo/formy-facts.js (item #41, 2026-10-17); /features/ai-form-builder,
 *     re-checked against production and its vendors' own pages on 2026-10-17
 *     (item #37, docs/seo/briefs/compare/_batch-2026-10-17-refresh.md §18).
 *   - Every other page: the capabilities its copy describes, and
 *     `lastVerified: null`, because no claims check of it is on record.
 *
 * The note says how a page was written: R on a page with Tomer Gal's
 * byline, I on the others, and his approval only from
 * data/seo/tomer-approvals.js (docs/seo/decision-log/2026-11-27-authorship-narrow.md).
 * `author` and `approvedBy` here are internal records that no page renders.
 * `lastVerified` is the day its claims were checked against the product, and
 * never stands for a legal, tax or other professional review.
 *
 * `npm run seo:provenance` reports drift against the manifest, the production
 * switches and the 180-day re-check window. It never fails a build.
 */

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'
import { AI_ASSISTANTS_CAPABILITIES, AI_ASSISTANTS_VERIFIED_AT } from './ai-assistants.js'
import { AI_FORM_ASSISTANT_CAPABILITIES, AI_FORM_ASSISTANT_VERIFIED_AT } from './ai-form-assistant.js'
import { BARCODE_SCANNER_FIELD_CAPABILITIES, BARCODE_SCANNER_FIELD_VERIFIED_AT } from './barcode-scanner-field.js'
import { CALCULATED_FIELDS_CAPABILITIES, CALCULATED_FIELDS_VERIFIED_AT } from './calculated-fields.js'
import { CHANGELOG_PROVENANCE } from './changelog-provenance.js'
import { FORM_ACCESS_CONTROLS_CAPABILITIES, FORM_ACCESS_CONTROLS_VERIFIED_AT } from './form-access-controls.js'
import { GOOGLE_DRIVE_CAPABILITIES, GOOGLE_DRIVE_VERIFIED_AT } from './google-drive-integration.js'
import { MORNING_INTEGRATION_CAPABILITIES, MORNING_INTEGRATION_VERIFIED_AT } from './morning-integration.js'
import { CONVERSION_TRACKING_CAPABILITIES, CONVERSION_TRACKING_VERIFIED_AT } from './conversion-tracking.js'
import { INTEGRATIONS_DIRECTORY_CAPABILITIES, INTEGRATIONS_DIRECTORY_VERIFIED_AT } from '../integrations/directory.js'
import { PREFILLED_LINKS_CAPABILITIES, PREFILLED_LINKS_VERIFIED_AT } from './prefilled-links.js'
import { PAPER_FORM_CAPABILITIES, PAPER_FORM_VERIFIED_AT } from './paper-form-to-digital.js'
import { QUOTE_ACCEPTANCE_CAPABILITIES, QUOTE_ACCEPTANCE_VERIFIED_AT } from './quote-acceptance.js'
import { REPEATABLE_ITEMS_CAPABILITIES, REPEATABLE_ITEMS_VERIFIED_AT } from './repeatable-items.js'
import { RESPONSES_AND_EXPORTS_CAPABILITIES, RESPONSES_AND_EXPORTS_VERIFIED_AT } from './responses-and-exports.js'
import {
  SIGNATURE_MAKER_CAPABILITIES,
  SIGNATURE_MAKER_VERIFIED_AT,
  SIGNATURE_VERIFICATION_CAPABILITIES,
  SIGNATURE_VERIFICATION_VERIFIED_AT,
} from './signature-tools.js'
import {
  PRICE_QUOTE_CAPABILITIES,
  PRICE_QUOTE_VERIFIED_AT,
  TOOLS_HUB_CAPABILITIES,
  TOOLS_HUB_VERIFIED_AT,
  WORK_HOURS_CAPABILITIES,
  WORK_HOURS_VERIFIED_AT,
} from './tools-pages.js'
import { INTEGRATION_GUIDE_PROVENANCE, TRUTH_AUDIT_CHECKED_ON } from './integration-guide-provenance.js'
import { HELP_CENTER_VERIFIED_AT, helpCenterCapabilities } from '../help/catalog.js'
import { GUIDES_VERIFIED_AT, guidesCapabilities } from '../guides/catalog.js'
import { DEVELOPERS_VERIFIED_AT, developerDocsCapabilities } from '../developers/catalog.js'
import { FORMY_FACTS_REVIEWED_AT } from '../../lib/seo/formy-facts.js'

const record = (capabilities, lastVerified) => Object.freeze({
  capabilities: Object.freeze(capabilities),
  lastVerified,
  author: 'tomer-gal',
  approvedBy: STANDING_APPROVAL.approval,
})

const audited = (capabilities) => record(capabilities, TRUTH_AUDIT_CHECKED_ON)
const unchecked = (capabilities) => record(capabilities, null)

/**
 * Shipped capabilities that pages describe but neither the manifest nor the
 * /features directory records. Each names the code that proves it, and its
 * gates in the manifest's vocabulary, so the drift report can tell when one is
 * switched off. Prefer giving a capability a manifest entry (the in-product
 * assistant then learns it too) and deleting it here.
 */
export const CODE_CAPABILITIES = Object.freeze([
  {
    id: 'payment-field',
    name: 'Payment block in a form (Stripe Connect)',
    gates: [{ deployment: 'payments' }],
    evidence: ['client/components/forms/heavy/PaymentInput.client.vue'],
  },
  {
    id: 'whatsapp-sending',
    name: 'Formy sending WhatsApp messages to respondents or signers',
    gates: [{ deployment: 'whatsapp' }],
    evidence: ['api/app/Services/Messaging/MessageDispatcher.php', 'api/app/Services/Messaging/Drivers/MetaCloudProvider.php'],
  },
  {
    id: 'submission-attribution',
    name: 'UTM source, medium and campaign stored with each response',
    gates: [],
    evidence: ['api/app/Service/Forms/SubmissionAttribution.php'],
  },
  {
    id: 'form-import',
    name: 'Importing an existing Google Forms, Typeform, Tally or Fillout form',
    gates: [],
    evidence: ['client/lib/forms/detect-form-import-source.js', 'api/app/Service/Forms/Import/FormImportService.php'],
  },
  {
    id: 'two-factor-auth',
    name: 'Two-factor authentication on the form owner\'s account',
    gates: [],
    evidence: ['client/components/users/settings/two-factor-auth/Index.vue', 'api/app/Models/Traits/SerializesTwoFactorAuthentication.php'],
  },
  {
    id: 'custom-smtp',
    name: 'Sending form emails through the workspace\'s own SMTP server',
    gates: [{ feature: 'custom_smtp' }],
    evidence: ['client/components/workspaces/settings/Emails.vue'],
  },
  {
    id: 'custom-code',
    name: 'Custom code in a form\'s head',
    gates: [{ feature: 'custom_code' }],
    evidence: ['client/components/open/forms/components/form-components/FormCustomCode.vue'],
  },
])

/**
 * Static marketing pages left out of provenance, with the reason. They make no
 * claim about what the product does, or are legal documents with their own
 * owner.
 */
export const PROVENANCE_EXEMPT_PATHS = Object.freeze({
  '/sitemap': 'navigation only: lists the site\'s pages and makes no claim',
  '/privacy-policy': 'legal document',
  '/terms-conditions': 'legal document',
  '/refund-policy': 'legal document',
  '/accessibility-statement': 'legal statement under the Equal Rights for Persons with Disabilities regulations',
  '/security-policy': 'legal document',
  '/editorial-policy': 'policy document describing how content is written and approved',
  '/partners/terms': 'legal document: the partner program terms',
})

/**
 * One record per component-backed marketing page. `/features` has none here:
 * its record comes from the capability directory it renders
 * (`CAPABILITY_DIRECTORY_VERIFIED_AT`, `CAPABILITY_DIRECTORY_AUTHOR`).
 */
export const STATIC_PAGE_PROVENANCE = Object.freeze({
  // ---------------------------------------------------------------- hubs
  '/': unchecked([
    'signature-field', 'signing-flow', 'signing-otp', 'templates', 'ai-form-generation', 'conditional-logic',
    'calculated-fields', 'endings', 'response-pdf', 'bulk-send', 'webhook', 'api-tokens', 'form-analytics',
    'team-members', 'share-link', 'qr-code', 'embed-form', 'email-notifications', 'google-sheets',
    'slack-discord-telegram', 'automation-platforms', 'data-storage-and-access', 'submission-retention',
  ]),
  // Re-verified against production by plan item #26 (docs/seo/audits/2026-10-truth-audit.md, appendix),
  // and again on 2026-10-20 for pricing v3: the cards, their gated lines and the
  // folded comparison table read the live matrix (docs/seo/briefs/pricing.md).
  // 'connect-ai-assistants' since 2026-11-11: the FAQ answer and comparison row
  // on connecting Claude and ChatGPT (the brief's claims 17 and 18).
  '/pricing': record([
    'plan-and-usage', 'signed-documents-meter', 'billing-and-cancellation', 'unlimited-responses',
    'signing-flow', 'signing-reminders-and-returns', 'signing-otp', 'signing-certificate-and-evidence',
    'signature-verification', 'contacts', 'bulk-send', 'signing-delivery-channels', 'team-members',
    'ai-form-generation', 'custom-domain', 'remove-branding', 'morning-invoices', 'form-analytics',
    'response-summary', 'partial-submissions', 'editable-submissions', 'ip-collection',
    'slack-discord-telegram', 'share-link', 'embed-form', 'qr-code', 'workspaces',
    'signature-stamp', 'connect-ai-assistants',
  ], '2026-10-20'),
  // Checked by plan item #41 (docs/seo/entity-facts.md): the prices and quotas
  // against the live plan matrix, the other facts against the code, the
  // infrastructure and the policies they cite. The page prints the same date.
  // 'ai-chat-upload-document' since 2026-11-04: the story says a form can be
  // built from a PDF or another file (docs/seo/briefs/about.md).
  '/about': record([
    'plan-and-usage', 'signed-documents-meter', 'billing-and-cancellation', 'signature-field', 'signing-flow',
    'signing-otp', 'signing-certificate-and-evidence', 'signing-delivery-channels', 'whatsapp-sending',
    'data-storage-and-access', 'language-and-direction', 'accessibility-baseline', 'ai-form-generation',
    'ai-chat-upload-document',
  ], FORMY_FACTS_REVIEWED_AT),
  // The one English summary page (decision log 2026-11-26-llms-entity-and-english-page):
  // every claim checked against the code, the plan matrix and production on
  // the day it was published (docs/seo/briefs/hebrew-form-builder.md).
  '/hebrew-form-builder': record([
    'plan-and-usage', 'signed-documents-meter', 'billing-and-cancellation', 'unlimited-responses',
    'signature-field', 'signing-flow', 'send-for-signature', 'signing-otp', 'signing-reminders-and-returns',
    'signing-certificate-and-evidence', 'data-storage-and-access', 'language-and-direction', 'input-masks',
    'templates', 'ai-form-generation', 'ai-chat-upload-document', 'conditional-logic', 'calculated-fields',
    'share-link', 'qr-code', 'embed-form', 'responses-export', 'response-pdf', 'google-sheets', 'webhook',
    'automation-platforms', 'api-tokens', 'connect-ai-assistants',
  ], '2026-11-26'),
  // Re-checked on 2026-11-04 against Tomer Gal's interview of that day.
  '/authors/tomer-gal': record([], '2026-11-04'),
  // The partner program (growth #41). Its terms are the owner's, published
  // 2026-10-18; the product bullets were checked against the code that day
  // (docs/seo/briefs/partners/_batch-2026-10-18-launch.md).
  '/partners': record([
    'templates', 'ai-form-generation', 'signature-field', 'signing-flow', 'unlimited-responses',
    'response-pdf', 'email-notifications', 'plan-and-usage',
  ], '2026-10-18'),
  '/templates': unchecked(['templates', 'signature-field', 'conditional-logic', 'response-pdf', 'ai-form-generation']),
  '/templates/israeli-government-forms': unchecked([
    'templates', 'signature-field', 'response-pdf', 'ai-chat-upload-document', 'responses-export',
    'google-sheets', 'conditional-logic', 'accessibility-baseline',
  ]),
  '/templates/survey-templates': unchecked([
    'templates', 'share-link', 'response-summary', 'responses-export', 'option-scores', 'conditional-logic',
    'themes-and-branding',
  ]),
  // The directory states its ids and its check date in its own data module
  // (SEO plan item #9), and prints the date on the page.
  '/integrations': record([...INTEGRATIONS_DIRECTORY_CAPABILITIES], INTEGRATIONS_DIRECTORY_VERIFIED_AT),
  '/solutions': unchecked(['signature-field', 'signing-flow', 'templates', 'response-pdf', 'payment-field']),
  '/compare': unchecked(['signature-field', 'signing-flow', 'response-pdf', 'templates']),
  // Checked with every post in the blog truth audit (plan item #44, docs/seo/audits/2026-10-blog-truth-audit.md).
  '/blog': record(['signature-field', 'templates', 'ai-form-generation', 'file-upload'], '2026-10-16'),
  '/videos': unchecked(['signature-field', 'send-for-signature', 'signing-flow', 'response-pdf', 'share-link']),
  // The help center hub lists its articles' titles and summaries; its record
  // is their capabilities and the hub's own check date (data/help/catalog.js,
  // plan item #31). Each article keeps its own record in its catalog entry.
  '/help': record(helpCenterCapabilities(), HELP_CENTER_VERIFIED_AT),
  // The workflow guides hub lists every guide's title and summary; its record
  // is their capabilities and the hub's own check date (data/guides/catalog.js,
  // plan item #29). Each guide keeps its own record in its catalog entry.
  '/guides': record(guidesCapabilities(), GUIDES_VERIFIED_AT),
  // The developer docs hub lists every page's title and summary and has its
  // own overview; its record is the pages' capabilities and the hub's own
  // check date (data/developers/catalog.js, plan item #32). Each page keeps
  // its own record in its catalog entry.
  '/developers': record(developerDocsCapabilities(), DEVELOPERS_VERIFIED_AT),

  // --------------------------------------------------------------- tools
  // Checked on 2026-11-21 (data/seo/tools-pages.js).
  '/tools': record([...TOOLS_HUB_CAPABILITIES], TOOLS_HUB_VERIFIED_AT),
  // Checked against production on 2026-11-05 (data/seo/signature-tools.js).
  '/tools/signature-maker': record([...SIGNATURE_MAKER_CAPABILITIES], SIGNATURE_MAKER_VERIFIED_AT),
  '/tools/signature-verification': record([...SIGNATURE_VERIFICATION_CAPABILITIES], SIGNATURE_VERIFICATION_VERIFIED_AT),
  '/tools/price-quote-generator': record([...PRICE_QUOTE_CAPABILITIES], PRICE_QUOTE_VERIFIED_AT),
  '/tools/tax-credit-points-calculator': unchecked(['templates']),
  '/tools/work-hours-calculator': record([...WORK_HOURS_CAPABILITIES], WORK_HOURS_VERIFIED_AT),

  // ------------------------------------------------- features (item #1 audit)
  '/features/accessibility': audited(['accessibility-baseline']),
  '/features/ai-assistants': record([...AI_ASSISTANTS_CAPABILITIES], AI_ASSISTANTS_VERIFIED_AT),
  '/features/ai-form-assistant': record([...AI_FORM_ASSISTANT_CAPABILITIES], AI_FORM_ASSISTANT_VERIFIED_AT),
  '/features/ai-form-builder': record([
    'ai-form-generation', 'ai-chat-upload-document', 'ai-block-lock', 'ai-tag-fields', 'ai-rename-form',
    'ai-approval', 'ai-prefill-link', 'ai-signing-round', 'ai-connect-integration', 'ai-form-lifecycle',
    'plan-and-usage', 'payment-field', 'file-upload', 'remove-branding', 'email-notifications',
    'slack-discord-telegram', 'form-analytics', 'connect-ai-assistants',
  ], '2026-10-17'),
  '/features/anti-spam-captcha': audited(['bot-protection', 'form-password', 'close-form', 'templates']),
  '/features/appointment-booking': audited([
    'email-notifications', 'sms-notifications', 'editable-submissions', 'close-form', 'google-sheets',
    'automation-platforms', 'templates', 'morning-invoices', 'field-types', 'whatsapp-sending',
  ]),
  '/features/approval-workflow': audited([
    'signing-flow', 'signing-reminders-and-returns', 'signed-documents-meter', 'signing-otp', 'response-pdf',
    'signature-verification', 'templates', 'approval-workflow',
  ]),
  // Pages with a data module of their own state their ids and check date there
  // (the date also prints on the page as "נכון ל-…"), so the record reads them.
  '/features/barcode-scanner-field': record([...BARCODE_SCANNER_FIELD_CAPABILITIES], BARCODE_SCANNER_FIELD_VERIFIED_AT),
  '/features/calculated-fields': record([...CALCULATED_FIELDS_CAPABILITIES], CALCULATED_FIELDS_VERIFIED_AT),
  '/features/conditional-logic': audited([
    'conditional-logic', 'endings', 'webhook', 'google-sheets', 'slack-discord-telegram', 'automation-platforms', 'templates',
  ]),
  '/features/conversion-tracking': record([...CONVERSION_TRACKING_CAPABILITIES], CONVERSION_TRACKING_VERIFIED_AT),
  '/features/custom-domain': audited(['custom-domain']),
  // Owned by the Document Studio session (decision log 2026-10-16); its brief's check.
  '/features/document-studio': record(['document-studio'], '2026-10-16'),
  // Re-verified against production by plan item #25 (docs/seo/briefs/features/digital-signature.md).
  // 'signature-stamp' since 2026-11-10: the "חתימה וחותמת" section and plan row,
  // checked against the release's code; the date moves once production is checked.
  '/features/digital-signature': record([
    'signature-field', 'signing-flow', 'signing-otp', 'signing-certificate-and-evidence', 'signature-verification',
    'signed-documents-meter', 'send-for-signature', 'response-pdf', 'responses-export', 'templates',
    'document-signing-pdf', 'signing-reminders-and-returns', 'signing-delivery-channels', 'bulk-send',
    'team-members', 'submission-retention', 'whatsapp-sending', 'signature-stamp',
  ], '2026-10-16'),
  '/features/email-notifications': audited(['email-notifications', 'editable-submissions', 'response-pdf']),
  // The 4 Nov 2026 merges, executed 26 Nov 2026: the content moved here was
  // read in the code that day (docs/seo/decision-log/2026-11-26-k-lane-merges-executed.md).
  '/features/embed-forms': record(['embed-form', 'tracking-consent', 'webhook', 'automation-platforms', 'form-fonts', 'email-notifications'], '2026-11-26'),
  '/features/file-upload': audited(['file-upload', 'plan-and-usage', 'google-drive', 'responses-export', 'templates']),
  '/features/form-access-controls': record([...FORM_ACCESS_CONTROLS_CAPABILITIES], FORM_ACCESS_CONTROLS_VERIFIED_AT),
  '/features/form-analytics': audited(['form-analytics', 'response-summary', 'partial-submissions', 'save-and-continue', 'tracking-consent', 'custom-domain']),
  '/features/google-drive-integration': record([...GOOGLE_DRIVE_CAPABILITIES], GOOGLE_DRIVE_VERIFIED_AT),
  '/features/morning-integration': record([...MORNING_INTEGRATION_CAPABILITIES], MORNING_INTEGRATION_VERIFIED_AT),
  '/features/google-sheets-integration': audited(['google-sheets', 'item-rows', 'google-drive']),
  // Rewritten 2026-11-26 (de-AI sweep): each Israeli specific on the page was read in the code that day
  // (docs/seo/briefs/features/hebrew-rtl-forms.md).
  '/features/hebrew-rtl-forms': record([
    'language-and-direction', 'themes-and-branding', 'templates', 'response-pdf', 'email-notifications', 'batch-fill',
    'ai-prefill-link',
  ], '2026-11-26'),
  '/features/multi-step-forms': audited(['form-styles-and-pages', 'respondent-autosave', 'save-and-continue', 'partial-submissions', 'form-analytics', 'templates']),
  '/features/paper-form-to-digital': record([...PAPER_FORM_CAPABILITIES], PAPER_FORM_VERIFIED_AT),
  // The 4 Nov 2026 merges, executed 26 Nov 2026: the content moved here was
  // read in the code that day (docs/seo/decision-log/2026-11-26-k-lane-merges-executed.md).
  '/features/payment-forms': record(['payment-field', 'morning-invoices'], '2026-11-26'),
  '/features/pdf-export': audited([
    'response-pdf', 'responses-export', 'signing-certificate-and-evidence', 'email-notifications', 'webhook', 'templates',
  ]),
  '/features/prefilled-links': record([...PREFILLED_LINKS_CAPABILITIES], PREFILLED_LINKS_VERIFIED_AT),
  '/features/privacy-compliance': audited([
    'data-storage-and-access', 'submission-retention', 'ip-collection', 'masked-input', 'tracking-consent',
    'form-password', 'team-members', 'responses-export',
  ]),
  '/features/qr-code-forms': audited(['qr-code', 'share-link', 'home-screen-shortcut', 'url-prefill', 'submission-attribution']),
  '/features/quiz-builder': audited(['option-scores', 'calculated-fields', 'responses-export', 'close-form', 'templates']),
  '/features/repeatable-items': record([...REPEATABLE_ITEMS_CAPABILITIES], REPEATABLE_ITEMS_VERIFIED_AT),
  '/features/responses-and-exports': record([...RESPONSES_AND_EXPORTS_CAPABILITIES], RESPONSES_AND_EXPORTS_VERIFIED_AT),
  '/features/quote-acceptance': record([...QUOTE_ACCEPTANCE_CAPABILITIES], QUOTE_ACCEPTANCE_VERIFIED_AT),
  // Rewritten with "שמירה והמשך אחר כך"; its claims ledger was checked against the code that ships
  // with it and the plan matrix (docs/seo/briefs/features/save-and-resume.md). Every claim was checked
  // again on 2026-11-15, the same way (docs/seo/decision-log/2026-11-15-other-plan-gates-named.md).
  '/features/save-and-resume': record(['respondent-autosave', 'save-and-continue', 'partial-submissions', 'editable-submissions'], '2026-11-15'),
  // Re-verified against production by plan item #25 (docs/seo/briefs/features/send-for-signature.md).
  '/features/send-for-signature': record([
    'send-for-signature', 'signature-field', 'signing-flow', 'signing-reminders-and-returns', 'signing-otp',
    'signed-documents-meter', 'contacts', 'bulk-send', 'signing-delivery-channels', 'per-recipient-values',
    'signing-request-api', 'response-pdf', 'document-signing-pdf', 'signing-certificate-and-evidence',
    'signature-verification', 'whatsapp-sending', 'file-upload',
  ], '2026-10-16'),
  '/features/sms-notifications': record([
    'sms-notifications', 'signing-delivery-channels', 'signing-otp', 'signing-reminders-and-returns', 'plan-and-usage',
  ], '2026-10-16'),
  // Re-verified by plan item #26, which added folders, duplicate, moving a form and the trash.
  '/features/team-collaboration': record([
    'team-members', 'workspaces', 'plan-and-usage', 'duplicate-form', 'form-folders', 'delete-restore-form',
    'two-factor-auth', 'submission-retention', 'slack-discord-telegram',
  ], '2026-10-17'),
  '/features/webhooks': audited(['webhook', 'automation-platforms']),
  // The 4 Nov 2026 merges, executed 26 Nov 2026: the content moved here was
  // read in the code that day (docs/seo/decision-log/2026-11-26-k-lane-merges-executed.md).
  '/features/white-label': record(['remove-branding', 'themes-and-branding', 'workspace-brand', 'pdf-letterhead', 'page-background', 'form-fonts', 'custom-domain', 'custom-smtp', 'custom-code', 'tracking-consent'], '2026-11-26'),
  // The 4 Nov 2026 merges, executed 26 Nov 2026: the content moved here was
  // read in the code that day (docs/seo/decision-log/2026-11-26-k-lane-merges-executed.md).
  '/features/zapier-make-integration': record(['make', 'automation-platforms', 'webhook', 'monday-via-make', 'google-sheets', 'field-id', 'url-prefill', 'editable-submissions', 'response-pdf'], '2026-11-26'),

  // ----------------------------------------- integration guides (item #1 audit)
  // In their own light module, which the guide page imports for its note.
  ...INTEGRATION_GUIDE_PROVENANCE,

  // ------------------------------------------------- changelog (item #33)
  // /changelog and every monthly digest, from their own light module, which
  // the pages read for their provenance note. Each digest's check date is the
  // day its month's entries were checked against main and the deploys.
  ...CHANGELOG_PROVENANCE,
})
