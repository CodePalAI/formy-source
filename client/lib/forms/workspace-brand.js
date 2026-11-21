/**
 * The workspace brand: logo, accent colour, font, page background and PDF
 * letterhead, set once for an organisation and inherited by every form in the
 * workspace that has not chosen its own.
 *
 * Stored as `workspace.settings.brand`; the workspace resource also carries
 * the effective `brand`, which is `null` unless the workspace's plan includes
 * `remove_branding` ("your brand instead of ours").
 *
 * Inheritance is live, not copied: a form left on Formy's default for a
 * property shows the brand's value, so changing the brand restyles every such
 * form at once. A form keeps its own value by setting one; to keep Formy's
 * default deliberately (an explicit Rubik, the default blue, no logo…) the
 * property goes in `settings.brand_opt_out`.
 *
 * The API resolves the brand for respondents (`PublicFormController::show`)
 * and for the PDF (`SubmissionPdfRenderer`); the editor resolves it here for
 * its previews only, and always saves the form's own values.
 *
 * Mirrored in PHP by `App\Service\Forms\FormBrand`;
 * `client/test/fixtures/workspace-brand-vectors.json` keeps the two in step.
 */
import { curatedFormFont } from './form-typography.js'
import { normalizeHex, normalizeImageUrl, normalizePageBackground } from './page-background.js'
import { normalizeLetterhead } from './letterhead.js'

export const BRAND_PROPERTIES = Object.freeze(['logo', 'color', 'font_family', 'page_background', 'letterhead'])

/** The accent every form starts with (`Form::DEFAULT_COLOR`). */
export const DEFAULT_FORM_COLOR = '#3B82F6'

/**
 * @param {unknown} value
 * @returns {string|null} a curated font family other than the default, or null
 */
function brandFont(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const font = curatedFormFont(value)
  return font && font.value !== null ? font.value : null
}

/**
 * @param {unknown} raw `workspace.settings.brand`
 * @returns {null|{ logo_picture: string|null, color: string|null,
 *   font_family: string|null, page_background: object|null,
 *   letterhead: object|null }} `null` when the brand sets nothing.
 */
export function normalizeWorkspaceBrand(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const brand = {
    logo_picture: normalizeImageUrl(raw.logo_picture),
    color: normalizeHex(raw.color),
    font_family: brandFont(raw.font_family),
    page_background: normalizePageBackground(raw.page_background),
    letterhead: normalizeLetterhead(raw.letterhead),
  }
  return Object.values(brand).some(value => value !== null) ? brand : null
}

/** The brand value for a property, or null. */
export function brandValue(brand, property) {
  const normalized = normalizeWorkspaceBrand(brand)
  if (!normalized) return null
  return property === 'logo' ? normalized.logo_picture : normalized[property] ?? null
}

/** `settings.brand_opt_out`, cleaned. */
export function brandOptOut(form) {
  const list = form?.settings?.brand_opt_out
  if (!Array.isArray(list)) return []
  return BRAND_PROPERTIES.filter(property => list.includes(property))
}

/**
 * True when the form holds Formy's default for `property`, i.e. nothing of
 * its own. `'Rubik'` counts as the default font because the AI assistant and
 * older templates write it out by name.
 */
export function formUsesDefault(form, property) {
  switch (property) {
    case 'color': {
      const color = typeof form?.color === 'string' ? form.color.trim() : ''
      return !color || color.toLowerCase() === DEFAULT_FORM_COLOR.toLowerCase()
    }
    case 'font_family': {
      const font = typeof form?.font_family === 'string' ? form.font_family.trim() : ''
      return !font || font.toLowerCase() === 'rubik'
    }
    case 'logo':
      return !normalizeImageUrl(form?.logo_picture)
    case 'page_background':
      return !normalizePageBackground(form?.settings?.page_background)
    case 'letterhead':
      return !normalizeLetterhead(form?.pdf_settings?.letterhead)
    default:
      return false
  }
}

/** Whether `property` comes from the brand when the brand sets it. */
export function inheritsBrand(form, property) {
  return formUsesDefault(form, property) && !brandOptOut(form).includes(property)
}

/**
 * Where a form's value for `property` comes from:
 * `'form'` (its own choice, Formy's default included when chosen over a brand),
 * `'workspace'` (the brand) or `'default'` (Formy's, with no brand to inherit).
 */
export function brandPropertySource(form, brand, property) {
  if (!formUsesDefault(form, property)) return 'form'
  if (brandValue(brand, property) === null) return 'default'
  return brandOptOut(form).includes(property) ? 'form' : 'workspace'
}

