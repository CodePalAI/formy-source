import { orderGalleryTemplates } from './gallery.js'

/** Cards one shelf shows. Desktop is three by two; phones show the first four. */
export const HOME_SHELF_CARD_LIMIT = 6

const DESCRIPTION_MAX_LENGTH = 200

/**
 * The homepage shelf's filter chips, in the words a business owner uses for
 * the paperwork rather than the catalog's type taxonomy. Each chip is a union
 * of real catalog types, so its count is whatever the live catalog holds.
 * There is no payments chip: the homepage does not sell payment collection.
 *
 * `lead` names the cards a chip opens with, ahead of the gallery's own order.
 * The catalog's type tags are broad, so without it a chip can open on a
 * firearms licence or a gaming survey. A lead slug only shows when the live
 * catalog has it under that chip, so a catalog change can drop a card but
 * never break the shelf or put a card under the wrong chip.
 */
export const HOME_TEMPLATE_SHELVES = [
  {
    key: 'all',
    label: 'הכול',
    types: null,
    lead: [
      'maintenance-agreement-form-template',
      'vehicle-service-booking-form-template',
      'customer-repair-intake-form-template',
      'photo-video-publication-consent-form-template',
      'job-application-form-template',
      'event-equipment-rental-form-template',
    ],
  },
  {
    key: 'contracts',
    label: 'חוזים והסכמים',
    types: ['legal_forms', 'proposal_forms', 'quote_forms', 'authorization_forms'],
    lead: [
      'event-equipment-rental-form-template',
      'car-sale-agreement-form-template',
      'personal-trainer-agreement-form-template',
      'delivery-receipt-form-template',
      'construction-change-order-form-template',
      'design-proof-approval-form-template',
    ],
  },
  {
    key: 'field',
    label: 'עבודה בשטח ודוחות',
    types: ['report_forms', 'field_report_forms', 'inspection_forms', 'maintenance_forms', 'checklist_forms', 'tracking_forms', 'incident_report_forms', 'audit_forms'],
    lead: [
      'maintenance-agreement-form-template',
      'service-work-order-form-template',
      'vehicle-inspection-checklist-form-template',
      'facility-cleaning-checklist-form-template',
      'rental-property-condition-inspection-form-template',
      'construction-punch-list-form-template',
    ],
  },
  {
    key: 'registration',
    label: 'הרשמה ותורים',
    types: ['event_registration_forms', 'enrollment_forms', 'membership_forms', 'booking_forms', 'appointment_forms'],
    lead: [
      'vehicle-service-booking-form-template',
      'gym-health-declaration-form-template',
      'business-event-registration-form-template',
      'loyalty-program-enrollment-form-template',
      'test-drive-booking-form-template',
      'childcare-registration-form-template',
    ],
  },
  {
    key: 'staff',
    label: 'עובדים וגיוס',
    types: ['employment_forms', 'interview_forms', 'benefits_forms', 'absence_reporting_forms'],
    lead: [
      'job-application-form-template',
      'employee-onboarding-form-template',
      'employment-confirmation-letter-template',
      'job-interview-evaluation-form-template',
      'employee-offboarding-checklist-form-template',
      'termination-letter-template',
    ],
  },
  {
    key: 'consent',
    label: 'הצהרות והסכמות',
    types: ['consent_forms', 'medical_forms', 'medical_release_forms', 'permission_forms'],
    lead: [
      'photo-video-publication-consent-form-template',
      'gym-health-declaration-form-template',
      'child-pickup-authorization-form-template',
      'childcare-photo-consent-form-template',
      'user-research-interview-consent-form-template',
      'sports-camp-registration-form-template',
    ],
  },
  {
    key: 'feedback',
    label: 'סקרים ומשוב',
    types: ['survey_templates', 'feedback_forms', 'questionnaire_templates', 'evaluation_forms', 'polls'],
    lead: [
      'client-feedback-form-template',
      'customer-feedback-and-survey-form-template',
      'supplier-performance-evaluation-form-template',
      'creative-project-brief-form-template',
      'renovation-project-scoping-form-template',
    ],
  },
]

/**
 * Numbered government forms (`form-101`, `form-1345`, ...) are explanation and
 * download pages, not forms a business sends its own customers. They stay in
 * the counts and in `/templates`, but never fill a homepage card.
 */
const GOVERNMENT_FORM_SLUG = /^form-\d+$/

const TEMPLATE_NAME_PREFIX = /^תבנית\s+(?:ל(?=\S))?/

function orderForShelf(templates, lead) {
  const ordered = orderGalleryTemplates(templates)
  const leadIndex = new Map((lead || []).map((slug, index) => [slug, index]))
  const leading = ordered
    .filter(template => leadIndex.has(template.slug))
    .sort((a, b) => leadIndex.get(a.slug) - leadIndex.get(b.slug))
  return [...leading, ...ordered.filter(template => !leadIndex.has(template.slug))]
}

/**
 * Catalog names open with "תבנית ל..." because `/templates` is a page of
 * templates. On a card under a "templates" heading that word is noise, so the
 * card names the form itself: "תבנית לטופס בקשת תור" becomes "טופס בקשת תור".
 */
export function homeTemplateCardName(name) {
  const text = String(name || '').trim()
  const stripped = text.replace(TEMPLATE_NAME_PREFIX, '').trim()
  return stripped || text
}

function trimDescription(value) {
  const text = String(value || '').replace(/^"|"$/g, '').replace(/\s+/g, ' ').trim()
  if (text.length <= DESCRIPTION_MAX_LENGTH) return text
  const cut = text.slice(0, DESCRIPTION_MAX_LENGTH)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > 120 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.:;-]+$/, '')
}

function shelfItem(template) {
  return {
    slug: template.slug,
    name: homeTemplateCardName(template.name),
    short_description: trimDescription(template.short_description),
  }
}

/**
 * Reduce the localized public catalog to what the homepage shelf renders: the
 * real total, one entry per chip with its live count and the first cards, and
 * a slim record per card. Server-rendered into the page payload, so it carries
 * nothing a card does not draw.
 *
 * @param {Array<object>} templates the localized catalog, as `/templates` lists it
 * @param {{ exclude?: Iterable<string>, limit?: number }} [options]
 *   `exclude` keeps templates already shown elsewhere on the page out of the
 *   cards; they still count toward the totals.
 * @returns {{ total: number, shelves: Array<{ key: string, label: string, count: number, slugs: string[] }>, items: Record<string, { slug: string, name: string, short_description: string }> } | null}
 */
export function buildHomeTemplateShelf(templates, { exclude = [], limit = HOME_SHELF_CARD_LIMIT } = {}) {
  if (!Array.isArray(templates)) return null
  const catalog = templates.filter(template => template && typeof template.slug === 'string' && template.slug && template.name)
  if (!catalog.length) return null

  const excluded = new Set(exclude)
  const items = {}
  const shelves = HOME_TEMPLATE_SHELVES.map(({ key, label, types, lead }) => {
    const wanted = types ? new Set(types) : null
    const matching = wanted
      ? catalog.filter(template => (template.types || []).some(type => wanted.has(type)))
      : catalog
    const cards = orderForShelf(matching, lead)
      .filter(template => !excluded.has(template.slug) && !GOVERNMENT_FORM_SLUG.test(template.slug))
      .slice(0, limit)
    for (const template of cards) items[template.slug] ??= shelfItem(template)
    return { key, label, count: matching.length, slugs: cards.map(template => template.slug) }
  }).filter(shelf => shelf.key === 'all' || shelf.slugs.length > 0)

  return { total: catalog.length, shelves, items }
}
