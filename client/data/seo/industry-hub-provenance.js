/**
 * @fileoverview Page provenance of the industry hubs that carry a use-case
 * guide (SEO + GEO plan item #27): the same four-field records as
 * `STATIC_PAGE_PROVENANCE` in ./page-provenance.js (plan item #2), keyed by
 * URL. client/scripts/seo/page-provenance-inventory.mjs reads them for these
 * hubs instead of the template-hub family rule, and the hub page reads its
 * record to print the check date in its "how this page was made" note.
 *
 * The guide's words live in data/seo/industry-hubs/<slug>.js, which dates the
 * hub's sitemap lastmod; the check date lives here, so re-checking a hub never
 * moves its lastmod. Keep this file free of imports beyond the standing
 * approval: the hub page loads it.
 *
 * `capabilities` are the ids whose state the hub's claims depend on, including
 * one it says is unavailable (`payment-field`: "no payment in the form"), so
 * the drift report lists the hub the day that switch flips. They include what
 * the hub's templates' own forms use (test/unit/industry-hub-guides.test.ts
 * checks that) and every capability row the guide resolves.
 *
 * A record is checked on INDUSTRY_HUBS_CHECKED_ON unless it names its own
 * day: /templates/industries/manufacturing_forms was written and checked on
 * 2026-11-05 (helpful content audit 2026-11, verdict "improve"; its brief and
 * ledger are docs/seo/briefs/templates/industries/manufacturing_forms.md).
 *
 * One hub here has no guide: /templates/industries/insurance_forms, whose
 * copy in data/forms/templates/meta.he.js was checked against the templates'
 * forms and production on the same day (SEO + GEO plan item #46; its ledger
 * is the appendix of docs/seo/audits/2026-10-truth-audit.md).
 */

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'

/** The day the hubs' claims ledger was checked against production. */
export const INDUSTRY_HUBS_CHECKED_ON = '2026-10-17'

/** The canonical path of an industry hub. */
export const industryHubPath = (slug) => `/templates/industries/${slug}`

const checked = (capabilities, lastVerified = INDUSTRY_HUBS_CHECKED_ON) => Object.freeze({
  capabilities: Object.freeze(['templates', ...capabilities]),
  lastVerified,
  author: 'tomer-gal',
  approvedBy: STANDING_APPROVAL.approval,
})

export const INDUSTRY_HUB_PROVENANCE = Object.freeze({
  [industryHubPath('construction_forms')]: checked([
    'signature-field', 'file-upload', 'calculated-fields', 'conditional-logic', 'input-masks', 'bot-protection',
    'barcode-scanner', 'response-pdf', 'form-styles-and-pages', 'respondent-autosave', 'home-screen-shortcut',
    'url-prefill', 'signing-flow', 'quote-acceptance', 'email-notifications', 'google-sheets', 'google-drive',
    'responses-export', 'webhook', 'signed-documents-meter',
  ]),
  [industryHubPath('automotive_forms')]: checked([
    'signature-field', 'file-upload', 'response-pdf', 'qr-code', 'url-prefill', 'signing-flow',
    'email-notifications', 'sms-notifications', 'google-sheets', 'responses-export', 'payment-field',
    'signed-documents-meter',
  ]),
  [industryHubPath('retail_forms')]: checked([
    'signature-field', 'file-upload', 'calculated-fields', 'qr-code', 'embed-form', 'url-prefill',
    'email-notifications', 'google-sheets', 'responses-export', 'webhook', 'payment-field', 'endings',
  ]),
  [industryHubPath('summer_camps_forms')]: checked([
    'signature-field', 'file-upload', 'conditional-logic', 'bulk-send', 'per-recipient-values', 'url-prefill',
    'close-form', 'form-password', 'email-notifications', 'google-sheets', 'responses-export',
    'signing-reminders-and-returns', 'payment-field', 'endings',
  ]),
  [industryHubPath('real_estate_forms')]: checked([
    'signature-field', 'file-upload', 'response-pdf', 'conditional-logic', 'remember-on-device', 'signing-flow',
    'url-prefill', 'email-notifications', 'google-drive', 'google-sheets', 'responses-export',
    'signing-reminders-and-returns', 'signed-documents-meter', 'payment-field',
  ]),
  // SEO + GEO plan item #28.
  [industryHubPath('childcare_forms')]: checked([
    'conditional-logic', 'signature-field', 'file-upload', 'submission-retention', 'team-members', 'workspaces',
    'bulk-send', 'url-prefill', 'close-form', 'email-notifications', 'endings', 'responses-export',
    'signed-documents-meter', 'payment-field',
  ]),
  [industryHubPath('manufacturing_forms')]: checked([
    'signature-field', 'file-upload', 'calculated-fields', 'conditional-logic', 'input-masks', 'bot-protection',
    'barcode-scanner', 'response-pdf', 'approval-workflow', 'repeatable-group', 'url-prefill', 'qr-code',
    'email-notifications', 'slack-discord-telegram', 'google-sheets', 'webhook', 'responses-export',
    'signed-documents-meter',
  ], '2026-11-05'),
  [industryHubPath('insurance_forms')]: checked([
    'signature-field', 'file-upload', 'response-pdf', 'signing-certificate-and-evidence', 'signed-documents-meter',
    'email-notifications', 'google-sheets', 'webhook', 'slack-discord-telegram', 'form-password', 'bot-protection',
    'close-form', 'payment-field',
  ]),
})
