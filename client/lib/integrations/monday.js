/**
 * Facts the monday.com guide, its tests and any page that links into it share.
 *
 * Formy has no native monday.com connector or marketplace app. The supported
 * route is Formy's Make card → a Make Custom webhook → monday.com
 * "Create an Item", started from the blueprint served below.
 */

export const MONDAY_GUIDE_SLUG = 'how-to-connect-your-form-with-monday'
export const MONDAY_GUIDE_PATH = `/integrations/${MONDAY_GUIDE_SLUG}`

// A committed static file, so the download works without JavaScript and is
// present in the server-rendered HTML.
export const MONDAY_BLUEPRINT_FILE_NAME = 'formy-to-monday.blueprint.json'
export const MONDAY_BLUEPRINT_PATH = `/files/${MONDAY_BLUEPRINT_FILE_NAME}`
// Shown on the download tile; the blueprint test keeps it true to the file.
export const MONDAY_BLUEPRINT_SIZE_LABEL = '2KB'

// Formy is a monday.com Authorized Partner (PartnerStack). The link is an
// affiliate link, so every placement carries `rel="sponsored"` and the
// disclosure directly beside it. Refer to the brand by name only: no logo.
export const MONDAY_REFERRAL_URL = 'https://try.monday.com/j6s45bdg8eik'
export const MONDAY_REFERRAL_REL = 'sponsored noopener'
export const MONDAY_REFERRAL_DISCLOSURE = 'גילוי נאות: Formy היא שותפה של monday.com ועשויה לקבל עמלה על הרשמה דרך הקישור.'

// `pdf.download_url_ttl_seconds` (api/config/pdf.php) defaults to seven days
// and production does not override it. The webhook's `pdf_url` is a signed
// link that stops opening after that.
export const PDF_LINK_LIFETIME_DAYS = 7
