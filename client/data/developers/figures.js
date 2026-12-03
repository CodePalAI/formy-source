/**
 * @fileoverview Real screenshots of the product the developer docs show,
 * reused from the pages that captured them, with alt text and captions in
 * English (the docs' language) that describe the Hebrew interface.
 *
 * - integrations-tab-he and integration-events-he: captured on 2026-10-16 from
 *   a local run of Formy with production's integration switches and fake
 *   credentials (client/data/integrations/directory.js INTEGRATION_SCREENSHOTS);
 * - help-embed-section-he: captured for the help center (client/data/help/screenshots.js),
 *   from a local run, so the address in the embed code is the local machine's.
 * Each file is a real capture with its metadata stripped; none is generated.
 */

const NOTE = 'Screenshot of the product, with made-up data.'

export const DEVELOPER_FIGURES = Object.freeze({
  integrationsTab: Object.freeze({
    webp: '/img/product/integrations-tab-he.webp',
    jpg: '/img/product/integrations-tab-he.jpg',
    width: 1600,
    height: 837,
    alt: 'A form\'s integrations tab in Formy, in Hebrew: the add-integration button, a filter by state, and four active integrations as cards: an email notification marked as delivering, and Slack, Webhook and Make notifications marked as waiting, each with an on/off switch and an actions menu.',
    caption: `The form's [[forms.show.nav.integrations]] tab: every webhook, every Make subscription made through the API, and every other integration is a card here, with its state and a switch. ${NOTE}`,
  }),
  integrationEvents: Object.freeze({
    webp: '/img/product/integration-events-he.webp',
    jpg: '/img/product/integration-events-he.jpg',
    width: 1000,
    height: 701,
    alt: 'The past-events window of an integration in Formy, in Hebrew, with times in the Asia/Jerusalem time zone: two runs marked successful and one marked not sent because the integration\'s condition was not met, each with a link to technical details.',
    caption: `The [[integrations.card.events]] window lists every run of an integration: what succeeded, what was not sent and what failed, and why. This one belongs to an email notification; a webhook's looks the same. ${NOTE}`,
  }),
  embedSection: Object.freeze({
    webp: '/img/product/help-embed-section-he.webp',
    jpg: '/img/product/help-embed-section-he.jpg',
    width: 1200,
    height: 265,
    alt: 'The embed section of a form\'s share tab in Formy, in Hebrew: a line explaining that the form can be embedded by copying the HTML code, a box showing the start of the code, which begins with an iframe, and buttons to copy the code and to embed the form as a popup.',
    caption: `[[ui:embed_section]] in the form's [[forms.show.nav.share]] tab. This capture comes from a local run, so the address in its code is the local machine's; on formy.co.il it is https://formy.co.il. ${NOTE}`,
  }),
})
