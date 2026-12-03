/**
 * The form the workspace brand settings preview: an ordinary sign-up form in
 * two steps, the details and then the terms with the consent box. A step
 * starts a new PDF page, so the preview always has a second page and the
 * letterhead's repeat always shows, whatever its margins. It is never saved;
 * the brand is applied to it the way it is to any form left on Formy's
 * defaults (`applyWorkspaceBrand`).
 */
import { DEFAULT_FORM_COLOR } from './workspace-brand.js'

const SAMPLE_FIELDS = Object.freeze([
  ['full_name', 'text', { required: true }],
  ['id_number', 'text', { required: true }],
  ['phone', 'phone_number', { required: true }],
  ['email', 'email', { required: true }],
  ['organization', 'text'],
  ['role', 'text'],
  ['department', 'text'],
  ['address', 'text'],
  ['city', 'text'],
  ['start_date', 'date'],
  ['notes', 'text', { multi_lines: true }],
  ['terms_step', 'nf-page-break'],
  ['terms', 'nf-text'],
  ['consent', 'checkbox', { required: true }],
])

const SAMPLE_TERMS = Object.freeze([1, 2, 3, 4])

const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

function sampleTerms(translate) {
  const items = SAMPLE_TERMS.map(n => `<li>${escapeHtml(translate(`brand.workspace.sample_terms_${n}`))}</li>`).join('')
  return `<p><strong>${escapeHtml(translate('brand.workspace.sample_terms_title'))}</strong></p><ol>${items}</ol>`
}

/**
 * @param {(key: string) => string} translate
 * @param {{ rtl?: boolean }} [options]
 */
export function brandSampleForm(translate, { rtl = true } = {}) {
  return {
    id: 'brand-sample',
    slug: 'brand-sample',
    title: translate('brand.workspace.sample_title'),
    description: `<p>${escapeHtml(translate('brand.workspace.sample_description'))}</p>`,
    layout_rtl: rtl,
    language: rtl ? 'he' : 'en',
    presentation_style: 'classic',
    theme: 'default',
    dark_mode: 'light',
    color: DEFAULT_FORM_COLOR,
    font_family: null,
    logo_picture: null,
    cover_picture: null,
    settings: {},
    pdf_settings: {},
    properties: SAMPLE_FIELDS.map(([key, type, extra]) => (type.startsWith('nf-')
      ? {
          id: `brand_sample_${key}`,
          name: translate('brand.workspace.sample_terms_title'),
          type,
          ...(type === 'nf-text' ? { content: sampleTerms(translate) } : {}),
        }
      : {
          id: `brand_sample_${key}`,
          name: translate(`brand.workspace.sample_fields.${key}`),
          type,
          ...extra,
        })),
  }
}
