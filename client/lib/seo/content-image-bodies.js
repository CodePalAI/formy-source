/**
 * @fileoverview The bodies of the help articles, the workflow guides and the
 * developer documents, by slug, for the image sitemap
 * (lib/seo/content-image-sitemap.js). Server-only: no page imports this file.
 *
 * Each page loads its own body as a chunk of its own with import.meta.glob,
 * which Nitro's bundler does not support, so the server names the files
 * here. test/unit/content-image-sitemap.test.ts fails when a body file is
 * added or removed and this list is not.
 */

import helpAddCalculatedField from '../../data/help/articles/add-calculated-field.js'
import helpAddConditionalLogic from '../../data/help/articles/add-conditional-logic.js'
import helpAddItemRows from '../../data/help/articles/add-item-rows.js'
import helpAddMetaPixelOrGa4 from '../../data/help/articles/add-meta-pixel-or-ga4.js'
import helpAddSignatureAndStamp from '../../data/help/articles/add-signature-and-stamp.js'
import helpAiAssistantEditForm from '../../data/help/articles/ai-assistant-edit-form.js'
import helpBatchFillFromAList from '../../data/help/articles/batch-fill-from-a-list.js'
import helpBulkSendSeveralSignersPerDocument from '../../data/help/articles/bulk-send-several-signers-per-document.js'
import helpCheckSignedDocument from '../../data/help/articles/check-signed-document.js'
import helpChooseClientFromList from '../../data/help/articles/choose-client-from-list.js'
import helpConnectChatgptOrClaude from '../../data/help/articles/connect-chatgpt-or-claude.js'
import helpConnectGoogleDrive from '../../data/help/articles/connect-google-drive.js'
import helpContinueReceiptNumbering from '../../data/help/articles/continue-receipt-numbering.js'
import helpEmbedFormOnWebsite from '../../data/help/articles/embed-form-on-website.js'
import helpExportResponsesToExcel from '../../data/help/articles/export-responses-to-excel.js'
import helpFormPasswordAndClosingDate from '../../data/help/articles/form-password-and-closing-date.js'
import helpPdfToOnlineForm from '../../data/help/articles/pdf-to-online-form.js'
import helpPersonalPrefilledLink from '../../data/help/articles/personal-prefilled-link.js'
import helpSaveAndContinueLater from '../../data/help/articles/save-and-continue-later.js'
import helpSetUpBrandAndLetterhead from '../../data/help/articles/set-up-brand-and-letterhead.js'
import helpSigningRoundSignerOrder from '../../data/help/articles/signing-round-signer-order.js'
import helpSummaryTotalsAndBreakdown from '../../data/help/articles/summary-totals-and-breakdown.js'
import helpTurnOnSmsNotifications from '../../data/help/articles/turn-on-sms-notifications.js'
import guideApartmentRental from '../../data/guides/bodies/apartment-rental.js'
import guideEmployeeOnboarding from '../../data/guides/bodies/employee-onboarding.js'
import guideFieldInspection from '../../data/guides/bodies/field-inspection.js'
import guideQuoteToInvoice from '../../data/guides/bodies/quote-to-invoice.js'
import developerApi from '../../data/developers/pages/api.js'
import developerAutomation from '../../data/developers/pages/automation.js'
import developerEmbed from '../../data/developers/pages/embed.js'
import developerMcp from '../../data/developers/pages/mcp.js'
import developerPrefill from '../../data/developers/pages/prefill.js'
import developerSigningRequests from '../../data/developers/pages/signing-requests.js'
import developerWebhooks from '../../data/developers/pages/webhooks.js'

/** The bodies of the help articles (pages/help/[slug].vue), by slug. */
export const HELP_ARTICLE_BODIES = Object.freeze({
  'add-calculated-field': helpAddCalculatedField,
  'add-conditional-logic': helpAddConditionalLogic,
  'add-item-rows': helpAddItemRows,
  'add-meta-pixel-or-ga4': helpAddMetaPixelOrGa4,
  'add-signature-and-stamp': helpAddSignatureAndStamp,
  'ai-assistant-edit-form': helpAiAssistantEditForm,
  'batch-fill-from-a-list': helpBatchFillFromAList,
  'bulk-send-several-signers-per-document': helpBulkSendSeveralSignersPerDocument,
  'check-signed-document': helpCheckSignedDocument,
  'choose-client-from-list': helpChooseClientFromList,
  'connect-chatgpt-or-claude': helpConnectChatgptOrClaude,
  'connect-google-drive': helpConnectGoogleDrive,
  'continue-receipt-numbering': helpContinueReceiptNumbering,
  'embed-form-on-website': helpEmbedFormOnWebsite,
  'export-responses-to-excel': helpExportResponsesToExcel,
  'form-password-and-closing-date': helpFormPasswordAndClosingDate,
  'pdf-to-online-form': helpPdfToOnlineForm,
  'personal-prefilled-link': helpPersonalPrefilledLink,
  'save-and-continue-later': helpSaveAndContinueLater,
  'set-up-brand-and-letterhead': helpSetUpBrandAndLetterhead,
  'signing-round-signer-order': helpSigningRoundSignerOrder,
  'summary-totals-and-breakdown': helpSummaryTotalsAndBreakdown,
  'turn-on-sms-notifications': helpTurnOnSmsNotifications,
})

/** The bodies of the workflow guides (pages/guides/[slug].vue), by slug. */
export const GUIDE_BODIES = Object.freeze({
  'apartment-rental': guideApartmentRental,
  'employee-onboarding': guideEmployeeOnboarding,
  'field-inspection': guideFieldInspection,
  'quote-to-invoice': guideQuoteToInvoice,
})

/** The bodies of the developer documents (pages/developers/[slug].vue), by slug. */
export const DEVELOPER_DOC_BODIES = Object.freeze({
  'api': developerApi,
  'automation': developerAutomation,
  'embed': developerEmbed,
  'mcp': developerMcp,
  'prefill': developerPrefill,
  'signing-requests': developerSigningRequests,
  'webhooks': developerWebhooks,
})
