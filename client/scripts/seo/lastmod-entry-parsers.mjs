// Slice historical data without executing it. Entry text, not file age,
// determines whether a particular URL changed in a commit.
export const ENTRY_PARSERS = {
  json(source) {
    const parsed = JSON.parse(source)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Map()
    return new Map(Object.entries(parsed).map(([key, value]) => [key, JSON.stringify(value)]))
  },

  // An entry is dated by its own text: from its `slug` to the brace that closes
  // its object, which always lies inside the array. Code after the array (hub
  // groups, helpers, exports) therefore never dates the last entry, and adding,
  // removing or moving a neighbour dates no other entry. A mark outside any
  // object keeps the old slice, up to the next mark.
  slugArray(source) {
    const marks = [...source.matchAll(/slug:\s*'([^']+)'/g)]
    const opens = enclosingObjectOpens(source, marks.map((mark) => mark.index))
    const entries = new Map()
    for (let index = 0; index < marks.length; index += 1) {
      const start = marks[index].index
      const close = opens[index] === -1 ? -1 : matchingBraceInCode(source, opens[index])
      const end = close !== -1
        ? close + 1
        : index + 1 < marks.length ? marks[index + 1].index : source.length
      if (!entries.has(marks[index][1])) entries.set(marks[index][1], withoutProvenance(source.slice(start, end)))
    }
    return entries
  },

  keyedCatalog(source) {
    const entries = new Map()
    const pattern = /^[ \t]*(?:\[\s*['"]([^'"\n]+)['"]\s*\]|['"]([^'"\n]+)['"]|([A-Za-z_$][\w$]*))\s*:\s*\{/gm
    let match = pattern.exec(source)
    while (match) {
      const objectStart = match.index + match[0].lastIndexOf('{')
      const objectEnd = findMatchingBrace(source, objectStart)
      if (objectEnd === -1) {
        match = pattern.exec(source)
        continue
      }
      const key = match[1] || match[2] || match[3]
      const body = withoutProvenance(source.slice(objectStart, objectEnd + 1), { entryDepth: 1 })
      const existing = entries.get(key)
      if (existing === undefined || body.length >= existing.length) entries.set(key, body)
      pattern.lastIndex = objectEnd + 1
      match = pattern.exec(source)
    }
    return entries
  },

  taxonomyTypes: source => parseTaxonomyGroup(source, 'types'),
  taxonomyIndustries: source => parseTaxonomyGroup(source, 'industries'),

  // `client/data/integrations/meta.he.js`: a guide's heading, title and
  // description, keyed by its slug. Its card text (`card_*`) is shown on
  // /integrations and in the HTML sitemap, never on the guide itself, so it is
  // left out of the text the guide is dated by.
  integrationGuideMeta(source) {
    return new Map([...ENTRY_PARSERS.keyedCatalog(source)]
      .map(([key, body]) => [key, withoutKeys(body, INTEGRATION_HUB_ONLY_KEYS, { entryDepth: 1 })]))
  },
}

/** The `meta.he.js` fields a guide page never renders (see `integrationGuideMeta`). */
export const INTEGRATION_HUB_ONLY_KEYS = Object.freeze(['card_title', 'card_description', 'card_steps'])

/**
 * `text` without the properties named in `keys` at `entryDepth` (1 for a
 * keyedCatalog body, which starts at the entry's `{`): each `key: value`,
 * whatever the value (a string, an array or an object), with its comma and the
 * rest of its line. Strings and comments are read as such, so a bracket or a
 * quote inside them neither ends nor starts anything.
 */
export function withoutKeys(text, keys, { entryDepth = 0 } = {}) {
  if (!keys.some((key) => text.includes(key))) return text
  const pattern = new RegExp(`^(?:${keys.join('|')})[ \\t]*:[ \\t]*`)
  const ranges = []
  let depth = 0
  let quote = null
  let escaped = false
  let lineStart = 0
  let atLineStart = true

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      const lineEnd = text.indexOf('\n', index)
      index = (lineEnd === -1 ? text.length : lineEnd) - 1
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      const commentEnd = text.indexOf('*/', index + 2)
      index = commentEnd === -1 ? text.length : commentEnd + 1
      continue
    }
    if (char === '\n') {
      lineStart = index + 1
      atLineStart = true
      continue
    }
    if (atLineStart && (char === ' ' || char === '\t')) continue

    if (atLineStart && depth === entryDepth) {
      const key = pattern.exec(text.slice(index, index + 64))
      const valueEnd = key ? endOfValue(text, skipBlank(text, index + key[0].length)) : -1
      if (valueEnd !== -1) {
        let end = valueEnd
        if (text[end] === ',') end += 1
        const lineEnd = text.indexOf('\n', end)
        if (lineEnd !== -1 && /^[ \t]*$/.test(text.slice(end, lineEnd))) end = lineEnd + 1
        ranges.push([lineStart, end])
        index = end - 1
        lineStart = end
        atLineStart = text[end - 1] === '\n'
        continue
      }
    }
    atLineStart = false
    if (char === '\'' || char === '"' || char === '`') quote = char
    else if (char === '{' || char === '[' || char === '(') depth += 1
    else if (char === '}' || char === ']' || char === ')') depth -= 1
  }

  if (!ranges.length) return text
  let kept = ''
  let cursor = 0
  for (const [start, end] of ranges) {
    kept += text.slice(cursor, start)
    cursor = end
  }
  return kept + text.slice(cursor)
}

