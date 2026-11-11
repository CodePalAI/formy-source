// Template pages that carry a long-form guide: the Israeli government forms and the
// employment and rental documents. Each shows Tomer Gal's byline under its heading
// and names him as the author of its Article JSON-LD (pages/templates/[slug].vue).
// The author page (pages/authors/tomer-gal.vue) lists the same set, so the byline
// and the author's list of work cannot drift apart.
//
// The guide is one of the page's per-template packages, selected by slug, so it
// applies only while the template is not Formy-owned
// (lib/templates/legacy-template-package.js). When one of these becomes owned,
// remove it here and give its owned page its own byline decision.

export const TEMPLATE_GUIDE_BYLINES = Object.freeze([
  { slug: 'form-101', label: 'טופס 101' },
  { slug: 'form-116', label: 'טופס 116 ותיאום מס' },
  { slug: 'form-119', label: 'טופס 119' },
  { slug: 'form-135', label: 'טופס 135' },
  { slug: 'form-1345', label: 'טופס 1345' },
  { slug: 'form-1346', label: 'טופס 1346' },
  { slug: 'form-5329', label: 'טופס 5329' },
  { slug: 'form-250', label: 'טופס בל/250' },
  { slug: 'employment-agreement-form-template', label: 'הסכם עבודה אישי' },
  { slug: 'termination-letter-template', label: 'מכתב סיום העסקה' },
  { slug: 'rental-agreement-form-template', label: 'חוזה שכירות' },
])

export const isBylinedTemplateGuide = (slug) => TEMPLATE_GUIDE_BYLINES.some((guide) => guide.slug === slug)
