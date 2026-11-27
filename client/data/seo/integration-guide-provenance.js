/**
 * @fileoverview Page provenance of the `/integrations/*` setup guides (SEO +
 * GEO plan item #2): the same four-field records as
 * `STATIC_PAGE_PROVENANCE` in ./page-provenance.js, which spreads them in.
 *
 * They live in this module of their own because the guide page reads its
 * record to print the check date in its "how this page was made" note
 * (components/global/ContentProvenanceNote.vue, plan item #6), and
 * page-provenance.js imports whole page-copy modules a guide must not ship.
 * Keep this file free of imports beyond the standing approval. A new guide's
 * record goes here, not in page-provenance.js
 * (test/unit/content-provenance-note.test.ts checks it).
 */

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'

/** The date of the truth audit's claims check (plan item #1). */
export const TRUTH_AUDIT_CHECKED_ON = '2026-10-16'

const audited = (capabilities) => Object.freeze({
  capabilities: Object.freeze(capabilities),
  lastVerified: TRUTH_AUDIT_CHECKED_ON,
  author: 'tomer-gal',
  approvedBy: STANDING_APPROVAL.approval,
})

export const INTEGRATION_GUIDE_PROVENANCE = Object.freeze({
  '/integrations/how-to-add-a-payment-field-and-start-accepting-payments-with-stripe': audited(['payment-field', 'morning-invoices']),
  '/integrations/how-to-connect-your-form-with-make': audited(['make', 'automation-platforms', 'webhook', 'response-pdf']),
  '/integrations/how-to-connect-your-form-with-monday': audited(['monday-via-make', 'make', 'automation-platforms', 'webhook']),
  '/integrations/how-to-connect-your-form-with-zapier': audited(['automation-platforms', 'webhook', 'field-id']),
  '/integrations/how-to-enable-discord-notifications-for-your-form': audited(['slack-discord-telegram']),
  '/integrations/how-to-enable-slack-notifications-on-your-form': audited(['slack-discord-telegram']),
  '/integrations/how-to-integrate-google-sheets-with-your-form': audited(['google-sheets', 'item-rows']),
  '/integrations/how-to-receive-form-submissions-in-telegram': audited(['slack-discord-telegram']),
  '/integrations/how-to-send-an-email-submission-confirmation-to-form-respondents': audited([
    'email-notifications', 'response-pdf', 'editable-submissions',
  ]),
  '/integrations/how-to-trigger-a-webhook-on-a-new-form-submission': audited(['webhook', 'response-pdf', 'editable-submissions']),
})
