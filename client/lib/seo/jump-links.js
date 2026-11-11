// "Jump to section" chips on the template landing pages are hard-coded per
// template, while the body they point into is authored in the localized
// content catalog. The two drift: a section gets re-authored without its `id`,
// renamed, or dropped, and the chip keeps rendering as a link that can never
// land anywhere. Clicking one just appends a dead `#hash` to the URL and leaves
// the reader where they were — and screen-reader users get an in-page link
// whose target does not exist at all.
//
// So resolve the chips against the body that is actually rendered, and let the
// caller drop the whole bar when nothing resolves.

// Both quote styles are valid HTML, and the catalog uses both: reading only
// `id="…"` dropped every chip and structured-data section link on the pages
// whose sections are written `id='…'`.
const ID_ATTRIBUTE_PATTERN = /\sid=(?:"([^"]+)"|'([^']+)')/g

export function extractAnchorIds(html) {
  const anchors = new Set()

  for (const match of String(html || '').matchAll(ID_ATTRIBUTE_PATTERN)) {
    anchors.add(match[1] ?? match[2])
  }

  return anchors
}

// Non-hash entries (absolute or route links) are kept as-is: only in-page
// anchors can be verified against the body, and silently dropping a working
// route link would be a regression of its own.
export function resolveJumpLinks(links, html) {
  if (!Array.isArray(links)) {
    return []
  }

  const anchors = extractAnchorIds(html)

  return links.filter((link) => {
    const href = String(link?.href || '')

    if (!href.startsWith('#')) {
      return Boolean(href)
    }

    return anchors.has(href.slice(1))
  })
}
