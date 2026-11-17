// How much of a template's demo preview a public template page shows before
// the visitor asks for the rest.
//
// A production-sized template (30–60 fields) asked an anonymous visitor to
// scroll through the whole form before they reached the decision to use it.
// The page now shows about one screen of the real form and a disclosure for
// the rest. This decides, from the structure alone, whether that clip applies,
// so the server render and the hydrated page reserve the same height.

// More than this many visible questions on the first page is taller than the
// clipped preview on a phone.
export const COMPACT_PREVIEW_MIN_FIELDS = 6

const isQuestion = property => Boolean(property)
  && typeof property.type === 'string'
  && !property.type.startsWith('nf-')
  && !property.hidden

/**
 * @param {{ properties?: Array<{ type?: string, hidden?: boolean }>, presentation_style?: string } | null | undefined} form
 * @returns {{ fieldCount: number, firstPageFieldCount: number, collapsible: boolean }}
 */
export function templatePreviewSummary(form) {
  const properties = Array.isArray(form?.properties) ? form.properties : []
  const fieldCount = properties.filter(isQuestion).length
  const firstBreak = properties.findIndex(property => property?.type === 'nf-page-break')
  const firstPage = firstBreak === -1 ? properties : properties.slice(0, firstBreak)
  const firstPageFieldCount = firstPage.filter(isQuestion).length

  return {
    fieldCount,
    firstPageFieldCount,
    // Focused forms already show one question at a time in a fixed frame.
    collapsible: form?.presentation_style !== 'focused' && firstPageFieldCount > COMPACT_PREVIEW_MIN_FIELDS,
  }
}
