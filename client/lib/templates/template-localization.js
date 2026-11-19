/**
 * How a template is rendered in Hebrew: the API (or local) record merged with
 * the template's curated Hebrew content from data/templates/content/<slug>.json.
 *
 * Pure functions of (template, that template's `he` entry). Nothing here loads
 * content; template-content-registry.js loads one template's file, and the
 * card index carries the card fields of all of them.
 */
import { isFormyOwned } from './formy-owned.js'
import { isHebrewProse, resolveInheritedProse } from './localized-template-prose.js'

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const USER_COPY_KEYS = new Set([
  'closed_text',
  'content',
  'description',
  'editable_submissions_button_text',
  'error_message',
  'focused_next_button_text',
  'help',
  'label',
  'max_submissions_reached_text',
  'name',
  'next_btn_text',
  'placeholder',
  'previous_btn_text',
  're_fill_button_text',
  'submit_button_text',
  'submitted_text',
  'text',
  'title',
])

function stripUserCopy(value) {
  if (Array.isArray(value)) {
    return value.map(stripUserCopy)
  }

  if (!isPlainObject(value)) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !USER_COPY_KEYS.has(key))
      .map(([key, child]) => [key, stripUserCopy(child)]),
  )
}

const mergeTranslatedArray = (
  baseItems,
  translatedItems,
  mergeItem = (baseItem, translatedItem) => {
    if (isPlainObject(baseItem) && isPlainObject(translatedItem)) {
      return { ...baseItem, ...translatedItem }
    }

    return translatedItem ?? baseItem
  },
) => {
  if (!Array.isArray(translatedItems)) {
    return []
  }

  const baseList = Array.isArray(baseItems) ? baseItems : []
  return translatedItems.map((translatedItem, index) => {
    const matchingBaseItem = isPlainObject(translatedItem) && translatedItem.id
      ? baseList.find(item => isPlainObject(item) && item.id === translatedItem.id)
      : baseList[index]

    return matchingBaseItem
      ? mergeItem(matchingBaseItem, translatedItem)
      : translatedItem
  }).filter(Boolean)
}

const mergeTranslatedOptions = (baseOptions, translatedOptions) => {
  return mergeTranslatedArray(baseOptions, translatedOptions)
}

const resolveTranslatedQuestions = (translatedQuestions) => {
  if (!Array.isArray(translatedQuestions)) {
    return []
  }

  return translatedQuestions.filter((item) => {
    if (!item) {
      return false
    }

    if (!isPlainObject(item)) {
      return true
    }

    return Boolean(item.question && item.answer)
  })
}

const CHOICE_TYPES = new Set(['select', 'multi_select'])

// When the catalog changes a field's type, the base keys that only describe the
// old type must not ride along: a select would keep `is_rating`, and a scale
// would keep the old select's options container.
const dropKeysOfOldType = (field, translatedType) => {
  if (!translatedType || translatedType === field.type) return field

  const stale = new Set()
  if (translatedType !== 'number') stale.add('is_rating')
  if (translatedType !== 'number' && translatedType !== 'rating') stale.add('rating_max_value')
  if (!CHOICE_TYPES.has(translatedType)) ['select', 'multi_select', 'without_dropdown'].forEach(key => stale.add(key))

  return Object.fromEntries(Object.entries(field).filter(([key]) => !stale.has(key)))
}

// The blocks whose alignment an author can set: ALIGNABLE_BLOCK_TYPES in
// lib/forms/blockAlignment.js, copied rather than imported. That module is
// part of the public form's bundle. Imported here, it was also needed by
// every page that localizes a template, and the public form's chunk plan
// (scripts/public-form-chunks.mjs) took one more file for it
// (FORMY-PUBLIC-FORM-39). test/unit/template-hebrew-alignment.test.ts keeps
// the two lists the same.
const ALIGNABLE_BLOCK_TYPES = Object.freeze(['nf-text', 'nf-image', 'nf-video'])

