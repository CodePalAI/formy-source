const withSitemapDefaults = (entry) => ({
  changefreq: 'monthly',
  priority: 0.7,
  ...entry,
})

export const STATIC_MARKETING_SITEMAP_ENTRIES = [
  { url: '/', changefreq: 'daily', priority: 1.0 },
  { url: '/features', changefreq: 'monthly', priority: 0.95 },
  { url: '/features/ai-form-builder', changefreq: 'monthly', priority: 0.92 },
  { url: '/features/ai-assistants', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/ai-form-assistant', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/paper-form-to-digital', changefreq: 'monthly', priority: 0.92 },
  { url: '/features/document-studio', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/digital-signature', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/send-for-signature', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/quote-acceptance', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/hebrew-rtl-forms', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/pdf-export', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/multi-step-forms', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/repeatable-items', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/conditional-logic', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/file-upload', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/calculated-fields', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/prefilled-links', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/form-access-controls', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/barcode-scanner-field', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/embed-forms', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/conversion-tracking', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/responses-and-exports', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/approval-workflow', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/webhooks', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/accessibility', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/anti-spam-captcha', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/white-label', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/email-notifications', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/sms-notifications', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/morning-integration', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/zapier-make-integration', changefreq: 'monthly', priority: 0.9 },
  { url: '/features/google-sheets-integration', changefreq: 'monthly', priority: 0.92 },
  { url: '/features/google-drive-integration', changefreq: 'monthly', priority: 0.88 },
  { url: '/features/qr-code-forms', changefreq: 'monthly', priority: 0.9 },  { url: '/features/form-analytics', changefreq: 'monthly', priority: 0.9 },  { url: '/features/save-and-resume', changefreq: 'monthly', priority: 0.9 },  { url: '/features/team-collaboration', changefreq: 'monthly', priority: 0.88 },  { url: '/features/privacy-compliance', changefreq: 'monthly', priority: 0.92 },  { url: '/features/appointment-booking', changefreq: 'monthly', priority: 0.9 },  { url: '/features/quiz-builder', changefreq: 'monthly', priority: 0.9 },  { url: '/pricing', changefreq: 'monthly', priority: 0.9 },
  { url: '/templates', changefreq: 'weekly', priority: 0.9 },
  { url: '/templates/israeli-government-forms', changefreq: 'weekly', priority: 0.88 },
  { url: '/templates/survey-templates', changefreq: 'weekly', priority: 0.86 },
  { url: '/integrations', changefreq: 'weekly', priority: 0.9 },
  // Free interactive tools — product-led SEO entry points (the /tools/* family).
  // The /tools index hub distributes link equity to every tool below.
  { url: '/tools', changefreq: 'weekly', priority: 0.86 },
  { url: '/tools/signature-maker', changefreq: 'monthly', priority: 0.85 },
  { url: '/tools/signature-verification', changefreq: 'monthly', priority: 0.82 },
  { url: '/tools/tax-credit-points-calculator', changefreq: 'monthly', priority: 0.85 },
  { url: '/tools/work-hours-calculator', changefreq: 'monthly', priority: 0.85 },
  { url: '/tools/price-quote-generator', changefreq: 'monthly', priority: 0.85 },
  { url: '/compare', changefreq: 'monthly', priority: 0.85 },
  { url: '/solutions', changefreq: 'monthly', priority: 0.9 },
  { url: '/blog', changefreq: 'weekly', priority: 0.8 },
  { url: '/videos', changefreq: 'monthly', priority: 0.75 },
  // The help center hub (plan item #31); its articles are the /help/* family below.
  { url: '/help', changefreq: 'weekly', priority: 0.8 },
  // What changed in Formy, dated by the day each change went live (plan item
  // #33). Its monthly digests are the /changelog/* family below.
  { url: '/changelog', changefreq: 'weekly', priority: 0.6 },
  // The workflow guides hub (plan item #29); its guides are the /guides/*
  // family below.
  { url: '/guides', changefreq: 'monthly', priority: 0.8 },
  // The developer docs hub (plan item #32); its pages are the /developers/*
  // family below.
  { url: '/developers', changefreq: 'monthly', priority: 0.6 },
  { url: '/about', changefreq: 'monthly', priority: 0.6 },
  { url: '/hebrew-form-builder', changefreq: 'monthly', priority: 0.6 },
  { url: '/sitemap', changefreq: 'weekly', priority: 0.4 },
  { url: '/privacy-policy', changefreq: 'yearly', priority: 0.3 },
  { url: '/terms-conditions', changefreq: 'yearly', priority: 0.3 },
  { url: '/refund-policy', changefreq: 'yearly', priority: 0.3 },
  { url: '/accessibility-statement', changefreq: 'yearly', priority: 0.3 },
  { url: '/security-policy', changefreq: 'yearly', priority: 0.3 },
  { url: '/editorial-policy', changefreq: 'yearly', priority: 0.3 },
  // Growth #41: the partner program and its terms, public since 2026-10-18
  // (docs/growth/partner-program.md).
  { url: '/partners', changefreq: 'monthly', priority: 0.4 },
  { url: '/partners/terms', changefreq: 'yearly', priority: 0.3 },
  // The named author of the guides, comparisons and government-form guides
  // (docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md).
  { url: '/authors/tomer-gal', changefreq: 'monthly', priority: 0.4 },
].map(withSitemapDefaults)

export const INDEXABLE_STATIC_MARKETING_PATHS = STATIC_MARKETING_SITEMAP_ENTRIES.map((entry) => entry.url)

// Every static marketing URL above is backed by exactly one page SFC, so each
// URL can carry its own sitemap <lastmod> instead of one date shared by the
// whole family. Returns the candidate repo-relative paths for a route, newest
// wins. `client/scripts/generate-sitemap-lastmod.mjs` (writes the git dates)
// and `client/sitemap.js` (reads them) both resolve through this helper so the
// producing and consuming sides cannot drift apart.
//
// A page whose visible content lives in a data module also dates itself from
// that module: /features renders every capability line from one, and
// /features/repeatable-items, /features/calculated-fields,
// /features/ai-assistants, /features/prefilled-links,
// /features/quote-acceptance, /features/form-access-controls,
// /features/conversion-tracking, /features/ai-form-assistant,
// /features/responses-and-exports, /features/google-drive-integration,
// /features/morning-integration and /features/barcode-scanner-field their facts, steps and FAQ from their own.
// /help lists every article's title and summary from the help catalog, under
// the sections of its categories file. /guides lists every workflow guide's
// title and summary from the guides catalog. /developers lists every developer
// doc's title and summary from its catalog, and its own text from hub.js.
// /integrations renders its cards from its directory data, and its opening,
// tables and FAQ from the resolvers that word them. It is deliberately not
// dated by data/seo/capability-directory.js, which it reads its plans and its
// "not available" texts from: most edits there change only /features, and
// would re-date the hub for words its readers never see. Its plan badges
// follow the live plan matrix at request time in any case.
// A /features page that renders CapabilityTemplates is also dated by the
// snapshot of the templates its list renders,
// client/data/seo/capability-lists/<route>.json (LM-CAP: the list is built
// from the template content files, which no page source names;
// client/scripts/seo/capability-list-snapshots.mjs).
const STATIC_MARKETING_PAGE_DATA_SOURCES = Object.freeze({
  features: ['client/data/seo/capability-directory.js'],
  'features/repeatable-items': ['client/data/seo/repeatable-items.js'],
  'features/calculated-fields': ['client/data/seo/calculated-fields.js'],
  'features/ai-assistants': ['client/data/seo/ai-assistants.js'],
  'features/prefilled-links': ['client/data/seo/prefilled-links.js', 'client/data/seo/capability-lists/features-prefilled-links.json'],
  'features/quote-acceptance': ['client/data/seo/quote-acceptance.js', 'client/data/seo/capability-lists/features-quote-acceptance.json'],
  'features/form-access-controls': ['client/data/seo/form-access-controls.js'],
  'features/conversion-tracking': ['client/data/seo/conversion-tracking.js'],
  'features/ai-form-assistant': ['client/data/seo/ai-form-assistant.js'],
  'features/responses-and-exports': ['client/data/seo/responses-and-exports.js'],
  'features/google-drive-integration': ['client/data/seo/google-drive-integration.js', 'client/data/seo/capability-lists/features-google-drive-integration.json'],
  'features/morning-integration': ['client/data/seo/morning-integration.js'],
  'features/barcode-scanner-field': ['client/data/seo/barcode-scanner-field.js', 'client/data/seo/capability-lists/features-barcode-scanner-field.json'],
  'features/anti-spam-captcha': ['client/data/seo/capability-lists/features-anti-spam-captcha.json'],
  'features/conditional-logic': ['client/data/seo/capability-lists/features-conditional-logic.json'],
  'features/digital-signature': ['client/data/seo/capability-lists/features-digital-signature.json'],
  'features/file-upload': ['client/data/seo/capability-lists/features-file-upload.json'],
  'features/multi-step-forms': ['client/data/seo/capability-lists/features-multi-step-forms.json'],
  'features/pdf-export': ['client/data/seo/capability-lists/features-pdf-export.json'],
  'features/quiz-builder': ['client/data/seo/capability-lists/features-quiz-builder.json'],
  integrations: ['client/data/integrations/directory.js', 'client/lib/integrations/directory.js'],
  help: ['client/data/help/catalog.js', 'client/data/help/categories.js'],
  guides: ['client/data/guides/catalog.js'],
  developers: ['client/data/developers/catalog.js', 'client/data/developers/hub.js'],
})

export const staticMarketingPageSources = (path) => {
  const route = String(path || '').replace(/^\/+|\/+$/g, '')
  // The home page's FAQ, capability strip and build story are worded in
  // useLandingContent.js; an edit there changes what `/` says.
  if (!route) return ['client/pages/index.vue', 'client/composables/useLandingContent.js']
  return [
    `client/pages/${route}.vue`,
    `client/pages/${route}/index.vue`,
    ...(STATIC_MARKETING_PAGE_DATA_SOURCES[route] || []),
  ]
}

// Data a static route lists besides its page SFC. A file landing or changing
// there changes the page as much as an edit to the SFC does, so the generator
// dates the URL by both, newest wins. /videos shows a card for every template
// video (client/data/templates/videos/<slug>.json, TemplateVideoGuides.vue).
// /changelog lists every entry of every month (client/data/changelog/).
const STATIC_MARKETING_DATA_SOURCES = Object.freeze({
  videos: Object.freeze(['client/data/templates/videos']),
  changelog: Object.freeze(['client/data/changelog']),
})

export const staticMarketingDataSources = (path) => {
  const route = String(path || '').replace(/^\/+|\/+$/g, '')
  return STATIC_MARKETING_DATA_SOURCES[route] ?? []
}

// A monthly changelog digest (/changelog/<yyyy-mm>) is dated by its own month
// file alone: client/scripts/generate-sitemap-lastmod.mjs writes that date and
// client/sitemap.js reads it. pages/changelog/[month].vue is the chrome every
// digest shares, so it never dates one.
export const CHANGELOG_DATA_DIR = 'client/data/changelog'
export const CHANGELOG_MONTH_FILE_PATTERN = /^(\d{4}-\d{2})\.js$/
export const changelogMonthSource = (slug) => `${CHANGELOG_DATA_DIR}/${slug}.js`

// The published `/integrations/{slug}` detail pages. Every guide is bundled
// with the app (`client/lib/integrations/catalog.js` holds the card order,
// `client/data/integrations/meta.he.js` the metadata and the page maps each slug
// to its article component), so this list is the whole family: the XML
// sitemap, the HTML sitemap and the index grid all read it, and a slug outside
// it is a 404.
//
// History: the catalogue used to come from a third-party Notion worker, and
// `client/sitemap.js` re-derived the list from a live fetch on every request.
// Measured 2026-07-30, production served /sitemap.xml with zero
// /integrations/{slug} entries while all of them were indexed, which tells
// Google the pages were retired. The published set is a reviewed fact in the
// repo, never the result of an HTTP call.
//
// To RETIRE a guide, delete it here, from the catalog and from `meta.he.js` in
// a reviewed commit. To ADD one, write its article component and add it to all
// three. A guide whose `meta.he.js` entry is `unlisted` stays out of this list
// (and so out of both sitemaps) until it is listed.
export const PUBLISHED_INTEGRATION_SLUGS = [
  'how-to-connect-your-form-with-make',
  'how-to-connect-your-form-with-monday',
  'how-to-connect-your-form-with-zapier',
  'how-to-enable-discord-notifications-for-your-form',
  'how-to-enable-slack-notifications-on-your-form',
  'how-to-integrate-google-sheets-with-your-form',
  'how-to-receive-form-submissions-in-telegram',
  'how-to-send-an-email-submission-confirmation-to-form-respondents',
]

export const buildIntegrationSitemapEntry = (slug) => ({
  url: `/integrations/${slug}`,
  changefreq: 'monthly',
  priority: 0.9,
})

// The files that hold each published guide's own content: its article body,
// and what only that body renders. With the guide's own entry in
// `client/data/integrations/meta.he.js` (its heading, title and description),
// they are what `client/scripts/generate-sitemap-lastmod.mjs` dates
// `/integrations/{slug}` by. `pages/integrations/[slug].vue` is not among
// them: it is the byline, breadcrumb and SEO wiring every guide shares, so
// dating each guide by it would re-date all of them for a change none of their
// readers sees. `test/unit/integration-catalog.test.ts` checks that the first
// file is the body `[slug].vue` renders for the slug.
export const INTEGRATION_GUIDE_SOURCES = Object.freeze({
  'how-to-connect-your-form-with-make': ['client/components/pages/integrations/MakeIntegrationBody.vue'],
  'how-to-connect-your-form-with-monday': [
    'client/components/pages/integrations/MondayIntegrationBody.vue',
    'client/components/pages/integrations/MondayItemValue.vue',
    'client/lib/integrations/monday.js',
  ],
  'how-to-connect-your-form-with-zapier': ['client/components/pages/integrations/ZapierIntegrationBody.vue'],
  'how-to-enable-discord-notifications-for-your-form': ['client/components/pages/integrations/DiscordIntegrationBody.vue'],
  'how-to-enable-slack-notifications-on-your-form': ['client/components/pages/integrations/SlackIntegrationBody.vue'],
  'how-to-integrate-google-sheets-with-your-form': ['client/components/pages/integrations/GoogleSheetsIntegrationBody.vue'],
  'how-to-receive-form-submissions-in-telegram': ['client/components/pages/integrations/TelegramIntegrationBody.vue'],
  'how-to-send-an-email-submission-confirmation-to-form-respondents': ['client/components/pages/integrations/EmailConfirmationIntegrationBody.vue'],
})

export const PUBLISHED_INTEGRATION_SITEMAP_ENTRIES = PUBLISHED_INTEGRATION_SLUGS
  .map(buildIntegrationSitemapEntry)

export const PUBLISHED_INTEGRATION_PATHS = PUBLISHED_INTEGRATION_SITEMAP_ENTRIES
  .map((entry) => entry.url)

export const INDEXABLE_DYNAMIC_ROUTE_FAMILIES = [
  '/solutions/**',
  '/compare/*',
  '/blog/*',
  '/templates/*',
  '/templates/types/*',
  '/templates/industries/*',
  '/integrations/*',
  '/videos/*',
  // Customer stories (client/data/customers/index.js), one per story a real
  // business approved in writing; any other slug is a 404. None is published
  // yet (docs/customers/README.md).
  '/customers/*',
  // Help-center articles (client/data/help/catalog.js); an unknown slug is a 404.
  '/help/*',
  // The monthly changelog digests, one per month with entries
  // (client/data/changelog/index.js); any other month is a 404.
  '/changelog/*',
  // The workflow guides (client/data/guides/catalog.js); an unknown slug is a 404.
  '/guides/*',
  // The developer docs (client/data/developers/catalog.js); an unknown slug is a 404.
  '/developers/*',
  // Original data reports (client/data/reports/index.js), one per published
  // production dataset; any other slug is a 404. None is published until the
  // owner approves a production run (docs/reports/README.md). Their index,
  // /reports, is likewise a 404 until one is published.
  '/reports',
  '/reports/*',
]

// Board rows 8 + 44 — the thin half of the `/templates/types/*` taxonomy.
//
// `data/forms/templates/types.json` is a 96-entry English-slug taxonomy carried
// over from upstream OpnForm. Measured 2026-07-30 against Search Console
// (`sc-domain:formy.co.il`, all countries, 2026-01-01 -> 2026-07-30, i.e. the
// property's entire history — first data 2026-05-01) and against the live
// production HTML of all 96 URLs:
//
//   - 85 of 96 have never received a single impression. Verified twice, two
//     independent ways (the bulk `page`-dimension report and a per-URL
//     `page equals` query). Both agree on all 96 URLs.
//   - 56 of 96 render one template or fewer; 6 render none at all and print
//     "לא נמצאו תבניות." A category page that lists a single item is a
//     duplicate wrapper around that item's detail page, and one that lists
//     nothing is a soft 404. Neither can earn a ranking.
//   - Israeli demand is for *named* forms (Google autocomplete for "טופס בקשה"
//     returns "טופס בקשה לתו חניה", "טופס בקשה לרישום מקרקעין"), not for
//     generic form-type categories. "תבניות טפסים" returns no suggestions.
//
// The slugs below are the intersection: zero impressions AND zero clicks over
// all available history AND at most one rendered template. They are noindexed
// (follow — the internal link to the one template they wrap must keep flowing)
// and dropped from the sitemap so crawl demand moves to the URLs that can rank.
//
// Deliberately NOT listed: the 11 type URLs with any impression at all, and the
// 34 zero-impression type URLs that do aggregate 2+ templates. Those have a
// demand problem, not a structural one, and pruning them needs its own pass.
//
// 2026-10-11 second pass (docs/seo/decision-log/2026-10-11-google-ai-content-guidance.md):
// four more zero-impression hubs that render at most two templates —
// `alumni_forms`, `product_inquiry_forms`, `sponsorship_forms`,
// `warranty_forms`. Same rule otherwise: a hub with any impression stays.
//
// 2026-11-02 third pass, the "own pass" the July note asked for
// (docs/seo/decision-log/2026-11-02-seo-booster-policy-fixes.md): 25 hubs
// that list between 2 and 63 templates but have never earned a single impression
// (Search Analytics, all countries, web, the whole retained history to
// 2026-10-31; the property's first row for any hub is 2026-05-13), and
// whose server HTML had fewer than 300 words of their own (seo-booster crawl
// of 2026-11-02: 79-98% of their main text repeated verbatim on six or more
// pages). They are browse pages for people, not search destinations, so they
// stay reachable, followed and linked from the templates they list.
// `payment_forms` stays: one impression, June 2026. Every hub with any
// impression stays, as before.
//
// 2026-11-05 fourth pass, the helpful content audit
// (docs/seo/audits/2026-11-helpful-content/; decision log
// docs/seo/decision-log/2026-11-05-helpful-content-template-hub-noindex.md,
// approved as item 9 of the owner's list in
// docs/seo/decision-log/2026-11-04-helpful-content-standard.md). The audit
// judged each hub as a page for people; Search Console sets the order of
// work, never the verdict, so "any impression stays" ends here. None of the
// sixteen type hubs left earned a click in 90 days, and their copy is mostly
// the series' own (about 72 words each, 77% repeated). A hub of three or
// more templates is a browse list: `donation_forms`, `evaluation_forms`,
// `event_registration_forms`, `field_report_forms`, `lead_generation_forms`,
// `legal_forms`, `payment_forms` and `request_forms`. So is
// `research_forms`, whose two unrelated templates have no page to merge
// into. The seven hubs of one or two templates that do have such a page are
// merged into it on their own (item 10), not listed here.
//
// Rollback: delete this array (and the mirrored nuxt.config.ts route rules) and
// the URLs return to the sitemap as indexable on the next deploy. Nothing is
// deleted or redirected, so no content or URL is lost.
export const PRUNED_TEMPLATE_TYPE_SLUGS = [
  'IT_helpdesk_forms',
  'absence_reporting_forms',
  'abstract_forms',
  'account_statement_request_forms',
  'alumni_forms',
  'application_forms',
  'appointment_forms',
  'audit_forms',
  'authorization_forms',
  'award_forms',
  'beneficiary_assistance_forms',
  'benefits_forms',
  'booking_forms',
  'business_partnership_proposal_forms',
  'calculation_forms',
  'cancellation_forms',
  'career_development_forms',
  'checklist_forms',
  'collaboration_forms',
  'consent_forms',
  'contact_forms',
  'content_forms',
  'customer_feedback_forms',
  'customer_information_forms',
  'dispute_resolution_forms',
  'donation_forms',
  'employee_feedback_forms',
  'employment_forms',
  'enrollment_forms',
  'escalation_forms',
  'evaluation_forms',
  'event_registration_forms',
  'expense_reimbursement_forms',
  'feedback_forms',
  'field_report_forms',
  'field_trip_forms',
  'file_upload_forms',
  'financial_education_forms',
  'fundraising_campaign_sign_up_forms',
  'fundraising_forms',
  'incident_report_forms',
  'inspection_forms',
  'interview_forms',
  'lead_generation_forms',
  'leave_forms',
  'legal_forms',
  'loan_application_forms',
  'maintenance_forms',
  'medical_forms',
  'medical_release_forms',
  'membership_forms',
  'network_access_forms',
  'newsletter_subscription_forms',
  'non-disclosure_forms',
  'order_forms',
  'payment_forms',
  'permission_forms',
  'petition_forms',
  'polls',
  'product_inquiry_forms',
  'product_review_forms',
  'proposal_forms',
  'purchase_forms',
  'purchase_order_forms',
  'questionnaire_templates',
  'quiz_forms',
  'quote_forms',
  'recommendation_forms',
  'registration_forms',
  'report_forms',
  'request_forms',
  'research_forms',
  'reservation_forms',
  'sales_lead_capture_forms',
  'software_license_forms',
  'sponsorship_forms',
  'subscription_forms',
  'survey_templates',
  'technical_support_forms',
  'telecommuting_forms',
  'testimonial_forms',
  'tracking_forms',
  'training_forms',
  'vendor_registration_forms',
  'volunteer_forms',
  'voting_forms',
  'warranty_forms',
  'wedding_forms',
  'workshop_forms',
]

export const PRUNED_TEMPLATE_TYPE_PATHS = PRUNED_TEMPLATE_TYPE_SLUGS
  .map((slug) => `/templates/types/${slug}`)

// The page component reads this so the rendered HTML carries `noindex, follow`
// too, not only the `X-Robots-Tag` response header. Both signals say the same
// thing; shipping both means an SWR-cached edge response cannot serve an
// indexable page.
export const isPrunedTemplateTypeSlug = (slug) => {
  return PRUNED_TEMPLATE_TYPE_SLUGS.includes(String(slug ?? ''))
}

// The thin end of the `/templates/industries/*` taxonomy (60 hubs from
// upstream OpnForm). Measured 2026-10-11 against Search Console
// (`sc-domain:formy.co.il`, all countries, 2025-06-12 -> 2026-10-08, the whole
// retained history) and the live production HTML of every industry hub:
//
//   - 9 hubs have no template tagged with their industry at all; they list
//     hand-picked generic templates instead. 26 more have exactly one.
//   - Google's spam policies name thin pages that target a query and funnel to
//     the same generic content (doorways, scaled content abuse). A hub that
//     wraps one or two templates is a duplicate of those templates' own pages.
//
// The slugs below render at most two templates AND have never earned a click.
// They are noindexed (follow, so links to the templates keep flowing) and
// dropped from the sitemap. Hubs with any click stay indexable even when thin
// (parent-teacher conferences, tutoring, student absence), as do all hubs
// rendering three or more templates. Rollback is the same as for types:
// delete the array and the mirrored nuxt.config.ts route rules.
//
// One exception to the template count (2026-10-17, SEO + GEO plan item #46):
// `event_forms` renders four templates under generic copy, has never earned a
// click and had one impression from 2026-07-17 to 2026-10-14, and its intent
// ("טופס הרשמה לאירוע", "אישור הגעה לאירוע") belongs to
// /solutions/event-registration in keyword-map.json. The hub stays a followed
// browse page that links that owner, and each of its templates keeps its own
// indexable page.
//
// 2026-11-02 (docs/seo/decision-log/2026-11-02-seo-booster-policy-fixes.md):
// `travel_forms`, the one industry hub with no impression at all in the whole
// retained history (all countries, to 2026-10-31) and no guide of its own:
// 107 words of its own in the server HTML, 86% of its main text repeated on
// six or more pages. `childcare_forms`, the other hub with no impression,
// keeps its hand-written guide and stays indexable.
//
// 2026-11-05, the helpful content audit (docs/seo/audits/2026-11-helpful-content/;
// decision log docs/seo/decision-log/2026-11-05-helpful-content-template-hub-noindex.md,
// approved as item 9 of the owner's list in
// docs/seo/decision-log/2026-11-04-helpful-content-standard.md). The audit
// judged each hub as a page for people; Search Console sets the order of
// work, never the verdict, so a click no longer keeps a thin hub in the index
// (`tutoring_forms` was kept for one). Twenty-three hubs stay as followed
// browse pages, out of the index:
//   - another page serves their reader, and the hub links it:
//     `charity_forms` (/solutions/forms-for-nonprofits),
//     `customer_service_forms` (/solutions/customer-service-forms),
//     `education_forms` (/solutions/forms-for-schools), `entertainment_forms`
//     and `event_planning_forms` (/solutions/event-registration, as for
//     `event_forms`), `marketing_forms` (/solutions/agency-forms and
//     /solutions/lead-generation-forms), `services_forms`
//     (/solutions/field-service-forms) and `financial_forms`
//     (/templates/israeli-government-forms);
//   - their copy promised what the product doesn't do, now cut:
//     `auction_forms` (an unsourced tax answer), `defense_forms` (offline
//     capture, per-role access), `food_and_beverage_forms` (HACCP logs),
//     `medical_device_forms` (an unnamed regulatory fit), `pharmacy_forms`
//     (automatic patient updates) and `technology_forms` (automatic tagging);
//   - the templates the job needs don't exist yet: `insurance_forms`
//     (claims, policy changes), `photography_forms` (booking, shoot brief),
//     `sports_forms` (club registration) and `healthcare_forms`, which lists
//     the medical-data templates /solutions/forms-for-clinics says not to
//     rely on;
//   - a grid with nothing of its own: `alumni_forms` (17 of its 19 cards are
//     on the education hub), `banking_forms` (a bank's own forms),
//     `ecommerce_forms` (a shop's paid order can't take money today),
//     `it_forms` (the technology hub's cards) and `tutoring_forms` (one card).
// The same audit merged the parent-teacher conference and student absence
// hubs, which clicks had kept, into /solutions/forms-for-schools: a merged hub
// answers a 301 from LEGACY_MARKETING_REDIRECTS and leaves the taxonomy
// (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md).
export const PRUNED_TEMPLATE_INDUSTRY_SLUGS = [
  'accounting_forms',
  'alumni_forms',
  'animal_shelter_forms',
  'auction_forms',
  'banking_forms',
  'charity_forms',
  'church_forms',
  'customer_service_forms',
  'cybersecurity_forms',
  'defense_forms',
  'ecommerce_forms',
  'education_forms',
  'entertainment_forms',
  'event_forms',
  'event_planning_forms',
  'fan_clubs_forms',
  'financial_forms',
  'food_and_beverage_forms',
  'food_drive_forms',
  'healthcare_forms',
  'insurance_forms',
  'it_forms',
  'marketing_forms',
  'medical_device_forms',
  'music_forms',
  'networking_forms',
  'patient_satisfaction_forms',
  'performing_arts_forms',
  'pharmacy_forms',
  'photography_forms',
  'product_review_forms',
  'research_forms',
  'salon_forms',
  'seo_forms',
  'services_forms',
  'sports_forms',
  'student_forms',
  'technology_forms',
  'travel_forms',
  'tutoring_forms',
  'university_forms',
  'vendor_registration_forms',
  'veterinary_service_forms',
  'warranty_registration_forms',
]

export const PRUNED_TEMPLATE_INDUSTRY_PATHS = PRUNED_TEMPLATE_INDUSTRY_SLUGS
  .map((slug) => `/templates/industries/${slug}`)

export const isPrunedTemplateIndustrySlug = (slug) => {
  return PRUNED_TEMPLATE_INDUSTRY_SLUGS.includes(String(slug ?? ''))
}

// Route names whose page already renders its own <footer>. `layouts/default.vue`
// skips the shared SiteFooter on these so a page never ships two footers.
// Kept as route NAMES, not paths, because `/templates/israeli-government-forms`
// and `/templates/survey-templates` are static pages that shadow the
// `/templates/[slug]` route and do NOT render TemplatePageFooter — a path
// pattern like `/templates/*` would wrongly exclude them.
export const ROUTE_NAMES_WITH_OWN_FOOTER = [
  'templates',
  'templates-slug',
  'templates-types-slug',
  'templates-industries-slug',
]

// Marketing pages kept out of the index on purpose that still carry the shared
// footer, so the accessibility statement and legal links stay one Tab away.
// Every NOINDEXED_MARKETING_PAGES path keeps it too.
export const NOINDEX_MARKETING_PATHS_WITH_FOOTER = ['/open-source']

// Permanent marketing aliases use a 301 without an additional noindex rule.
// Sources stay sitemap-excluded; destinations must remain indexable.
// Private pages and nonproduction deployment restrictions are separate policies.
export const LEGACY_MARKETING_REDIRECTS = Object.freeze({
  '/ai-form-builder': '/features/ai-form-builder',
  '/industry': '/solutions/forms-for-accountants',
  '/opnform-vs-123formbuilder': '/compare',
  '/opnform-vs-fillout': '/compare',
  '/opnform-vs-formbricks': '/compare',
  '/opnform-vs-formio': '/compare',
  '/opnform-vs-googleforms': '/compare/google-forms',
  '/opnform-vs-heyform': '/compare',
  '/opnform-vs-jotform': '/compare/jotform',
  '/opnform-vs-tally': '/compare/tally',
  // /compare/typeform is indexed again since 2026-11-26 (owner's decision).
  '/opnform-vs-typeform': '/compare/typeform',
  '/opnform-vs-youform': '/compare',
  '/blog/how-to-create-form-101-online': '/templates/form-101',
  '/blog/how-to-digitally-sign-pdf-document': '/blog/how-to-sign-a-pdf',
  '/blog/digital-signature-on-document': '/blog/digital-signature-complete-guide',
  '/solutions/digital-signature-for-business': '/features/digital-signature',
  '/solutions/appointment-scheduling': '/features/appointment-booking',
  '/templates/contact-form-template': '/templates/client-inquiry-service-request-form-template',
  '/templates/customer-feedback-form-template': '/templates/customer-feedback-and-survey-form-template',
  // The industry hub this alias used to name is noindexed since 2026-11-05.
  '/templates/types/pharmacy_forms': '/templates',
  '/templates/client-inquiry-service-request-form-template-1': '/templates/client-inquiry-service-request-form-template',
  '/templates/december-holiday-event-registration-form-template-1': '/templates/business-event-registration-form-template',
  '/templates/donation-form-template-for-online-fundraising-1': '/templates/donation-form-template',
  '/templates/employee-exit-interview-form-template-1': '/templates/employee-exit-interview-form-template',
  '/templates/leave-request-form-template-1': '/templates/leave-request-form-template',
  '/templates/product-inquiry-and-quote-request-form-template-1': '/templates/product-inquiry-and-quote-request-form-template',
  '/templates/warehouse-inventory-check-in-form-template-1': '/templates/warehouse-inventory-check-in-form-template',
  '/templates/donation-form-template-for-online-fundraising': '/templates/donation-form-template',
  '/templates/international-job-application-form-template': '/templates/job-application-form-template',
  '/templates/warehouse-inventory-check-in-template': '/templates/warehouse-inventory-check-in-form-template',
  '/templates/sponsor-a-childproject-form-template': '/templates/donation-form-template',
  '/templates/wholesalebulk-purchase-inquiry-form-template': '/templates/product-inquiry-and-quote-request-form-template',
  // 2026-10-11: same form fields, near-identical copy, zero clicks on the source.
  '/templates/customer-support-request-form-template': '/templates/customer-support-and-inquiry-form-template',
  // 2026-10-14: withdrawn. The upstream catalogue dropped the template the page
  // localized, so it answered 404, and MBTI is a third party's registered mark.
  // DISC is the closest behavioural-assessment page.
  '/templates/mbti-assessment-form-template': '/templates/disc-survey-form-template',
  // 2026-10-14: the slug echoed NotionForms, upstream's former name. The guide
  // covers Formy's webhook and never involved Notion.
  '/integrations/how-to-trigger-a-webhook-on-a-new-notion-form-submission': '/features/webhooks',
  // 2026-11-05: retired into the form-116 page (helpful content audit 2026-11;
  // owner's list item 4 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // The tax coordination calculator lives on that page with its sources and
  // known-answer tests. The section 44 widget was removed rather than
  // corrected: the page quotes the Ordinance, and /blog/form-116-explained
  // works an example.
  '/tools/tax-coordination-calculator': '/templates/form-116',
  '/tools/disability-relative-credit-calculator': '/templates/form-116',
  // 2026-11-05: retired into the form-119 page (helpful content audit 2026-11;
  // owner's list item 4 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // The page states the points and years per track from sections 40ג and 40ד
  // of the Ordinance, which the source-lookup widget only pointed to.
  '/tools/degree-credit-calculator': '/templates/form-119',
  // 2026-11-05: retired (helpful content audit 2026-11; owner question 10).
  // A refund and entitlement guide, outside Formy's focus, that repeated the
  // Form 119 pages. One hop to the form-119 page, never through
  // /blog/form-119-explained.
  '/blog/tuition-tax-credit-guide': '/templates/form-119',
  // 2026-11-05: merged into the price quote generator (helpful content audit
  // 2026-11; owner's list item 4 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // The generator adds or extracts VAT, offers 0%, and its page carries the
  // rate history: docs/seo/decision-log/2026-11-05-helpful-content-vat-merge.md.
  '/tools/vat-calculator': '/tools/price-quote-generator',
  // 2026-11-05: merged into the signature maker (helpful content audit 2026-11;
  // owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The tool page took the guide's paper route (#paper):
  // docs/seo/decision-log/2026-11-05-helpful-content-signature-guide-merge.md.
  '/blog/signature-maker-guide': '/tools/signature-maker',
  // 2026-11-05: retired into the form-135 page (helpful content audit 2026-11;
  // owner's list item 4 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // The estimator promised refunds six years back but priced them all with the
  // 2026 brackets; the page explains the refund request and sends "how much"
  // to the Tax Authority's own simulator.
  '/tools/tax-refund-estimator': '/templates/form-135',
  // 2026-11-05: merged into the form-116 page (helpful content audit 2026-11;
  // owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The page took over its cancellation and situation
  // notes, each checked against the Tax Authority's guide; the out-of-date
  // extension paragraph and the unsourced rules were left behind.
  '/blog/tax-coordination-guide': '/templates/form-116',
  // 2026-11-05: merged into the template it duplicated (helpful content audit
  // 2026-11; owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The template took over the guide's per-trade notes,
  // the site diary and the corrected hours-register rules:
  // docs/seo/decision-log/2026-11-05-helpful-content-work-log-and-employment.md.
  '/blog/work-log-guide': '/templates/work-log-form-template',
  // 2026-11-05: merged into the employment agreement template (helpful content
  // audit 2026-11; owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The template already held everything the guide said,
  // with the notice law's deadlines and the change-of-terms exceptions the
  // guide left out, so nothing moved:
  // docs/seo/decision-log/2026-11-05-helpful-content-work-log-and-employment.md.
  '/blog/employment-contract-guide': '/templates/employment-agreement-form-template',
  // 2026-11-05: retired into the onboarding template (helpful content audit
  // 2026-11; owner's list item 9 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // A US benefits enrollment form (health, dental and vision plans and a
  // 401(k)) that Israeli employers have no use for. The pension fund question
  // on the onboarding form is the Israeli counterpart, so nothing moved:
  // docs/seo/decision-log/2026-11-05-helpful-content-brokerage-and-building-committee.md.
  '/templates/employee-benefits-enrollment-form-template': '/templates/employee-onboarding-form-template',
  // 2026-11-05: merged into the digital stamp guide (helpful content audit
  // 2026-11; owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The guide already embeds the same generator
  // (#stamp-maker), whose note carries the tool page's limits paragraph, and
  // took its two answers on round or rectangular stamps and on what is kept:
  // docs/seo/decision-log/2026-11-05-helpful-content-signature-cluster.md.
  '/tools/stamp-maker': '/blog/digital-stamp-guide',
  // 2026-11-05: merged into the signing feature page (helpful content audit
  // 2026-11; owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The feature page's #use-cases took the solution's
  // recurring processes: one form per process, a separate submission per
  // signer, what a public link, a signing round and bulk send each do, and the
  // processes themselves:
  // docs/seo/decision-log/2026-11-05-helpful-content-signature-cluster-batch-2.md.
  '/solutions/digital-signature': '/features/digital-signature',
  // 2026-11-05: retired into the agency solution page (helpful content audit
  // 2026-11; owner's list item 9 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // A generic guide that repeated the agency page's own steps for freelancers
  // and studios and stated the signature law without a source, so nothing moved:
  // docs/seo/decision-log/2026-11-05-helpful-content-signature-cluster-batch-3.md.
  '/blog/digital-signature-for-freelancers': '/solutions/agency-forms',
  // 2026-11-05: merged into the signature information security guide (helpful
  // content audit 2026-11; owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The guide took its phishing and suspected-forgery
  // sections, rewritten from what Formy's signing requests and response panel
  // really do:
  // docs/seo/decision-log/2026-11-05-helpful-content-signature-cluster-batch-3.md.
  '/blog/digital-signature-cyber-risks': '/blog/digital-signature-information-security',
  // 2026-11-05: merged into the real estate solution page (helpful content
  // audit 2026-11; owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The page already held the post's document list and the
  // brokers' written order; it took the Land Law and Rental Law writing rules
  // with their sources. The rental queries went to /guides/apartment-rental:
  // docs/seo/decision-log/2026-11-05-helpful-content-signature-cluster-batch-3.md.
  '/blog/digital-signature-real-estate': '/solutions/real-estate-forms',
  // 2026-11-05: template hubs merged into the page that serves their reader
  // (helpful content audit 2026-11; owner's list item 10 of
  // docs/seo/decision-log/2026-11-04-helpful-content-standard.md, owner
  // question 12). Each target took in what was true and useful first, and
  // the hub's slug left the template taxonomy:
  // docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md.
  '/templates/industries/advertising_forms': '/solutions/agency-forms',
  '/templates/industries/aerospace_forms': '/templates/industries/manufacturing_forms',
  '/templates/industries/business_forms': '/templates',
  '/templates/industries/fitness_forms': '/solutions/fitness-forms',
  '/templates/industries/gaming_forms': '/solutions/event-registration',
  '/templates/industries/parent-teacher_conference_forms': '/solutions/forms-for-schools',
  '/templates/industries/plastics_forms': '/templates/industries/manufacturing_forms',
  '/templates/industries/student_absence_reporting_form': '/solutions/forms-for-schools',
  '/templates/industries/web_design_forms': '/solutions/agency-forms',
  '/templates/types/complaint_forms': '/solutions/customer-service-forms',
  '/templates/types/return_forms': '/templates/industries/retail_forms',
  '/templates/types/rsvp_forms': '/solutions/event-registration',
  '/templates/types/signup_forms': '/solutions/event-registration',
  '/templates/types/summer_camp_surveys': '/templates/industries/summer_camps_forms',
  '/templates/types/ticket_submission_forms': '/templates/it-helpdesk-ticket-submission-form-template',
  '/templates/types/job_application_forms': '/templates/industries/human_resources_forms',
  // 2026-11-05: retired into the membership template (helpful content audit
  // 2026-11; owner's list item 9 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // A fan club sign-up has no reader among Formy's audience, and nothing on
  // the page was specific to fan clubs beyond membership tiers and a birthday
  // field, so nothing moved:
  // docs/seo/decision-log/2026-11-05-helpful-content-template-noindex-retire.md.
  '/templates/fan-club-membership-registration-template': '/templates/membership-registration-template',
  // 2026-11-05: retired into the patient registration template (helpful
  // content audit 2026-11; owner's list item 9 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // A US insurance eligibility check (policy number, billing, US address
  // fields) that models no Israeli process. The registration template asks for
  // the health fund or insurer, so nothing moved:
  // docs/seo/decision-log/2026-11-05-helpful-content-health-batch-5.md.
  '/templates/health-insurance-verification-template': '/templates/patient-registration-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The complaint form took in
  // its complaint type, requested remedy and earlier complaint number.
  '/templates/escalation-and-complaint-resolution-form-template': '/templates/customer-complaint-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The customer feedback form
  // took in its labelled five-level satisfaction question.
  '/templates/customer-feedback-and-satisfaction-survey-template': '/templates/customer-feedback-and-survey-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The customer feedback form
  // already asked everything it asked.
  '/templates/customer-feedback-survey-template': '/templates/customer-feedback-and-survey-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The customer feedback form
  // took in its service aspects, as one matrix.
  '/templates/service-feedback-template': '/templates/customer-feedback-and-survey-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The customer feedback page
  // took in its advice on a yearly survey against one after a purchase.
  '/templates/january-client-feedback-survey-template': '/templates/customer-feedback-and-survey-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The customer details update
  // form took in its previous address, new address and effective date.
  '/templates/change-of-address-form-template': '/templates/customer-information-update-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The support form took in
  // its fault questions, shown when the customer picks a technical fault.
  '/templates/technical-support-request-form-template': '/templates/customer-support-and-inquiry-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The audience feedback survey
  // took in its overall rating and its come-again question.
  '/templates/december-holiday-feedback-survey-form-template': '/templates/audience-feedback-and-satisfaction-survey-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The course evaluation took
  // in its rating matrix and now serves training cohorts too.
  '/templates/training-feedback-survey-template': '/templates/course-evaluation-survey-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The sponsorship proposal
  // already asks everything it asked, and its intro names sponsorship requests.
  '/templates/sponsorship-request-form-template': '/templates/event-sponsorship-proposal-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The ticket order took in
  // its optional donation amount and its dietary needs question.
  '/templates/charity-event-registration-template': '/templates/event-ticket-purchase-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The ticket order took in
  // its optional phone number.
  '/templates/gaming-event-ticket-purchase-form-template': '/templates/event-ticket-purchase-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The purchase request took in
  // its licence questions, shown when the item is software, and its justification.
  '/templates/software-license-request-form-template': '/templates/hardware-or-software-purchase-request-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The handover record took in
  // its loan request step: the equipment asked for, for how many days, and why.
  '/templates/it-equipment-loan-request-form-template': '/templates/employee-equipment-handover-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The product inquiry took in
  // its business questions, its product list upload and its delivery date.
  '/templates/wholesale-bulk-purchase-inquiry-form-template': '/templates/product-inquiry-and-quote-request-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The cancellation request took
  // in its reasons and the identifiers a cancellation notice carries by law.
  '/templates/account-closure-request-form-template': '/templates/subscription-cancellation-request-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges.md). The goods donation took in
  // an optional offer of help beside the items, and says these are in-kind gifts.
  '/templates/in-kind-donation-form-template-streamline-your-donations': '/templates/clothing-and-goods-donation-form-template',
  // 2026-11-06: merged into the form-1346 page (helpful content audit 2026-11;
  // owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The page took the VAT, customs and excise thresholds
  // and deadlines and who the duty applies to, each from the law and the
  // forms; the post's unsourced claims were left behind:
  // docs/seo/decision-log/2026-11-06-helpful-content-forms-1345-and-1346.md.
  '/blog/form-1346-explained': '/templates/form-1346',
  // 2026-11-06: merged into the form-1345 page (helpful content audit 2026-11;
  // owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The page took both kinds of reportable opinion, the
  // income condition and the 60 days after a late opinion, each from the law
  // and the forms; the post's unsourced claims were left behind:
  // docs/seo/decision-log/2026-11-06-helpful-content-forms-1345-and-1346.md.
  '/blog/form-1345-explained': '/templates/form-1345',
  // 2026-11-06: merged into the form-250 page (helpful content audit 2026-11;
  // owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The page took who fills in and signs בל/250, that it
  // is not a claim (בל/211), the self-employed's בל/283 and the form's edition,
  // each from National Insurance's form and pages; the post's unsourced claims
  // were left behind:
  // docs/seo/decision-log/2026-11-06-helpful-content-forms-250-and-5329.md.
  '/blog/form-250-explained': '/templates/form-250',
  // 2026-11-06: merged into the form-5329 page (helpful content audit 2026-11;
  // owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The page took the 120 days and section 135, the
  // offence in section 216(1) and the contrast with form 5329ב, each from the
  // forms, the service pages and the Ordinance; the post's unsourced claims
  // were left behind:
  // docs/seo/decision-log/2026-11-06-helpful-content-forms-250-and-5329.md.
  '/blog/form-5329-explained': '/templates/form-5329',
  // 2026-11-06: merged into the personal data request template (helpful
  // content audit 2026-11; owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md).
  // A copy of a support chat is a request to inspect personal data under s.13
  // of the Privacy Protection Law; the target took in the request, with the
  // conversation's channel and date:
  // docs/seo/decision-log/2026-11-06-helpful-content-privacy-accessibility-batch-6.md.
  '/templates/live-chat-transcript-request-form-template': '/templates/personal-data-deletion-request-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The reunion RSVP took in
  // its class year, role, workplace and LinkedIn fields, and an unticked opt-in
  // to keep the details for future reunions, after the privacy notice.
  // 2026-11-26: the reunion template retired too (US-only), so this follows it
  // to the event registration page in one hop.
  '/templates/alumni-contact-update-form-template': '/solutions/event-registration',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The reunion RSVP took in
  // its dietary multi-select and the name tag fields, and says how to cap places.
  // 2026-11-26: follows the retired reunion template, in one hop.
  '/templates/alumni-event-registration-form-template': '/solutions/event-registration',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The donation form took in
  // its designations as an optional purpose, and receipt details in Israeli
  // terms.
  '/templates/alumni-donation-and-fundraising-form-template': '/templates/donation-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). A donor fills the
  // donation form; the employer section stays out, as the donation template's own
  // record asks.
  '/templates/matching-gift-donation-form-template': '/templates/donation-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The donation form took in
  // its sponsorship as a kind of gift, with whom or what it sponsors and for how
  // long.
  '/templates/sponsor-a-child-or-project-form-template': '/templates/donation-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The donation form says
  // how the donor pays, in place of its payment method choice.
  '/templates/fundraising-campaign-sign-up-form-template': '/templates/donation-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The membership form took
  // in its annual or lifetime choice, the class year and the renewal case.
  '/templates/alumni-association-membership-renewal-template': '/templates/membership-registration-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The newsletter took in
  // its optional class year.
  '/templates/alumni-newsletter-subscription-form-template': '/templates/newsletter-subscription-and-updates-preferences-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The newsletter took in
  // its causes as a worked example, with the donation request case of s.30א(ב1).
  '/templates/charity-newsletter-subscription-form-template': '/templates/newsletter-subscription-and-updates-preferences-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The newsletter took in
  // its topics as a culture venue's worked example.
  '/templates/entertainment-newsletter-subscription-form-template': '/templates/newsletter-subscription-and-updates-preferences-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The scholarship form took
  // in its three tracks and the class year.
  '/templates/alumni-scholarship-application-form-template': '/templates/scholarship-application-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b2.md). The volunteer form took
  // in its skills, its days and the class year, and asks about roles with minors.
  '/templates/alumni-volunteer-sign-up-template': '/templates/volunteer-application-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b3.md). The business event page
  // took in the number of people coming, and how to count them under the cap.
  '/templates/december-holiday-event-registration-form-template': '/templates/business-event-registration-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b3.md). The business event page
  // took in its "how did you hear about us" question.
  '/templates/financial-education-workshop-registration-form-template': '/templates/business-event-registration-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b3.md). The business event page
  // took in its tracks, as a session choice, and its previous experience question.
  '/templates/it-training-registration-form-template': '/templates/business-event-registration-form-template',
  // 2026-11-06: merged (owner's list item 10; decision log
  // 2026-11-06-helpful-content-template-merges-3b3.md). The product return form
  // took in its size or model reason, and asks which resolution the customer wants.
  '/templates/product-return-and-exchange-request-form-template': '/templates/product-return-and-exchange-form-template',
  // 2026-11-06: merged into the form-101 page (helpful content audit 2026-11;
  // owner's list item 10 of docs/seo/decision-log/2026-11-04-helpful-content-standard.md,
  // owner question 12). The page took the form's parts, א to י, from its
  // 11.2025 edition, and the week from starting work and the week for a
  // change from the deduction regulations; the post's example and its
  // disclaimers were left behind:
  // docs/seo/decision-log/2026-11-06-helpful-content-form-101.md.
  '/blog/how-to-fill-form-101': '/templates/form-101',
  // 2026-11-12: merged into the form-501 page (official forms, lane F, batch
  // B1; the 6 Nov precedent of the 250, 5329, 1345 and 1346 explainers). The
  // page took the filing routes, the 3010 rule in both of National Insurance's
  // versions, the claim for a wage rise of more than 20% and both of the
  // employer-compensation periods its pages give, each from National
  // Insurance's pages and form as read on 12.11.2026; the post's unsourced
  // claims were left behind:
  // docs/seo/decision-log/2026-11-12-official-forms-btl.md.
  '/blog/form-501-explained': '/templates/form-501',
  // 2026-11-18: merged into the comparisons hub (helpful content verdict
  // "merge (/compare)"; lane H, batch H1b, on the coordinator's ruling of
  // 18 November 2026). Its rows on other products were undated, so they were
  // left behind; the hub takes its selection criteria in H3:
  // docs/seo/decision-log/2026-11-18-compare-h1b-switching-pages.md.
  '/blog/digital-form-systems-comparison': '/compare',
  // 2026-11-21: merged into its comparison (helpful content verdict "merge
  // (/compare/google-forms)"; lane H, compare item 1, on the coordinator's
  // ruling of 21 November 2026). The import specifics, archive, FAQ and the
  // "stay" case moved there:
  // docs/seo/decision-log/2026-11-21-google-forms-cluster.md.
  '/solutions/google-forms-alternative': '/compare/google-forms',
  // 2026-11-26, the owner's SEO decisions (DECISIONS.md, "SEO"): the open
  // merge and retire verdicts of the 4 Nov audit, and the US-only templates
  // translated from OpnForm's library (SEO report P0-1). Every source left the
  // site in the same commit:
  // docs/seo/decision-log/2026-11-26-seo-geo-helpful-content-sweep.md.
  '/blog/anonymous-survey-guide': '/solutions/online-survey-builder',
  '/blog/appointment-booking-form-guide': '/features/appointment-booking',
  '/blog/benefits-of-digital-forms': '/solutions/digital-forms',
  '/blog/contact-form-guide': '/features/embed-forms',
  '/blog/customer-satisfaction-survey-guide': '/solutions/customer-feedback-survey',
  '/blog/digital-signature-benefits': '/features/digital-signature',
  '/blog/employee-satisfaction-survey-guide': '/templates/employee-feedback-and-satisfaction-survey-template',
  '/blog/event-registration-form-guide': '/solutions/event-registration',
  '/blog/how-to-build-a-survey': '/solutions/online-survey-builder',
  '/blog/lead-form-guide': '/solutions/lead-generation-forms',
  // Both payment pages go to the feature page, which stays out of the index
  // until in-form payments are public, and says so (allowNoindexTarget).
  '/blog/online-payment-form-guide': '/features/payment-forms',
  '/integrations/how-to-add-a-payment-field-and-start-accepting-payments-with-stripe': '/features/payment-forms',
  '/blog/online-registration-form-guide': '/solutions/event-registration',
  '/blog/rsvp-form-guide': '/solutions/event-registration',
  '/compare/docusign-alternatives-israel': '/compare/docusign',
  '/features/crm-integration': '/features/zapier-make-integration',
  '/features/notion-integration': '/features/zapier-make-integration',
  '/features/form-branding': '/features/white-label',
  '/features/form-templates': '/templates',
  '/features/monday-integration': '/integrations/how-to-connect-your-form-with-monday',
  '/features/slack-integration': '/integrations/how-to-enable-slack-notifications-on-your-form',
  '/features/unlimited-responses': '/pricing',
  '/integrations/how-to-trigger-a-webhook-on-a-new-form-submission': '/features/webhooks',
  '/solutions/hr-forms-and-recruitment': '/templates/industries/human_resources_forms',
  '/solutions/online-form-builder': '/solutions/digital-forms',
  '/solutions/registration-form-builder': '/solutions/event-registration',
  '/templates/appointment-request-form-template': '/features/appointment-booking',
  '/templates/direct-deposit-authorization-form-template': '/templates/employee-onboarding-form-template',
  '/templates/legal-petition-form-template': '/templates/legal-matter-client-enquiry-form-template',
  // The duplicate of the product warranty page (same H1, same seven fields).
  // The target is a translated skeleton out of the index until its rewrite, so
  // it is a noindexed template (NOINDEXED_TEMPLATES), live and followed.
  '/templates/warranty-registration-form-template': '/templates/product-warranty-registration-form-template',
  // US-only jobs with a Formy page for the same reader.
  '/templates/alumni-yearbook-submission-form-template': '/solutions/forms-for-schools',
  '/templates/field-trip-permission-slip-form-template': '/solutions/forms-for-schools',
  '/templates/alumni-reunion-rsvp-and-information-form-template': '/solutions/event-registration',
  '/templates/gaming-tournament-registration-form-template': '/solutions/event-registration',
  '/templates/charitable-gift-receipt-request-form-template': '/solutions/forms-for-nonprofits',
  '/templates/food-drive-donation-collection-form-template': '/solutions/forms-for-nonprofits',
  '/templates/activepieces-lead-capture-automation-template': '/features/webhooks',
  // 2026-11-21: merged into the pricing guide (helpful content verdict "merge
  // (/blog/digital-signature-pricing-israel)"; lane H, batch H3, on the
  // coordinator's ruling of 21 November 2026). The checklist, SignFlow's and
  // PowerDoc's dated add-ons and what Formy doesn't charge for moved there:
  // docs/seo/decision-log/2026-11-21-compare-h3-blog-comparisons.md.
  '/blog/digital-signature-hidden-costs': '/blog/digital-signature-pricing-israel',
})

// A sitemap exclusion does not necessarily require a noindex directive.
export const REDIRECTED_MARKETING_PATHS = Object.freeze(Object.keys(LEGACY_MARKETING_REDIRECTS))

const freezeRetiredPages = (pages) => Object.freeze(Object.fromEntries(
  Object.entries(pages).map(([path, { approval, decision, next = [] }]) => [path, Object.freeze({
    approval,
    decision,
    next: Object.freeze(next.map((link) => Object.freeze({ ...link }))),
  })]),
))

// Marketing pages removed for good, with no page of ours that does their job.
// A page that moves into another page is a 301 above, never an entry here.
// server/middleware/canonical-marketing-redirect.js answers each one 410 Gone,
// on the main and preview hosts, for GET and HEAD, with or without a trailing
// slash or a query string, before any 301 could touch it. error.vue says the
// page was removed and offers the entry's `next` links.
//
//   approval  the item of the Owner's list in
//             docs/seo/decision-log/2026-11-04-helpful-content-standard.md that
//             approved the retirement: 'item 4' (the off-purpose pages named
//             there) or 'item 9' (every other retire verdict of the audit).
//   decision  the decision log of the batch that retired the page.
//   next      optional: where the reader goes instead, the authority's own
//             pages, read on the date in the comment beside them.
//
// Retire a page by adding its entry and deleting the page, its data and every
// link to it in the same commit: test/unit/seo-retired-pages.test.ts fails
// while anything is left.
const TOOLS_RETIRE_DECISION = 'docs/seo/decision-log/2026-11-05-helpful-content-tools-retire.md'
const TEMPLATE_NOINDEX_RETIRE_DECISION = 'docs/seo/decision-log/2026-11-05-helpful-content-template-noindex-retire.md'
const HEALTH_BATCH_5_DECISION = 'docs/seo/decision-log/2026-11-05-helpful-content-health-batch-5.md'
const GAP_TEMPLATES_DECISION = 'docs/seo/decision-log/2026-11-25-gap-templates.md'
const NATIONAL_INSURANCE_FORMS_DECISION = 'docs/seo/decision-log/2026-11-06-helpful-content-national-insurance-forms.md'
// The owner's decisions of 26 November 2026 (SEO and helpful content sweep).
// Approves retirements, noindexes and the re-indexed switching pages that the
// 4 Nov audit's verdicts did not cover, or that the owner named himself.
export const OWNER_SWEEP_APPROVAL = 'owner 2026-11-26'
const OWNER_SWEEP_DECISION = 'docs/seo/decision-log/2026-11-26-seo-geo-helpful-content-sweep.md'

// Every `next` link below was read on 2026-11-05.
const FIREARMS_LICENSE_SERVICE = {
  label: 'בקשת רישיון לכלי ירייה פרטי, האגף לרישוי כלי ירייה',
  href: 'https://www.gov.il/he/service/issue_firearms_license_to_a_private_individual',
}
const FIREARMS_LICENSE_CRITERIA = {
  label: 'תבחינים למתן רישיון להחזקת כלי ירייה פרטי, האגף לרישוי כלי ירייה',
  href: 'https://www.gov.il/he/departments/policies/firearm_licensing_criteria',
}

export const RETIRED_MARKETING_PAGES = freezeRetiredPages({
  '/tools/net-salary-calculator': {
    approval: 'item 4',
    decision: TOOLS_RETIRE_DECISION,
    next: [
      { label: 'מחשבון לחישוב המס, רשות המסים', href: 'https://secapp.taxes.gov.il/srsimulatorNZ/#/simulatorMasHachnasah' },
      { label: 'חוברות ניכויים חודשיות, רשות המסים', href: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet' },
      { label: 'דמי ביטוח לעובדים שכירים, ביטוח לאומי', href: 'https://www.btl.gov.il/Insurance/Rates/Pages/%D7%9C%D7%A2%D7%95%D7%91%D7%93%D7%99%D7%9D%20%D7%A9%D7%9B%D7%99%D7%A8%D7%99%D7%9D.aspx' },
    ],
  },
  '/tools/recreation-pay-calculator': {
    approval: 'item 4',
    decision: TOOLS_RETIRE_DECISION,
    next: [
      { label: 'קצובת הבראה (דמי הבראה), משרד העבודה', href: 'https://www.gov.il/he/pages/convalescence-pay' },
    ],
  },
  '/tools/unemployment-calculator': {
    approval: 'item 4',
    decision: TOOLS_RETIRE_DECISION,
    next: [
      { label: 'חישוב סכום דמי אבטלה, ביטוח לאומי', href: 'https://www.btl.gov.il/Simulators/Pages/AvtalaCalcNew.aspx' },
      { label: 'סכום דמי האבטלה, ביטוח לאומי', href: 'https://www.btl.gov.il/benefits/Unemployment/Pages/sum.aspx' },
    ],
  },
  '/tools/reserve-duty-calculator': {
    approval: 'item 4',
    decision: TOOLS_RETIRE_DECISION,
    next: [
      { label: 'חישוב סכום תגמולי מילואים, ביטוח לאומי', href: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/Calculator.aspx' },
      { label: 'סכום תגמולי המילואים, ביטוח לאומי', href: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/%D7%A9%D7%99%D7%A2%D7%95%D7%A8%D7%99%20%D7%94%D7%A7%D7%A6%D7%91%D7%94.aspx' },
    ],
  },
  '/tools/firearms-eligibility-checker': {
    approval: 'item 4',
    decision: TOOLS_RETIRE_DECISION,
    next: [FIREARMS_LICENSE_CRITERIA, FIREARMS_LICENSE_SERVICE],
  },
  '/tools/firearms-documents-checklist': {
    approval: 'item 4',
    decision: TOOLS_RETIRE_DECISION,
    next: [FIREARMS_LICENSE_SERVICE, FIREARMS_LICENSE_CRITERIA],
  },
  '/blog/firearms-license-form': {
    approval: 'item 4',
    decision: TOOLS_RETIRE_DECISION,
    next: [FIREARMS_LICENSE_SERVICE, FIREARMS_LICENSE_CRITERIA],
  },
  '/templates/firearms-license-application-form-template': {
    approval: 'item 4',
    decision: TOOLS_RETIRE_DECISION,
    next: [FIREARMS_LICENSE_SERVICE, FIREARMS_LICENSE_CRITERIA],
  },
  // 2026-11-05, template series batch 3a: templates for a job no Formy reader
  // has (a bank's own service, a practice with no Israeli counterpart, a
  // feature of the upstream product).
  '/templates/alumni-chapter-registration-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/alumni-research-collaboration-proposal-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/atm-card-activation-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/checkbook-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/clan-or-guild-membership-application-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/credit-card-application-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/debit-card-replacement-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/early-access-multi-select-controls-sign-up-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/early-access-sign-up-multi-select-controls-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/foreign-currency-exchange-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/gaming-community-forum-registration-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/mobile-banking-enrollment-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/new-account-application-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/overdraft-protection-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/planned-giving-interest-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  '/templates/wire-transfer-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  // 2026-11-05, YMYL batch 5 (health).
  '/templates/health-and-wellness-program-enrollment-template': {
    approval: 'item 9',
    decision: HEALTH_BATCH_5_DECISION,
    next: [
      { label: 'טופס הצהרת בריאות לחוגים, לקייטנות ולאירועים', href: '/templates/health-declaration-form-template' },
      { label: 'טפסים לחדר כושר, לסטודיו ולמאמנים אישיים', href: '/solutions/fitness-forms' },
    ],
  },
  '/templates/medical-release-authorization-form-template': {
    approval: 'item 9',
    decision: HEALTH_BATCH_5_DECISION,
    next: [
      { label: 'חוק זכויות החולה, התשנ"ו-1996: סודיות רפואית ומסירת מידע רפואי (סעיפים 19 ו-20), נבו', href: 'https://www.nevo.co.il/law_html/law00/71833.htm' },
    ],
  },
  // 2026-11-06, YMYL batch A4 (National Insurance forms). The three National
  // Insurance pages were read on 2026-11-06. The link to the form 1500 guide
  // left on 2026-11-26, with the guide's noindex pending a professional review.
  '/blog/unemployment-benefits-form-guide': {
    approval: 'item 9',
    decision: NATIONAL_INSURANCE_FORMS_DECISION,
    next: [
      { label: 'איך מגישים תביעה לדמי אבטלה, ביטוח לאומי', href: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx' },
      { label: 'תנאי הזכאות לדמי אבטלה, ביטוח לאומי', href: 'https://www.btl.gov.il/benefits/Unemployment/Pages/zakaut.aspx' },
      { label: 'סכום דמי האבטלה, ביטוח לאומי', href: 'https://www.btl.gov.il/benefits/Unemployment/Pages/sum.aspx' },
    ],
  },
  // 2026-11-26, the owner's SEO decisions (DECISIONS.md, "SEO"): templates
  // translated from OpnForm's library for a US-only job with no Formy page
  // that does it (SEO report P0-1). The two redirects that pointed at the
  // petition and the testimonial template retire with them.
  '/templates/alumni-job-posting-submission-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/alumni-testimonial-submission-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/alumni-photo-and-story-submission-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/alumni-career-development-survey-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/alumni-awards-nomination-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/alumni-feedback-and-suggestions-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/alumni-mentorship-program-application-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/alumni-transcript-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/alumni-travel-interest-survey-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/mortgage-pre-approval-application-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/political-petition-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/environmental-petition-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/templates/garbage-collection-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
})

export const RETIRED_MARKETING_PATHS = Object.freeze(Object.keys(RETIRED_MARKETING_PAGES))

export const retiredMarketingPage = (path) => {
  const normalizedPath = normalizePath(path)
  return Object.hasOwn(RETIRED_MARKETING_PAGES, normalizedPath) ? RETIRED_MARKETING_PAGES[normalizedPath] : null
}

const freezeNoindexedTemplates = (templates) => Object.freeze(Object.fromEntries(
  Object.entries(templates).map(([slug, { approval, decision }]) => [slug, Object.freeze({ approval, decision })]),
))

// Template pages that stay live for whoever reaches them, through a link, a
// card or a bookmark, but leave the index: the audit's noindex verdict on a
// single template (docs/seo/audits/2026-11-helpful-content/). Keyed by the
// template's slug:
//
//   approval  the item of the Owner's list in
//             docs/seo/decision-log/2026-11-04-helpful-content-standard.md that
//             approved it: 'item 9' (every noindex verdict of the audit) or
//             'item 11' (a new template that ships in the gallery but out of
//             the index, 2026-11-25).
//   decision  the decision log of the batch that noindexed the page; it names
//             the page's path.
//
// lib/templates/template-page-robots.js gives the page "noindex, follow" in
// its meta robots and its X-Robots-Tag header. A template page is rendered per
// request, never from a shared cache, so it needs no route rule. The paths are
// derived into SITEMAP_EXCLUDE_PATTERNS, so they leave the XML sitemap, the
// HTML sitemap, llms.txt and every list that shows only indexable pages. A
// link to one may stay, since the page is "follow".
// test/unit/seo-noindexed-templates.test.ts holds every entry to a noindex
// verdict of the audit, and every template whose noindex verdict the audit
// marks done to an entry here.
//
// A page that should go entirely is retired (RETIRED_MARKETING_PAGES) or
// merged into another (LEGACY_MARKETING_REDIRECTS), never listed here.
export const NOINDEXED_TEMPLATES = freezeNoindexedTemplates({
  'account-statement-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'business-partnership-proposal-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'charity-auction-item-donation-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  // A treatment-consent form: clinic-intake-boundaries.mdx keeps those out of search.
  'cosmetic-treatment-health-declaration-form-template': { approval: 'item 11', decision: GAP_TEMPLATES_DECISION },
  'film-or-movie-screening-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'game-beta-tester-application-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'game-development-workshop-registration-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'game-merchandise-purchase-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'game-partner-inquiry-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'gaming-preferences-and-suggestions-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'internal-announcement-submission-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'library-book-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'medical-history-questionnaire-template': { approval: 'item 9', decision: HEALTH_BATCH_5_DECISION },
  'performer-audition-registration-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'player-feedback-and-bug-report-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  'prescription-refill-request-form-template': { approval: 'item 9', decision: HEALTH_BATCH_5_DECISION },
  // "טופס יצירת קשר" belongs to the client inquiry template, which the old
  // /templates/contact-form-template already redirects to.
  'simple-contact-form-template': { approval: 'item 11', decision: GAP_TEMPLATES_DECISION },
  'telehealth-consultation-request-form-template': { approval: 'item 9', decision: HEALTH_BATCH_5_DECISION },
  'venue-rental-request-form-template': { approval: 'item 9', decision: TEMPLATE_NOINDEX_RETIRE_DECISION },
  // 2026-11-26, the owner's SEO decisions (DECISIONS.md, "SEO"): every
  // template still carrying the skeleton translated from OpnForm's library
  // (SEO report P0-1). Each comes back only after a v2 rewrite with an
  // Israeli job and first-hand detail.
  'affiliate-program-application-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'artist-booking-inquiry-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'beneficiary-assistance-application-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'bill-payment-authorization-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'business-credit-application-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'client-inquiry-service-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'clothing-and-goods-donation-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'contract-proposal-submission-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'customer-complaint-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'customer-information-update-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'customer-support-and-inquiry-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'cybersecurity-incident-report-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'donation-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'donor-feedback-and-satisfaction-survey-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'employee-exit-interview-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'equipment-maintenance-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'event-sponsorship-proposal-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'event-ticket-purchase-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'expense-reimbursement-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'graduation-rsvp-guest-registration-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'grant-application-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'hardware-or-software-purchase-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'it-helpdesk-ticket-submission-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'leave-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'loan-application-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'loyalty-program-enrollment-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'membership-registration-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'network-access-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'newsletter-subscription-and-updates-preferences-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'product-inquiry-and-quote-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'product-warranty-registration-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'scholarship-application-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'student-absence-reporting-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'student-enrollment-application-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'subscription-cancellation-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'teacher-professional-development-workshop-registration-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'training-and-development-needs-assessment-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'transaction-dispute-resolution-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'travel-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'tutoring-request-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'volunteer-hours-tracking-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  'workplace-incident-report-form-template': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
})

export const NOINDEXED_TEMPLATE_SLUGS = Object.freeze(Object.keys(NOINDEXED_TEMPLATES))

export const NOINDEXED_TEMPLATE_PATHS = Object.freeze(NOINDEXED_TEMPLATE_SLUGS.map((slug) => `/templates/${slug}`))

export const isNoindexedTemplateSlug = (slug) => {
  return typeof slug === 'string' && Object.hasOwn(NOINDEXED_TEMPLATES, slug)
}

// The same for a marketing page that is not a template, such as a solution
// page: it stays live for whoever reaches it, through a card or a link, but
// leaves the index. Keyed by path, with the approval and decision of
// NOINDEXED_TEMPLATES, where approval is either an item of the Owner's list
// ('item 9') or 'host verdict 1': a /compare page rewritten as a switching
// page on Formy's facts (`comparisonSwitchPages` in
// data/seo/comparison-pages.js). Unlike a template page it may be served from
// a shared SWR cache, so each path has a route rule in
// nuxt.config.ts that keeps the family's swr and adds "X-Robots-Tag: noindex,
// follow"; the page adds the same meta robots (isNoindexedMarketingPath). The
// paths join NOINDEX_ROUTE_RULE_PATTERNS and SITEMAP_EXCLUDE_PATTERNS, and the
// page keeps the shared footer (routeRendersSharedSiteFooter) and the 301 that
// strips a ref or a trailing slash (lib/seo/internal-ref.js).
// test/unit/seo-noindexed-marketing-pages.test.ts holds every entry to its
// approval: a noindex verdict of the audit, or a switching page.
const COMPARE_SWITCHING_PAGES_DECISION = 'docs/seo/decision-log/2026-11-18-compare-h1b-switching-pages.md'

export const NOINDEXED_MARKETING_PAGES = freezeNoindexedTemplates({
  // Still linked from its card on /solutions, as the verdict asks.
  '/solutions/forms-for-clinics': { approval: 'item 9', decision: HEALTH_BATCH_5_DECISION },
  // Switching pages, 2026-11-18: no list of comparisons links them. Typeform,
  // DocuSign, EasyDo, iForms and 2SIGN went back into the index on 26 Nov
  // 2026, and iSign on 28 Nov 2026 (owner's decisions; INDEXED_SWITCH_PAGE_SLUGS
  // in data/seo/comparison-pages.js).
  '/compare/microsoft-forms': { approval: 'host verdict 1', decision: COMPARE_SWITCHING_PAGES_DECISION },
  '/compare/surveymonkey': { approval: 'host verdict 1', decision: COMPARE_SWITCHING_PAGES_DECISION },
  '/compare/wix': { approval: 'host verdict 1', decision: COMPARE_SWITCHING_PAGES_DECISION },
  '/compare/fillout': { approval: 'host verdict 1', decision: COMPARE_SWITCHING_PAGES_DECISION },
  // Feature pages for something no account can do today; each says so and
  // stays linked from /features (helpful content verdicts, noindex).
  '/features/custom-domain': { approval: 'item 9', decision: OWNER_SWEEP_DECISION },
  '/features/payment-forms': { approval: 'item 9', decision: OWNER_SWEEP_DECISION },
  // Tax and National Insurance form guides, out of the index until a
  // qualified professional has reviewed them (owner's decision of 26 Nov
  // 2026). The form pages under /templates/form-* stay indexed.
  '/blog/form-100-explained': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/blog/form-101-explained': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/blog/form-106-explained': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/blog/form-116-explained': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/blog/form-119-explained': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/blog/form-161-explained': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/blog/form-1500-explained': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
  '/blog/form-1514-explained': { approval: OWNER_SWEEP_APPROVAL, decision: OWNER_SWEEP_DECISION },
})

export const NOINDEXED_MARKETING_PATHS = Object.freeze(Object.keys(NOINDEXED_MARKETING_PAGES))

export const isNoindexedMarketingPath = (path) => NOINDEXED_MARKETING_PATHS.includes(normalizePath(path))

export const NOINDEX_ROUTE_RULE_PATTERNS = [
  '/admin',
  '/admin/**',
  '/home',
  '/home-backup',
  '/trash',
  // Formy: auth-gated dashboard surfaces (pages/contacts.vue,
  // pages/bulk-send.vue, pages/plan-trial.vue). Nothing here renders for a
  // crawler, and because
  // @nuxtjs/sitemap auto-discovers static page routes they landed in the
  // sitemap without a lastmod, which the prod sitemap smoke rejects. Mirror
  // both entries in SITEMAP_EXCLUDE_PATTERNS — indexability-contract.test.ts
  // asserts every noindexed path is also sitemap-excluded.
  '/contacts',
  '/bulk-send',
  '/plan-trial',
  // The nonprofit / student discount request (pages/discount-request.vue), auth-gated.
  '/discount-request',
  // Document Studio (pages/studio.vue and pages/studio/**): an auth-gated
  // workspace tool. Mirrored in SITEMAP_EXCLUDE_PATTERNS, in the robots
  // disallow list below and in nuxt.config.ts.
  '/studio',
  '/studio/**',
  // "עין שנייה" proposal review (pages/review.vue and pages/review/**): an
  // auth-gated workspace tool over a customer's signed proposals. Mirrored in
  // SITEMAP_EXCLUDE_PATTERNS, in the robots disallow list below and in nuxt.config.ts.
  '/review',
  '/review/**',
  // Annual-report signing surfaces: representative pages are auth-gated, and
  // signer links carry private bearer credentials. Mirrored in sitemap,
  // robots and nuxt.config.ts route rules.
  '/annual-reports',
  '/annual-reports/**',
  '/annual-report/**',
  // The CashCow app's settings page (framed inside a store's admin) and its
  // store-link popup (pages/cashcow/*). Mirrored in SITEMAP_EXCLUDE_PATTERNS,
  // in the robots disallow list below and in nuxt.config.ts.
  '/cashcow/**',
  // Formy for Fireberry's link-approval popup (pages/fireberry/connect.vue)
  // and personal fill links (pages/r/[token].vue), which carry a bearer
  // token in the path. Mirrored in SITEMAP_EXCLUDE_PATTERNS, in the robots
  // disallow list below and in nuxt.config.ts.
  '/fireberry/**',
  '/r/**',
  // Employee onboarding (pages/employees.vue and pages/employees/**), an
  // auth-gated workspace tool, and the hire's personal portal links
  // (pages/k/[token].vue), which carry a bearer token in the path. Mirrored in
  // SITEMAP_EXCLUDE_PATTERNS, in the robots disallow list below and in
  // nuxt.config.ts.
  '/employees',
  '/employees/**',
  '/k/**',
  '/setup',
  '/login',
  '/register',
  '/password/**',
  // Formy: the post-sign-up phone step (pages/onboarding/phone.vue). Per
  // account, behind a session. Mirrored in SITEMAP_EXCLUDE_PATTERNS and in
  // nuxt.config.ts.
  '/onboarding/**',
  '/oauth/**',
  '/auth/**',
  '/email/verify/**',
  '/email/unsubscribe',
  '/email/preferences',
  '/email/resubscribe',
  '/pro-offer/**',
  '/signing/**',
  '/evidence/copies/**',
  '/redirect/**',
  '/subscriptions/**',
  // Formy: personal notification settings (pages/settings/notifications.vue).
  // Reachable without a session by signed link from an email footer, so it is
  // crawlable in principle and must not be — the page is about one named
  // address and is worthless to anyone else. Mirrored in
  // SITEMAP_EXCLUDE_PATTERNS and in nuxt.config.ts.
  '/settings/**',
  '/forms/create',
  '/forms/create/**',
  '/forms/*/edit',
  '/forms/*/show',
  '/forms/*/show/**',
  '/report-abuse',
  // Formy: dedicated "report offensive content" page linked from the public
  // form footer. Utility page — keep it out of the index and the sitemap. Mirror
  // this entry in SITEMAP_EXCLUDE_PATTERNS (indexability-contract.test.ts asserts every
  // noindexed path is also sitemap-excluded).
  '/report-content',
  // Public signature-evidence lookup: noindex,nofollow thin reference-checker
  // (pages/verify.vue). Keep out of the sitemap and mirrored in
  // SITEMAP_EXCLUDE_PATTERNS — indexability-contract.test.ts asserts every
  // noindexed path is also sitemap-excluded.
  '/verify',
  // Respondent landing for the "נוצר עם Formy" credit on public forms
  // (pages/made-with-formy.vue, lib/forms/made-with-formy.js). It is for the
  // visitor who followed a form's credit, not for search, and must not compete
  // with the home and solution pages; `follow` keeps its links to them.
  // Mirrored in SITEMAP_EXCLUDE_PATTERNS and in nuxt.config.ts.
  '/made-with-formy',
  // Retired application entry, not a public marketing consolidation. Its
  // destination, /forms/create, also remains outside the index and sitemap.
  '/welcome',
  // The licence notice and source offer (AGPL §5(d), §13) stay reachable from
  // the footer but out of the index. Mirrored in SITEMAP_EXCLUDE_PATTERNS and
  // in nuxt.config.ts.
  '/open-source',
  '/templates/my-templates',
  // Rows 8 + 44: empty and single-item `/templates/types/*` hubs with zero
  // measured demand. See PRUNED_TEMPLATE_TYPE_SLUGS above for the criteria and
  // the rollback. Mirrored in SITEMAP_EXCLUDE_PATTERNS and in nuxt.config.ts.
  ...PRUNED_TEMPLATE_TYPE_PATHS,
  // Thin industry hubs; see PRUNED_TEMPLATE_INDUSTRY_SLUGS. Mirrored in
  // SITEMAP_EXCLUDE_PATTERNS and in nuxt.config.ts.
  ...PRUNED_TEMPLATE_INDUSTRY_PATHS,
  // Marketing pages the audit took out of the index; see
  // NOINDEXED_MARKETING_PAGES. Mirrored in SITEMAP_EXCLUDE_PATTERNS and in
  // nuxt.config.ts.
  ...NOINDEXED_MARKETING_PATHS,
]

export const SITEMAP_EXCLUDE_PATTERNS = [
  '/admin',
  '/admin/**',
  '/forms/create',
  '/forms/create/**',
  '/forms/*/edit',
  '/forms/*/show',
  '/forms/*/show/**',
  '/home',
  '/home-backup',
  // Formy: mirror of the NOINDEX_ROUTE_RULE_PATTERNS entries above (every noindexed path
  // must also be sitemap-excluded). See the note there.
  '/contacts',
  '/bulk-send',
  '/plan-trial',
  // The nonprofit / student discount request (pages/discount-request.vue), auth-gated.
  '/discount-request',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entries (Document Studio).
  '/studio',
  '/studio/**',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entries (proposal review).
  '/review',
  '/review/**',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entries (annual-report signing).
  '/annual-reports',
  '/annual-reports/**',
  '/annual-report/**',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entry (the CashCow app pages).
  '/cashcow/**',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entries (the Fireberry popup and personal fill links).
  '/fireberry/**',
  '/r/**',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entries (employee onboarding and its portal links).
  '/employees',
  '/employees/**',
  '/k/**',
  '/login',
  '/oauth/**',
  '/auth/**',
  '/email/verify/**',
  '/email/unsubscribe',
  '/email/preferences',
  '/email/resubscribe',
  '/pro-offer/**',
  '/signing/**',
  '/evidence/copies/**',
  '/password/**',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entry (the phone step).
  '/onboarding/**',
  '/redirect/**',
  '/register',
  '/report-abuse',
  // Formy: mirror of the NOINDEX_ROUTE_RULE_PATTERNS entry above (every noindexed path
  // must also be sitemap-excluded). See the note there.
  '/report-content',
  '/setup',
  '/subscriptions/**',
  '/settings/**',
  '/verify',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entry (respondent landing page).
  '/made-with-formy',
  // Formy: the retired onboarding launchpad (pages/welcome.vue), now a 301 to
  // /forms/create. Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entry (every noindexed path
  // must also be sitemap-excluded).
  '/welcome',
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entry (licence notice).
  '/open-source',
  '/templates/my-templates',
  '/trash',
  // Rows 8 + 44: mirror of the NOINDEX_ROUTE_RULE_PATTERNS group above. See
  // PRUNED_TEMPLATE_TYPE_SLUGS.
  ...PRUNED_TEMPLATE_TYPE_PATHS,
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entry. See
  // PRUNED_TEMPLATE_INDUSTRY_SLUGS.
  ...PRUNED_TEMPLATE_INDUSTRY_PATHS,
  // Mirror of the NOINDEX_ROUTE_RULE_PATTERNS entry. See
  // NOINDEXED_MARKETING_PAGES.
  ...NOINDEXED_MARKETING_PATHS,
  // Template pages kept live but out of the index. The page sends its own
  // "noindex, follow", so there is no route rule to mirror. See
  // NOINDEXED_TEMPLATES.
  ...NOINDEXED_TEMPLATE_PATHS,
  // Permanent redirect sources. Excluded from the sitemap because a 301 does
  // not belong in it, but deliberately NOT noindexed — see the note on
  // LEGACY_MARKETING_REDIRECTS above.
  ...REDIRECTED_MARKETING_PATHS,
  ...RETIRED_MARKETING_PATHS,
]

// These public entry pages must be crawlable so search engines can read noindex.
// Their private descendants and the other application routes stay blocked.
export const CRAWLABLE_NOINDEX_ENTRY_ROBOTS = Object.freeze({
  '/register': 'noindex, follow',
  '/login': 'noindex, follow',
  '/report-abuse': 'noindex, nofollow',
  '/report-content': 'noindex, nofollow',
  '/forms/create/guest': 'noindex, nofollow',
})

export const PRODUCTION_ROBOTS_ALLOW_PATHS = [
  '/',
  ...Object.keys(CRAWLABLE_NOINDEX_ENTRY_ROBOTS)
    .flatMap(path => [`${path}$`, `${path}?`, `${path}/$`, `${path}/?`]),
]

// Robots matching is prefix-based, so a bare /forms/create also blocks public
// slugs such as /forms/create-my-survey. Cover the route, query and subtree only.
export const PRODUCTION_ROBOTS_DISALLOW_PATHS = [
  '/admin',
  '/home',
  '/home-backup',
  '/trash',
  '/contacts',
  '/bulk-send',
  '/plan-trial',
  // The nonprofit / student discount request (pages/discount-request.vue), auth-gated.
  '/discount-request',
  // Document Studio, auth-gated.
  '/studio',
  // Proposal review, auth-gated.
  '/review',
  '/annual-reports',
  '/annual-report',
  // The CashCow app pages: one store's settings and a store-link popup.
  '/cashcow',
  // The Fireberry link-approval popup, and personal fill links. "/r/" keeps
  // its slash: robots rules are prefixes, and a bare "/r" would block every
  // route that starts with the letter.
  '/fireberry',
  '/r/',
  // Employee onboarding, auth-gated, and the hire's portal links ("/k/" keeps
  // its slash for the same reason as "/r/").
  '/employees',
  '/k/',
  '/setup',
  '/login',
  '/register',
  '/password',
  '/oauth',
  '/auth',
  '/email/verify',
  '/email/unsubscribe',
  '/email/preferences',
  '/email/resubscribe',
  '/pro-offer',
  '/signing',
  '/redirect',
  '/subscriptions',
  '/forms/create',
  '/forms/*/edit',
  '/forms/*/show',
  '/report-abuse',
  '/report-content',
  '/verify',
  '/welcome',
  '/templates/my-templates',
].flatMap((path) => [`${path}$`, `${path}?`, `${path}/`])

// What AI-training crawlers may read. This line is the whole switch; the
// evidence and the three options are in
// docs/seo/decision-log/2026-10-16-ai-training-crawler-policy.md.
//
//   'blocked'   The 2026-09-15 policy. The four LEGACY_BLOCKED_TRAINING_CRAWLERS
//               get `Disallow: /`; every other training token follows
//               `User-agent: *`, respondent forms included.
//   'marketing' Every AI_TRAINING_CRAWLERS token may read Formy's own public
//               marketing pages (the sitemap contract below) and nothing else:
//               no respondent form, application route, API or upload path.
//   'public'    No training group: training tokens follow `User-agent: *`,
//               respondent forms included.
//
// None of the three touches the `User-agent: *` group, which is what Googlebot,
// Bingbot and the search and retrieval agents follow.
export const AI_TRAINING_CRAWLER_POLICIES = Object.freeze(['blocked', 'marketing', 'public'])
export const AI_TRAINING_CRAWLER_POLICY = 'marketing'

// The tokens the 2026-09-15 policy refused outright ('blocked').
export const LEGACY_BLOCKED_TRAINING_CRAWLERS = Object.freeze([
  'GPTBot',
  'ClaudeBot',
  'CCBot',
  'anthropic-ai',
])

// robots.txt tokens that their vendors document as deciding whether crawled
// pages may be used to train AI models. Search, retrieval and user-initiated
// agents are deliberately absent, so they keep following `User-agent: *`:
// OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot,
// Perplexity-User, Googlebot, Applebot, Bingbot, Meta-WebIndexer,
// Meta-ExternalFetcher, Amzn-SearchBot and Amzn-User among them.
export const AI_TRAINING_CRAWLERS = Object.freeze([
  // OpenAI. Training only; ChatGPT search reads OAI-SearchBot.
  'GPTBot',
  // Anthropic. Training only; Claude's search and fetches are Claude-SearchBot
  // and Claude-User.
  'ClaudeBot',
  // Anthropic's earlier training token, no longer documented. Kept so a crawler
  // still reading it gets the same answer as ClaudeBot.
  'anthropic-ai',
  // Common Crawl, the open archive most model builders train on.
  'CCBot',
  // Gemini training, and grounding in the Gemini apps and Vertex AI. Google
  // documents that it does not affect inclusion or ranking in Google Search.
  'Google-Extended',
  // Apple's foundation models. Applebot's search crawling is unaffected.
  'Applebot-Extended',
  // Meta's crawler for training foundation models. Meta AI's search crawler is
  // Meta-WebIndexer.
  'Meta-ExternalAgent',
  // Amazon's general crawler, which "may be used to train Amazon AI models".
  // Alexa's search and live answers are Amzn-SearchBot and Amzn-User.
  'Amazonbot',
  // Mistral's training crawler. Its search and fetches are MistralAI-Index
  // and MistralAI-User.
  'MistralAI-Training',
  // The Allen Institute's crawler, used to train its open language models.
  'AI2Bot',
  // ByteDance's crawler. ByteDance publishes no documentation for it; it is
  // listed so the policy states the same answer to it.
  'Bytespider',
])

// Machine-readable entry points a training crawler may read besides pages.
// Add /llms-full.txt here if it ships.
export const AI_TRAINING_MACHINE_READABLE_PATHS = Object.freeze([
  '/llms.txt',
  '/sitemap.xml',
])

export const PRODUCTION_INDEX_HOSTS = [
  'formy.co.il',
  'www.formy.co.il',
]

export const NON_PRODUCTION_INDEX_HOST_SUFFIXES = [
  '.amplifyapp.com',
  '.netlify.app',
  '.pages.dev',
  '.vercel.app',
  '.localhost',
  '.local',
  '.test',
  '.invalid',
  '.internal',
]

export const NON_PRODUCTION_INDEX_HOSTS = [
  'localhost',
  '127.0.0.1',
  '::1',
]

export const INDEXABILITY_NEGATIVE_CONTROL_PATHS = [
  ...Object.keys(CRAWLABLE_NOINDEX_ENTRY_ROBOTS),
  '/forms/create',
  '/templates/my-templates',
  '/auth/__audit__/callback',
  '/email/verify/__audit__',
  '/pro-offer/__audit__',
  '/signing/__audit__',
  '/templates/types/quiz_forms',
  '/templates/__missing-template__',
  '/templates/types/__missing-type__',
  '/templates/industries/__missing-industry__',
  '/integrations/__missing-integration__',
]

export const normalizePath = (value) => {
  const raw = String(value || '/').split(/[?#]/)[0].trim()
  if (!raw || raw === '/') return '/'
  return (raw.startsWith('/') ? raw : `/${raw}`).replace(/\/+$/, '') || '/'
}

export function getCrawlableNoindexRobots(path) {
  return CRAWLABLE_NOINDEX_ENTRY_ROBOTS[normalizePath(path)] || null
}

export const normalizeOrigin = (value) => {
  try {
    const url = new URL(String(value || '').trim())
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.origin : ''
  } catch {
    return ''
  }
}

export const normalizeIndexHost = (host) => {
  const raw = String(host || '').split(',')[0].trim()
  if (!raw) return ''

  try {
    const bareIpv6 = /^[\da-f:.]+$/i.test(raw) && raw.split(':').length > 2
    const url = new URL(
      /^https?:\/\//i.test(raw) ? raw : `https://${bareIpv6 ? `[${raw}]` : raw.replace(/^\/\//, '')}`,
    )
    return url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  } catch {
    return ''
  }
}

export const isProductionIndexHost = (host) => {
  return PRODUCTION_INDEX_HOSTS.includes(normalizeIndexHost(host))
}

export const isKnownNonProductionIndexHost = (host) => {
  const normalizedHost = normalizeIndexHost(host)
  if (!normalizedHost) return false
  const mappedIpv4 = normalizedHost.match(/^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/i)
  if (mappedIpv4) {
    const high = Number.parseInt(mappedIpv4[1], 16)
    const low = Number.parseInt(mappedIpv4[2], 16)
    return isKnownNonProductionIndexHost(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`)
  }

  return NON_PRODUCTION_INDEX_HOSTS.includes(normalizedHost) ||
    NON_PRODUCTION_INDEX_HOST_SUFFIXES.some((suffix) => normalizedHost.endsWith(suffix)) ||
    (normalizedHost.endsWith('.formy.co.il')
      && /^(?:dev|development|staging|stage|preview|test|testing|local|qa|sandbox)(?:[.-]|$)/.test(normalizedHost)) ||
    /^(?:0|10|127)\./.test(normalizedHost) ||
    /^192\.168\./.test(normalizedHost) ||
    /^169\.254\./.test(normalizedHost) ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(normalizedHost) ||
    /^(?:fc|fd)[\da-f]{2}:|^fe[89ab][\da-f]:/i.test(normalizedHost)
}

export const shouldIndexDeployment = ({ env: _env = 'local', host = '', appUrl = '' } = {}) => {
  const requestHost = normalizeIndexHost(host)

  if (requestHost) {
    if (isProductionIndexHost(requestHost)) return true
    if (isKnownNonProductionIndexHost(requestHost)) return false
  }

  return isProductionIndexHost(appUrl)
}

export const shouldDeferToFormIndexing = ({ env = 'local', host = '', appUrl = '' } = {}) => {
  const origin = normalizeOrigin(appUrl)
  return Boolean(origin)
    && !isKnownNonProductionIndexHost(origin)
    && !isKnownNonProductionIndexHost(host)
    && (env === 'production' || isProductionIndexHost(origin))
}

export const getRobotsTxtEnv = (deployment = {}) => {
  return shouldIndexDeployment({ ...deployment, host: '' }) && shouldIndexDeployment(deployment)
    ? 'production' : 'local'
}

const escapeRegExp = (value) => value.replace(/[.+?^${}()|[\]\\]/g, '\\$&')

export const pathMatchesPattern = (path, pattern, { exact = true } = {}) => {
  const normalizedPath = normalizePath(path)
  const normalizedPattern = normalizePath(pattern)
  const matchesSubtree = normalizedPattern.endsWith('/**')
  const source = escapeRegExp(matchesSubtree ? normalizedPattern.slice(0, -3) : normalizedPattern)
    .replace(/\*\*/g, '___DOUBLE_STAR___')
    .replace(/\*/g, '[^/]+')
    .replace(/___DOUBLE_STAR___/g, '.*')
  return new RegExp(`^${source}${matchesSubtree ? '(?:/.*)?' : ''}${exact ? '$' : ''}`).test(normalizedPath)
}

export const pathIsInSitemapExclude = (path) => {
  return SITEMAP_EXCLUDE_PATTERNS.some((pattern) => pathMatchesPattern(path, pattern))
}

// True for the public marketing surfaces Google is allowed to index — the
// static marketing routes plus the indexable dynamic families, minus anything
// the sitemap deliberately excludes (auth, app, noindexed and 301'd routes).
//
// Shared by `layouts/default.vue` (which mounts the site-wide footer) and
// `components/global/Navbar.vue` (which renders the mobile primary-link row) so
// the site chrome and the sitemap cannot drift apart. Depends only on the path,
// so it evaluates identically on the server and during hydration.
export const pathIsIndexableMarketingRoute = (path) => {
  const normalizedPath = normalizePath(path).replace(/(.)\/+$/, '$1')
  if (pathIsInSitemapExclude(normalizedPath)) return false

  return [...INDEXABLE_STATIC_MARKETING_PATHS, ...INDEXABLE_DYNAMIC_ROUTE_FAMILIES]
    .some((pattern) => pathMatchesPattern(normalizedPath, pattern))
}

export const routeRendersSharedSiteFooter = ({ path = '', name = '' } = {}) => {
  if (ROUTE_NAMES_WITH_OWN_FOOTER.includes(String(name || ''))) return false
  if (NOINDEX_MARKETING_PATHS_WITH_FOOTER.includes(normalizePath(path).replace(/(.)\/+$/, '$1'))) return true
  if (isNoindexedMarketingPath(path)) return true
  return pathIsIndexableMarketingRoute(path)
}

export const pathMatchesRobotsRule = (path, pattern) => {
  const rawPath = String(path || '/').split('#')[0]
  const rule = String(pattern || '').trim()
  if (!rule) return false
  const exact = rule.endsWith('$')
  const source = escapeRegExp(exact ? rule.slice(0, -1) : rule).replace(/\*/g, '.*')
  return new RegExp(`^${source}${exact ? '$' : ''}`).test(rawPath.startsWith('/') ? rawPath : `/${rawPath}`)
}

function longestRobotsMatch(path, patterns) {
  return patterns.reduce((longest, pattern) => {
    const rule = String(pattern || '').trim().replace(/\*+$/, '')
    return pathMatchesRobotsRule(path, rule) ? Math.max(longest, rule.length) : longest
  }, -1)
}

export function pathIsDisallowedByRobotsRules(path, { allow = [], disallow = [] } = {}) {
  return longestRobotsMatch(path, disallow) > longestRobotsMatch(path, allow)
}

export const pathIsDisallowedByProductionRobots = (path) => {
  return pathIsDisallowedByRobotsRules(path, {
    allow: PRODUCTION_ROBOTS_ALLOW_PATHS,
    disallow: PRODUCTION_ROBOTS_DISALLOW_PATHS,
  })
}

export const withLastmod = (entries, lastmod) => entries.map((entry) => ({ ...entry, lastmod }))

const robotsFamilyPrefix = (family) => family.replace(/\*+$/, '')

// Formy's own public marketing pages, taken from the sitemap contract: a page
// that joins the sitemap joins this list. Static pages are allowed exactly, and
// dynamic families by their prefix (`/blog/*` becomes `Allow: /blog/`).
export const AI_TRAINING_ALLOW_PATHS = (() => {
  const prefixes = [...new Set(INDEXABLE_DYNAMIC_ROUTE_FAMILIES.map(robotsFamilyPrefix))]
  const outermost = prefixes.filter(prefix => !prefixes.some(other => other !== prefix && prefix.startsWith(other)))
  const exact = [...INDEXABLE_STATIC_MARKETING_PATHS, ...AI_TRAINING_MACHINE_READABLE_PATHS]
    .filter(path => !outermost.some(prefix => path.startsWith(prefix)))
    .map(path => `${path}$`)
  return Object.freeze([...exact, ...outermost])
})()

// The application exclusions that fall inside an allowed marketing prefix
// (today /templates/my-templates), so the training group never opens a route
// the shared group blocks. A crawler that takes the first matching rule
// instead of the longest one reads these before the Allow lines.
export const AI_TRAINING_DISALLOW_PATHS = Object.freeze(PRODUCTION_ROBOTS_DISALLOW_PATHS.filter((rule) => {
  const literal = rule.replace(/[*$].*$/, '')
  return AI_TRAINING_ALLOW_PATHS.some(allow => allow.endsWith('$')
    ? pathMatchesRobotsRule(allow.slice(0, -1), rule)
    : literal.startsWith(allow) || allow.startsWith(literal))
}))

const trainingCrawlerLines = ({ policy, firstParty }) => {
  if (policy === 'public') {
    return ['# Search, retrieval and AI-training crawlers inherit the shared path restrictions above.', '']
  }

  if (policy === 'marketing') {
    return [
      '# Search and retrieval crawlers inherit the shared path restrictions above.',
      ...(firstParty
        ? ['# AI-training crawlers may read Formy\'s public marketing pages only:', '# no respondent forms, application routes, API or uploads.']
        : ['# AI-training crawlers may not read respondent forms or application routes.']),
      ...AI_TRAINING_CRAWLERS.map(userAgent => `User-agent: ${userAgent}`),
      ...(firstParty
        ? [
          ...AI_TRAINING_DISALLOW_PATHS.map(path => `Disallow: ${path}`),
          ...AI_TRAINING_ALLOW_PATHS.map(path => `Allow: ${path}`),
        ]
        : []),
      'Disallow: /',
      '',
    ]
  }

  return [
    '# Search and retrieval crawlers inherit the shared path restrictions above.',
    '# Keep the existing training and corpus crawler opt-outs.',
    ...LEGACY_BLOCKED_TRAINING_CRAWLERS.flatMap(userAgent => [`User-agent: ${userAgent}`, 'Disallow: /', '']),
  ]
}

export const buildRobotsTxt = ({
  env = 'local',
  origin = '',
  formsOnly = false,
  allowEntryCrawling = true,
  trainingPolicy = AI_TRAINING_CRAWLER_POLICY,
} = {}) => {
  const normalizedOrigin = normalizeOrigin(origin)
  const sitemapLines = normalizedOrigin && !formsOnly ? [`Sitemap: ${normalizedOrigin}/sitemap.xml`] : []

  if (env !== 'production' && !formsOnly) {
    return [
      'User-agent: *',
      'Disallow: /',
      ...sitemapLines,
      '',
    ].join('\n')
  }

  const lines = [
    'User-agent: *',
    ...(formsOnly
      ? ['# Self-hosted respondents control indexing; marketing and application pages stay blocked.', 'Disallow: /']
      : [
        '# Public marketing pages and consented respondent forms may be indexed.',
        ...(allowEntryCrawling ? ['# Exact entry-page exceptions allow crawlers to read their noindex directives.'] : []),
        '# Other application routes remain blocked from crawling.',
      ]),
    ...PRODUCTION_ROBOTS_DISALLOW_PATHS.map((path) => `Disallow: ${path}`),
    ...(formsOnly
      ? ['/forms/', '/_nuxt/', '/_fonts/', '/_font-proxy/', '/fonts/', '/img/', '/icons/', '/widgets/'].map(path => `Allow: ${path}`)
      : (allowEntryCrawling ? PRODUCTION_ROBOTS_ALLOW_PATHS : ['/']).map(path => `Allow: ${path}`)),
    '',
    // Formy's marketing pages live only on the first-party host. A customer's
    // domain and a self-hosted forms deployment serve respondent forms alone.
    ...trainingCrawlerLines({
      policy: AI_TRAINING_CRAWLER_POLICIES.includes(trainingPolicy) ? trainingPolicy : 'blocked',
      firstParty: !formsOnly && allowEntryCrawling,
    }),
  ]

  lines.push(...sitemapLines, '')
  return lines.join('\n')
}