// The index of the first character at or after `start` that is not
// whitespace, a line break or a comment: where a value begins when it is
// written on the line after its key.
function skipBlank(text, start) {
  let index = start
  while (index < text.length) {
    if (/\s/.test(text[index])) index += 1
    else if (text.startsWith('//', index)) {
      const lineEnd = text.indexOf('\n', index)
      index = lineEnd === -1 ? text.length : lineEnd + 1
    } else if (text.startsWith('/*', index)) {
      const commentEnd = text.indexOf('*/', index + 2)
      index = commentEnd === -1 ? text.length : commentEnd + 2
    } else break
  }
  return index
}

// The index just past the value that starts at `start`: a quoted string, a
// bracketed array or object (read with its strings and comments as such, so a
// bracket inside either ends nothing), or a bare token up to the next comma or
// line end. -1 when it does not end.
function endOfValue(text, start) {
  const first = text[start]
  if (first === '\'' || first === '"' || first === '`') {
    let escaped = false
    for (let index = start + 1; index < text.length; index += 1) {
      const char = text[index]
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === first) return index + 1
    }
    return -1
  }
  if (first === '[' || first === '{') {
    let depth = 0
    let quote = null
    let escaped = false
    for (let index = start; index < text.length; index += 1) {
      const char = text[index]
      if (quote) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === quote) quote = null
        continue
      }
      if (char === '/' && text[index + 1] === '/') {
        const lineEnd = text.indexOf('\n', index)
        if (lineEnd === -1) return -1
        index = lineEnd
        continue
      }
      if (char === '/' && text[index + 1] === '*') {
        const commentEnd = text.indexOf('*/', index + 2)
        if (commentEnd === -1) return -1
        index = commentEnd + 1
        continue
      }
      if (char === '\'' || char === '"' || char === '`') quote = char
      else if (char === '[' || char === '{') depth += 1
      else if (char === ']' || char === '}') {
        depth -= 1
        if (depth === 0) return index + 1
      }
    }
    return -1
  }
  const match = /^[^,\n]*/.exec(text.slice(start))
  return match && match[0].trim() ? start + match[0].length : -1
}