/**
 * The form as respondents and the PDF see it: the brand's value wherever the
 * form inherits, and no letterhead at all when the owner's plan does not
 * include one (the saved setting is kept, just not printed).
 *
 * Never mutates `form`, and returns it untouched when there is nothing to do.
 *
 * @param {object} form
 * @param {object|null} brand effective workspace brand (`workspace.brand`)
 * @param {{ letterheadAllowed?: boolean }} [options]
 */
export function applyWorkspaceBrand(form, brand, { letterheadAllowed = true } = {}) {
  if (!form || typeof form !== 'object') return form
  const normalized = normalizeWorkspaceBrand(brand)
  let out = form

  const write = (patch) => {
    if (out === form) out = { ...form }
    Object.assign(out, patch)
  }

  if (normalized) {
    if (normalized.color && inheritsBrand(form, 'color')) write({ color: normalized.color })
    if (normalized.font_family && inheritsBrand(form, 'font_family')) write({ font_family: normalized.font_family })
    if (normalized.logo_picture && inheritsBrand(form, 'logo')) write({ logo_picture: normalized.logo_picture })
    if (normalized.page_background && inheritsBrand(form, 'page_background')) {
      write({ settings: { ...(form.settings || {}), page_background: normalized.page_background } })
    }
    if (normalized.letterhead && letterheadAllowed && inheritsBrand(form, 'letterhead')) {
      write({ pdf_settings: { ...(form.pdf_settings || {}), letterhead: normalized.letterhead } })
    }
  }

  if (!letterheadAllowed && out.pdf_settings && typeof out.pdf_settings === 'object'
    && Object.prototype.hasOwnProperty.call(out.pdf_settings, 'letterhead')) {
    const pdfSettings = { ...out.pdf_settings }
    delete pdfSettings.letterhead
    write({ pdf_settings: pdfSettings })
  }

  return out
}

// ---------------------------------------------------------------------------
// Editing a form's relationship with the brand (mutates the editor's draft)
// ---------------------------------------------------------------------------

const ensureSettings = (form) => {
  if (!form.settings || typeof form.settings !== 'object' || Array.isArray(form.settings)) form.settings = {}
  return form.settings
}

const setOptOut = (form, property, on) => {
  const current = brandOptOut(form)
  const next = on
    ? BRAND_PROPERTIES.filter(p => p === property || current.includes(p))
    : current.filter(p => p !== property)
  const settings = ensureSettings(form)
  if (next.length) settings.brand_opt_out = next
  else delete settings.brand_opt_out
}

const clearOwnValue = (form, property) => {
  switch (property) {
    case 'color':
      form.color = DEFAULT_FORM_COLOR
      break
    case 'font_family':
      form.font_family = null
      break
    case 'logo':
      form.logo_picture = null
      break
    case 'page_background':
      if (form.settings && typeof form.settings === 'object') delete form.settings.page_background
      break
    case 'letterhead':
      if (form.pdf_settings && typeof form.pdf_settings === 'object') delete form.pdf_settings.letterhead
      break
  }
}

/** "Back to the organisation's brand": drop the form's own value and any opt-out. */
export function followWorkspaceBrand(form, property) {
  if (!form || !BRAND_PROPERTIES.includes(property)) return
  clearOwnValue(form, property)
  setOptOut(form, property, false)
}

/**
 * Record that the author picked a value for `property`. Picking Formy's
 * default while the brand sets the property means "not the brand's", so the
 * opt-out is what keeps it; any other value stands on its own.
 */
export function noteBrandChoice(form, brand, property) {
  if (!form || !BRAND_PROPERTIES.includes(property)) return
  const keepsDefaultOverBrand = formUsesDefault(form, property) && brandValue(brand, property) !== null
  setOptOut(form, property, keepsDefaultOverBrand)
}

/**
 * A new form starts on the brand: every property the brand sets is left to
 * inherit, whatever the template or preset it was built from carried.
 */
export function startOnWorkspaceBrand(form, brand) {
  const normalized = normalizeWorkspaceBrand(brand)
  if (!form || !normalized) return form
  // The bags may still be shared with the template the form was built from.
  if (form.settings && typeof form.settings === 'object' && !Array.isArray(form.settings)) form.settings = { ...form.settings }
  if (form.pdf_settings && typeof form.pdf_settings === 'object' && !Array.isArray(form.pdf_settings)) form.pdf_settings = { ...form.pdf_settings }
  for (const property of BRAND_PROPERTIES) {
    if (brandValue(normalized, property) === null) continue
    followWorkspaceBrand(form, property)
  }
  return form
}

/**
 * The workspace's name the way a letterhead would print it, or '' while it is
 * still the name Formy gave it ("סביבת העבודה שלי", "My workspace").
 */
export function organizationNameOf(workspace) {
  const name = typeof workspace?.name === 'string' ? workspace.name.trim() : ''
  return !name || /סביבת העבודה|workspace/i.test(name) ? '' : name
}
