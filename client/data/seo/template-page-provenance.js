/**
 * @fileoverview Page provenance of the template pages whose own claims were
 * checked against production and the official sources (SEO + GEO plan item
 * #2): the same four-field records as `STATIC_PAGE_PROVENANCE` in
 * ./page-provenance.js, keyed by URL.
 * client/scripts/seo/page-provenance-inventory.mjs reads a template's record
 * here instead of the template family rule (`lastVerified: null`), and adds
 * the capabilities the template's own form uses.
 *
 * /templates/form-101 (SEO #30, checked 2026-10-17): the employer section
 * (./form-101-employer-packet.js), the description's sections on the
 * electronic route and the annual collection, and the FAQ answers about them,
 * against the Tax Authority's rules for electronic Form 101 for 2026, the
 * printable form, the 2026 deductions booklet and production. The claims
 * ledger is docs/seo/briefs/seasonal/_batch-2026-10-17.md. The page's claims
 * from the gov.il service page (submitting within 7 days of starting work)
 * keep their 2026-09-05 reading: that page served a challenge to automated
 * reads on 2026-10-17.
 *
 * /templates/bill-payment-authorization-form-template (checked 2026-10-23):
 * what the page and its FAQ say about card numbers, the CVV and the PIN,
 * against the PCI SSC's FAQ 1280 and glossary, the terms (section 4), the
 * answer check (`NoPaymentCardNumberRule`) and the live plan matrix. It cites
 * `payment-field` so it is re-checked the day payments in a form go live.
 * The claims ledger is docs/seo/briefs/templates/_batch-2026-10-23-card-data.md;
 * the ATM card activation page checked with it retired on 2026-11-05.
 *
 * /templates/subcontractor-agreement-form-template (written and checked
 * 2026-11-10): the licence section and its FAQ answer against the Employment
 * of Workers by Manpower Contractors Law (sections 1, 10א and 10ב and the
 * second schedule, read in amendments 6, 8 and 11 as published in Sefer
 * HaChukim on the Knesset site); the signing round steps, the PDF and the plan
 * claims (no respondent uploads on Free, one signed document however many
 * sign) against the code and production. It cites `signing-flow` and
 * `signed-documents-meter`, which its form does not use, so the drift report
 * lists it when either changes. Checked again on 2026-11-11, after the
 * release that mails the signed PDF to every party when a signing round
 * ends, including the respondent: the page and FAQ now say so. Checked again
 * on 2026-11-14, against main at 966a2874c, when the page stopped relaying
 * the Ministry of Labor's guide, service page and contractor database:
 * www.gov.il had refused the scripted reads of 2026-11-10 (ymyl-sources.js),
 * and the licence rule now rests on sections 10א and 10ב alone.
 * The brief is docs/seo/briefs/templates/subcontractor-agreement-form-template.md.
 *
 * /templates/form-6101 (written and checked 2026-11-12, lane F batch B2): an
 * owned template on National Insurance's form 6101 (דין וחשבון רב שנתי) with
 * a preparation questionnaire. Every rule and figure on the page was checked
 * against 13 National Insurance pages and 4 PDFs, read on 2026-11-12 in the
 * lane's source sheets: the route, the self-employed tests and their 2026
 * amounts, advances and the 672 request, paying with 6127 or 6124, fines and
 * form 6134, closing, spouses in a joint business and the representative's
 * authorisation. The questionnaire's logic, its field count against Free's
 * fields_per_form and the editor labels the page names were checked against
 * the code on 2026-11-12. It cites `templates` and `conditional-logic` (the
 * questionnaire shows the opening, update or closing questions by the first
 * answer), so the drift report lists it when either changes.
 * The brief is docs/seo/briefs/templates/form-6101.md.
 *
 * /templates/cosmetic-treatment-health-declaration-form-template (written and
 * checked 2026-11-25, gap templates batch; noindex, follow): a beauty or
 * aesthetic clinic's health declaration and consent form before a laser, IPL
 * or similar treatment. The page states law only from the Hebrew Wikisource
 * texts read on 2026-11-25: the Privacy Protection Law (sections 3 and 11),
 * the Patient's Rights Law (sections 2, 13 and 14, framed as a question for
 * the clinic's advisor, never as applying or not), the Legal Capacity and
 * Guardianship Law (sections 3, 14 and 18(א) only) and the Electronic
 * Signature Law (sections 1 and 3(א)). It supplies no treatment explanation and
 * no contraindication questions; the Ministry of Health's laser and IPL rules
 * sit on www.gov.il, which may not be read, and are left out. The product
 * claims were checked against the code on 2026-11-25: the conditional
 * guardian fields and the client signature made optional under 18, field
 * duplication and its copied logic, one signed document per declaration and
 * Free's 5 a month, signed responses exempt from auto-delete, the signer email
 * code, one notification recipient on Free and the respondent's emailed copy
 * from Lite, "כלול נתוני טופס" on by default, team invites from Basic, the
 * thank-you PDF button on every plan and storage in AWS in the United States.
 * No brief: the page is not indexed (see the 2026-11-25 gap templates decision log).
 *
 * /templates/annual-activity-registration-form-template (written and checked
 * 2026-11-25, gap templates batch; its corrected claims checked again on
 * 2026-11-26 at 7b6ba3744): the page states no rule of law (YMYL
 * 'no-claims'); the labels it quotes (שימוש בתבנית, פרסום, העתקת קישור, תגובות, ייצוא,
 * הורדת התגובה כ-PDF, שכפול טופס, טופס לשליחה חוזרת and the signing round's
 * steps), the evidence a signed response keeps, the Google Sheets rows and
 * the plan claims (5 signed documents a calendar month on Free, 25 a billing
 * period on Lite, 150 on Basic, one signed document however many sign, the
 * form stops accepting when the quota is used up) against the code and
 * production. It cites `signing-flow`, `signed-documents-meter`,
 * `signing-certificate-and-evidence`, `google-sheets` and `responses-view`,
 * which its form does not use, so the drift report lists it when any
 * changes. The brief is
 * docs/seo/briefs/templates/annual-activity-registration-form-template.md.
 *
 * /templates/two-party-agreement-form-template (written and checked
 * 2026-11-25): it states no rule of law (ymyl no-claims). Checked against
 * the code and he.json: the signing round steps and their limit, the
 * signed-documents quota, the PDF on the thank-you page and in the mail at
 * the end of the round (a file too large to attach goes as a link), URL
 * prefill and the "מושבת" field state, the signer email code options, the
 * signing-completion certificate, and that Formy issues no certificate (only
 * NullSealProvider is implemented). It cites `signing-flow` and
 * `signed-documents-meter`, which its form does not use, so the drift report
 * lists it when either changes. The brief is
 * docs/seo/briefs/templates/two-party-agreement-form-template.md.
 *
 * /templates/contract-addendum-form-template (written and checked
 * 2026-11-25; its corrected claims checked again on 2026-11-26 at
 * 7b6ba3744): it states no rule of law (ymyl no-claims). Checked against
 * the code and he.json: the signing round steps and its separate save, the
 * signed-documents quota, the PDF on the thank-you page and in the mail at
 * the end of the round (a file too large to attach goes as a link), the
 * signing-completion certificate, URL prefill and the "מושבת" field state,
 * the plan gate on respondent uploads, and that Formy issues no certificate
 * (only NullSealProvider is implemented). It cites `signing-flow` and
 * `signed-documents-meter`, which its form does not use, so the drift report
 * lists it when either changes. The brief is
 * docs/seo/briefs/templates/contract-addendum-form-template.md.
 *
 * /templates/event-rsvp-form-template (written and checked 2026-11-25, gap
 * templates batch, #4): a general RSVP for an event a business or an
 * organisation hosts (a holiday toast, a staff party, a customer evening, a
 * gala). Its claims were checked against the code on 2026-11-25 at c2b4ff1ce,
 * and its corrected claims again on 2026-11-26 at 7b6ba3744:
 * the guest count that shows and becomes required only for "כן, אגיע", with
 * its "ערך מזערי"/"ערך מרבי" limits enforced on the client and the server;
 * answers to fields the respondent's path hid are not stored; the "סיכום"
 * tab's "סה״כ" for a number field; the response view and its export;
 * "תאריך סגירה" and "מגבלת מספר תגובות", which counts responses and not
 * guests; "שיתוף בוואטסאפ" as a click-to-chat link in the organiser's own
 * WhatsApp; "קוד QR"; "הפעלת עריכת תגובות" from Basic; and
 * bulk send with a per-recipient status and reminder from Lite, described
 * without naming its channels. The page states no rule of law: its privacy
 * section says only that the organiser completes the form's notice and checks
 * it with their advisor. It cites `templates`, `conditional-logic`, `share-link`,
 * `qr-code`, `response-summary`, `responses-view`, `responses-export`,
 * `close-form`, `editable-submissions` and `bulk-send`, so the drift report
 * lists it when any of them changes. The brief is
 * docs/seo/briefs/templates/event-rsvp-form-template.md.
 *
 * /templates/simple-contact-form-template (written and checked 2026-11-25,
 * gap templates batch; the page was "noindex, follow" and is indexed from
 * 2026-12-03, docs/seo/decision-log/2026-12-03-simple-contact-indexed.md):
 * the short website contact form the onboarding nudge email promises in the
 * gallery. Its claims
 * were checked against the code on 2026-11-25, and its corrected claims again
 * on 2026-11-26 at 7b6ba3744: the phone that the logic makes
 * required only for a call or WhatsApp reply, bot protection (reCAPTCHA,
 * checked on the server, no plan gate), the email notification on Free (one
 * per form, to the owner's own address only; several recipients and the
 * respondent's copy from Lite; "מענה אל" on every plan), the embed and share
 * labels, the thank-you text and retention settings. Its one legal reference,
 * the items of a notice under section 11 of the Protection of Privacy Law,
 * was read on he.wikisource (oldid 3088217) on 2026-11-25; the page gives no
 * advice on whether the law applies and states no law about marketing
 * consent. It cites `templates`, `conditional-logic`, `bot-protection`,
 * `email-notifications`, `embed-form` and `share-link`, so the drift report
 * lists it when any of them changes.
 *
 * The template page's provenance note still shows no date: template pages do
 * not pass one to it yet.
 */

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'
import { FORM_101_PACKET_CAPABILITIES, FORM_101_PACKET_VERIFIED_AT } from './form-101-employer-packet.js'