// An entry's `provenance` record (capabilities, lastVerified, author,
// approvedBy; docs/seo/page-brief-and-definition-of-done.md, "Page provenance")
// says who checked the page against the product and when, not what the page
// says. Re-checking a page or re-tagging its capabilities is not a modification
// of it, so the record is left out of the text an entry is dated by.
//
// Only the entry's own `provenance` property is left out: one at `entryDepth`
// (0 for a slugArray slice, which starts inside the entry; 1 for a keyedCatalog
// body, which starts at the entry's `{`). A `provenance` key nested deeper is
// the page's content and stays. Strings and comments are read as such, so a
// brace or a quote inside them neither ends nor starts anything.
export function withoutProvenance(text, { entryDepth = 0 } = {}) {
  if (!text.includes('provenance')) return text
  const ranges = []
  let depth = 0
  let quote = null
  let escaped = false
  let lineStart = 0
  let atLineStart = true

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      const lineEnd = text.indexOf('\n', index)
      index = (lineEnd === -1 ? text.length : lineEnd) - 1
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      const commentEnd = text.indexOf('*/', index + 2)
      index = commentEnd === -1 ? text.length : commentEnd + 1
      continue
    }
    if (char === '\n') {
      lineStart = index + 1
      atLineStart = true
      continue
    }
    if (atLineStart && (char === ' ' || char === '\t')) continue

    if (atLineStart && depth === entryDepth) {
      const key = /^provenance[ \t]*:[ \t]*\{/.exec(text.slice(index, index + 32))
      const close = key ? matchingBraceInCode(text, index + key[0].length - 1) : -1
      if (close !== -1) {
        let end = close + 1
        if (text[end] === ',') end += 1
        const lineEnd = text.indexOf('\n', end)
        if (lineEnd !== -1 && /^[ \t]*$/.test(text.slice(end, lineEnd))) end = lineEnd + 1
        ranges.push([lineStart, end])
        index = end - 1
        lineStart = end
        atLineStart = text[end - 1] === '\n'
        continue
      }
    }
    atLineStart = false
    if (char === '\'' || char === '"' || char === '`') quote = char
    else if (char === '{' || char === '[' || char === '(') depth += 1
    else if (char === '}' || char === ']' || char === ')') depth -= 1
  }

  if (!ranges.length) return text
  let kept = ''
  let cursor = 0
  for (const [start, end] of ranges) {
    kept += text.slice(cursor, start)
    cursor = end
  }
  return kept + text.slice(cursor)
}

// For each of `positions` (ascending), the index of the `{` that opens the
// innermost object enclosing it, or -1 when it lies in no object or inside a
// string or a comment. Strings and comments are read as such, so a bracket or
// a quote inside them neither opens nor closes anything.
function enclosingObjectOpens(text, positions) {
  const opens = new Array(positions.length).fill(-1)
  const stack = []
  let next = 0
  let quote = null
  let escaped = false
  const skipTo = (end) => {
    while (next < positions.length && positions[next] < end) next += 1
  }
  for (let index = 0; index < text.length && next < positions.length; index += 1) {
    if (positions[next] === index) {
      if (!quote) {
        for (let depth = stack.length - 1; depth >= 0; depth -= 1) {
          if (stack[depth].char === '{') {
            opens[next] = stack[depth].index
            break
          }
        }
      }
      next += 1
    }
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      const lineEnd = text.indexOf('\n', index)
      const end = lineEnd === -1 ? text.length : lineEnd
      skipTo(end)
      index = end - 1
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      const commentEnd = text.indexOf('*/', index + 2)
      const end = commentEnd === -1 ? text.length : commentEnd + 2
      skipTo(end)
      index = end - 1
      continue
    }
    if (char === '\'' || char === '"' || char === '`') quote = char
    else if (char === '{' || char === '[' || char === '(') stack.push({ char, index })
    else if (char === '}' || char === ']' || char === ')') stack.pop()
  }
  return opens
}

// The `}` that closes the `{` at `openIndex`, reading strings and comments as
// such; -1 when there is none.
function matchingBraceInCode(text, openIndex) {
  let depth = 0
  let quote = null
  let escaped = false
  for (let index = openIndex; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      const lineEnd = text.indexOf('\n', index)
      if (lineEnd === -1) return -1
      index = lineEnd
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      const commentEnd = text.indexOf('*/', index + 2)
      if (commentEnd === -1) return -1
      index = commentEnd + 1
      continue
    }
    if (char === '\'' || char === '"' || char === '`') quote = char
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function parseTaxonomyGroup(source, group) {
  const match = new RegExp(`^[ \\t]*(?:['"]${group}['"]|${group})\\s*:\\s*\\{`, 'm').exec(source)
  if (!match) return new Map()
  const start = match.index + match[0].lastIndexOf('{')
  const end = findMatchingBrace(source, start)
  return end === -1 ? new Map() : ENTRY_PARSERS.keyedCatalog(source.slice(start + 1, end))
}

function findMatchingBrace(text, startIndex) {
  let depth = 0
  let quote = null
  let escaped = false
  for (let index = startIndex; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '\'' || char === '"' || char === '`') {
      quote = char
      continue
    }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}
