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
})