// An English source's "left" is where its text starts. The Hebrew text that
// replaces it starts on the right, so a block whose translation states no
// alignment of its own drops the source's "left" and follows the form's
// direction (lib/forms/blockAlignment.js). Kept, it set Hebrew titles and
// intros flush left on their pages and in the forms made from them.
const dropSourceStartAlign = (field, translatedField) => {
  if (field.align !== 'left' || Object.hasOwn(translatedField, 'align')) return field
  if (!ALIGNABLE_BLOCK_TYPES.includes(translatedField.type ?? field.type)) return field

  const rest = { ...field }
  delete rest.align
  return rest
}

const mergeTranslatedStructureField = (baseField, translatedField) => {
  if (!baseField) return translatedField
  if (!translatedField) return stripUserCopy(baseField)

  const field = dropSourceStartAlign(dropKeysOfOldType(baseField, translatedField.type), translatedField)
  const technicalField = stripUserCopy(field)

  return {
    ...technicalField,
    ...translatedField,
    rows: mergeTranslatedArray(field.rows, translatedField.rows),
    columns: mergeTranslatedArray(field.columns, translatedField.columns),
    options: mergeTranslatedOptions(field.options, translatedField.options),
    select: field.select || translatedField.select
      ? {
          ...(field.select || {}),
          ...(translatedField.select || {}),
          options: mergeTranslatedOptions(field.select?.options, translatedField.select?.options),
        }
      : undefined,
    multi_select: field.multi_select || translatedField.multi_select
      ? {
          ...(field.multi_select || {}),
          ...(translatedField.multi_select || {}),
          options: mergeTranslatedOptions(field.multi_select?.options, translatedField.multi_select?.options),
        }
      : undefined,
  }
}

const mergeTranslatedStructure = (structure, translatedStructure) => {
  if (!translatedStructure) {
    // Same three-state problem as the prose fields below, with the same
    // asymmetric answer. `hasHebrewTemplateStructure` in pages/templates/[slug].vue
    // gates the entire live preview on `structure.properties`, so blanking the
    // structure whenever the catalog entry simply never mentions `structure`
    // replaced the form preview with the "preview unavailable" empty state.
    // That silently broke the curated Hebrew government forms
    // (/templates/form-501, form-1345, form-1346) and high-traffic pages such as
    // /templates/rental-agreement-form-template, whose base structure is fully
    // Hebrew and perfectly renderable. Inherit the base only when it is already
    // in the page's language, which restores those previews while still keeping
    // an upstream English form preview off a Hebrew page.
    return isHebrewStructure(structure)
      ? { ...structure, language: 'he', layout_rtl: true }
      : null
  }

  return {
    ...stripUserCopy(structure || {}),
    ...translatedStructure,
    language: 'he',
    layout_rtl: true,
    properties: mergeTranslatedArray(
      structure?.properties,
      translatedStructure.properties,
      mergeTranslatedStructureField,
    ),
  }
}

// CTA fields are three-state, and the difference matters for SEO.
//   - a value        → the localized catalog owns the CTA
//   - explicit null  → the catalog deliberately SUPPRESSES the base CTA
//                      (e.g. `fill_cta_url: null` hides an external form link)
//   - key omitted    → the catalog has no opinion, so the base template wins
// Reading the key unconditionally collapsed the last two cases and silently
// dropped the base value, which is how the official gov.il "download the PDF"
// button disappeared from the government-form template pages whose localized
// entry simply never mentioned `download_url`.
const resolveInheritedField = (translatedValue, baseValue) =>
  translatedValue === undefined ? (baseValue ?? null) : translatedValue

// Prose fields are three-state in the same way, but they cannot simply inherit
// the base the way a CTA URL does. The base template is
// `{ ...curated Hebrew fallback, ...upstream API record }`, and the upstream
// OpnForm records are English — rendering an English body on a Hebrew landing
// page is worse than rendering nothing, which is why these fields were blanked
// outright. Blanking, though, also destroyed the *curated Hebrew* base copy
// whenever the catalog entry simply never mentioned the key: /templates/form-501
// shipped with zero content sections, no sub-title and an empty
// `<meta name="description">` because its catalog entry carries only `name` and
// `questions`. So inherit the base only when it is already in the page's
// language, which keeps curated Hebrew and still keeps upstream English out.
// A form preview carries no prose of its own, so its language lives in the field
// labels. Judge the structure by the copy the preview actually renders.
export function isHebrewStructure(structure) {
  const properties = structure?.properties

  if (!Array.isArray(properties) || properties.length === 0) {
    return false
  }

  return isHebrewProse(
    properties
      .map(property => [property?.name, property?.title, property?.content]
        .filter(part => typeof part === 'string')
        .join(' '))
      .join(' '),
  )
}

