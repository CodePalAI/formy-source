export const GALLERY_PAGE_SIZE = 9

export const FEATURED_TEMPLATE_SLUGS = [
  'price-quote-form-template',
  'vehicle-service-booking-form-template',
  'freelance-service-agreement-form-template',
]

export const BUSINESS_TEMPLATE_SLUGS = [
  'customer-onboarding-form-template',
  'service-work-order-form-template',
  'job-application-form-template',
  'work-completion-confirmation-form-template',
  'delivery-receipt-form-template',
  'creative-project-brief-form-template',
  'employment-agreement-form-template',
  'product-inquiry-and-quote-request-form-template',
  'work-log-form-template',
]

const galleryPriority = new Map(
  [...FEATURED_TEMPLATE_SLUGS, ...BUSINESS_TEMPLATE_SLUGS].map((slug, index) => [slug, index]),
)

export const QUICK_TEMPLATE_TYPES = [
  'contact_forms',
  'registration_forms',
  'order_forms',
  'survey_templates',
  'legal_forms',
]

export function normalizeTemplateSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u0591-\u05c7]/g, '')
    .toLowerCase()
    .trim()
}

export function featuredTemplates(templates) {
  const bySlug = new Map(templates.map(template => [template.slug, template]))
  return FEATURED_TEMPLATE_SLUGS.map(slug => bySlug.get(slug)).filter(Boolean)
}

export function orderGalleryTemplates(templates) {
  return [...templates].sort((a, b) => (
    (galleryPriority.get(a.slug) ?? galleryPriority.size)
    - (galleryPriority.get(b.slug) ?? galleryPriority.size)
  ))
}