const CARD_DATA_PAGES_VERIFIED_AT = '2026-10-23'

const cardDataPage = capabilities => Object.freeze({
  capabilities: Object.freeze(capabilities),
  lastVerified: CARD_DATA_PAGES_VERIFIED_AT,
  author: 'tomer-gal',
  approvedBy: STANDING_APPROVAL.approval,
})

export const TEMPLATE_PAGE_PROVENANCE = Object.freeze({
  '/templates/form-101': Object.freeze({
    capabilities: Object.freeze([...FORM_101_PACKET_CAPABILITIES]),
    lastVerified: FORM_101_PACKET_VERIFIED_AT,
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
  '/templates/bill-payment-authorization-form-template': cardDataPage(['templates', 'payment-field', 'signature-field']),
  '/templates/subcontractor-agreement-form-template': Object.freeze({
    capabilities: Object.freeze(['templates', 'signing-flow', 'signed-documents-meter']),
    lastVerified: '2026-11-14',
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
  '/templates/form-6101': Object.freeze({
    capabilities: Object.freeze(['templates', 'conditional-logic']),
    lastVerified: '2026-11-12',
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
  '/templates/cosmetic-treatment-health-declaration-form-template': Object.freeze({
    capabilities: Object.freeze([
      'templates',
      'conditional-logic',
      'signature-field',
      'signed-documents-meter',
      'signing-otp',
      'no-identity-proof',
      'submission-retention',
      'email-notifications',
      'team-members',
      'data-storage-and-access',
    ]),
    lastVerified: '2026-11-25',
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
  '/templates/annual-activity-registration-form-template': Object.freeze({
    capabilities: Object.freeze(['templates', 'signing-flow', 'signed-documents-meter', 'signing-certificate-and-evidence', 'google-sheets', 'responses-view']),
    lastVerified: '2026-11-26',
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
  '/templates/two-party-agreement-form-template': Object.freeze({
    capabilities: Object.freeze([
      'templates', 'signing-flow', 'signed-documents-meter', 'signature-field', 'conditional-logic',
      'url-prefill', 'read-only-prefill', 'response-pdf', 'signing-certificate-and-evidence', 'signing-otp',
    ]),
    lastVerified: '2026-11-25',
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
  '/templates/contract-addendum-form-template': Object.freeze({
    capabilities: Object.freeze([
      'templates', 'signing-flow', 'signed-documents-meter', 'signature-field', 'conditional-logic',
      'url-prefill', 'read-only-prefill', 'response-pdf', 'signing-certificate-and-evidence', 'signing-otp',
      'file-upload',
    ]),
    lastVerified: '2026-11-26',
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
  '/templates/event-rsvp-form-template': Object.freeze({
    capabilities: Object.freeze(['templates', 'conditional-logic', 'share-link', 'qr-code', 'response-summary', 'responses-view', 'responses-export', 'close-form', 'editable-submissions', 'bulk-send']),
    lastVerified: '2026-11-26',
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
  '/templates/simple-contact-form-template': Object.freeze({
    capabilities: Object.freeze(['templates', 'conditional-logic', 'bot-protection', 'email-notifications', 'embed-form', 'share-link']),
    lastVerified: '2026-11-26',
    author: 'tomer-gal',
    approvedBy: STANDING_APPROVAL.approval,
  }),
})