export const isLocallyAuthoredTemplate = template => template?.creator_id != null && !template.from_prod

/**
 * The template as its Hebrew page renders it. `translation` is the template's
 * own `he` entry. Returns the template untouched when it is an author's own
 * (the catalog translates official templates, not an author's names,
 * descriptions or form fields) or a Formy-owned record (already the Hebrew
 * template, with no `he` beside it), and null when an official template has no
 * Hebrew content: it is not rendered in English.
 */
export function localizeTemplate(template, translation) {
  if (!template || !template.slug || isLocallyAuthoredTemplate(template) || isFormyOwned(template)) {
    return template
  }

  if (!translation) {
    return null
  }

  return {
    ...template,
    name: translation.name ?? '',
    h1: translation.h1 ?? translation.name ?? '',
    short_description: resolveInheritedProse(translation.short_description, template.short_description),
    description: resolveInheritedProse(translation.description, template.description),
    image_url: translation.image_url ?? template.image_url,
    cover_image_url: translation.cover_image_url ?? template.cover_image_url,
    seo_title: resolveInheritedProse(translation.seo_title, template.seo_title),
    seo_description: resolveInheritedProse(translation.seo_description, template.seo_description),
    fill_cta_label: resolveInheritedField(translation.fill_cta_label, template.fill_cta_label),
    fill_cta_url: resolveInheritedField(translation.fill_cta_url, template.fill_cta_url),
    download_label: resolveInheritedField(translation.download_label, template.download_label),
    download_url: resolveInheritedField(translation.download_url, template.download_url),
    questions: resolveTranslatedQuestions(translation.questions),
    structure: mergeTranslatedStructure(template.structure, translation.structure),
  }
}

/**
 * The fields a template card and a list page read: the gallery, the hubs, the
 * related templates and the home shelf. `local_only` marks a card built from a
 * local template record rather than from the API; it is never rendered, and
 * lets the gallery search resolve the record's description exactly.
 */
export const TEMPLATE_LIST_CARD_FIELDS = Object.freeze([
  'id',
  'slug',
  'name',
  'short_description',
  'image_url',
  'cover_image_url',
  'types',
  'industries',
  'is_new',
  'local_only',
])

// The `he` fields a card can show. The card index carries only these.
export const TEMPLATE_CARD_HE_FIELDS = Object.freeze(['name', 'short_description', 'image_url', 'cover_image_url'])

// What the card index keeps of a local template's record: the card fields,
// plus what deciding whether and how to list it reads. `provenance` says
// whether the record is a Formy-owned definition.
export const TEMPLATE_LOCAL_CARD_FIELDS = Object.freeze([
  ...TEMPLATE_LIST_CARD_FIELDS.filter(field => field !== 'local_only'),
  'publicly_listed',
  'creator_id',
  'from_prod',
  'provenance',
])

export function projectTemplateCard(template) {
  if (!template) return template
  const card = {}
  for (const field of TEMPLATE_LIST_CARD_FIELDS) {
    if (template[field] !== undefined) card[field] = template[field]
  }
  return card
}

/**
 * localizeTemplate() restricted to the card fields, from the card index's `he`
 * card entry rather than the whole file. projectTemplateCard() of either is
 * the same card; a unit test holds every template to that.
 */
export function localizeTemplateCard(template, translation) {
  if (!template || !template.slug || isLocallyAuthoredTemplate(template) || isFormyOwned(template)) {
    return projectTemplateCard(template)
  }

  if (!translation) {
    return null
  }

  return projectTemplateCard({
    ...template,
    name: translation.name ?? '',
    short_description: resolveInheritedProse(translation.short_description, template.short_description),
    image_url: translation.image_url ?? template.image_url,
    cover_image_url: translation.cover_image_url ?? template.cover_image_url,
  })
}
