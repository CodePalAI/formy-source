// Formy: shared helper for SEO heading-demote.
//
// Marketing pages own a single canonical <h1> (the page title). Embedded
// content (template descriptions, form preview rich-text, Notion integration
// articles) sometimes ships its own <h1>, which yields two <h1> tags on the
// rendered page. Google ignores the on-page heading when the outline is
// ambiguous, screen readers announce the wrong page title, and the page
// drops out of GSC's "Indexed" bucket. This helper rewrites every <hN> tag
// in an HTML string by `levels` so the embedded content nests cleanly under
// the host page's <h1> (capped at <h6> per HTML spec).
//
// Usage:
//   import { demoteHeadings } from '~/lib/seo/demote-headings'
//   const safe = demoteHeadings(rawHtml, 1)
//
// Pure function — safe to call in computed/SSR.
export function demoteHeadings(html, levels = 1) {
  if (!html || !levels) return html
  return String(html).replace(/<(\/?)h([1-6])(\s|>)/gi, (_match, slash, level, tail) => {
    const next = Math.min(6, Number(level) + levels)
    return `<${slash}h${next}${tail}`
  })
}

// Formy: anchor-based variant, and the one call sites should prefer.
//
// `demoteHeadings` shifts by a fixed amount, which is only correct when the
// embedded content starts at <h1>. Real content does not: template
// descriptions and CMS bodies are frequently authored from <h2> down, and
// shifting those by one produced `<h1>` → `<h3>` on the host page — a skipped
// level that axe reports as `heading-order` and that breaks screen-reader
// outline navigation.
//
// This rebases instead: whatever the shallowest heading in `html` happens to
// be, it lands exactly one level below the host's, and every other heading
// keeps its relative depth. Content authored too deep is promoted for the
// same reason. Still a pure function — safe in computed/SSR.
export function nestHeadingsUnder(html, hostLevel = 1) {
  if (!html) return html

  const targetTop = Math.min(6, Math.max(1, Number(hostLevel) || 1) + 1)
  const pattern = /<(\/?)h([1-6])(\s|>|\/)/gi

  let shallowest = 7
  for (const match of String(html).matchAll(pattern)) {
    if (match[1]) continue // closing tags carry no position of their own
    shallowest = Math.min(shallowest, Number(match[2]))
  }
  if (shallowest === 7) return html

  const shift = targetTop - shallowest
  if (shift === 0) return html

  return String(html).replace(pattern, (_match, slash, level, tail) => {
    const next = Math.min(6, Math.max(1, Number(level) + shift))
    return `<${slash}h${next}${tail}`
  })
}
