const REPLAY_STATUSES = new Set(['not_recorded', 'recording', 'ready', 'privacy', 'performance', 'disabled', 'incomplete'])
const ACTIONS = new Set(['button', 'link', 'control', 'other'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CONTROL_CHARACTERS = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu
const JOURNEY_LIMITS = { sessions: 20, visits: 100, clicks: 100, replay_segments: 120 }

export const WEBSITE_REPLAY_CSP = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'none'; font-src 'none'; connect-src 'none'; media-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; navigate-to 'none'"
export const WEBSITE_REPLAY_SANDBOX = 'allow-same-origin'

function fail(code = 'invalid_website_journey') {
  throw Object.assign(new Error(code), { code })
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function date(value) {
  return typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value))
}

function text(value, max = 200) {
  return value === null || (typeof value === 'string' && value.length <= max)
}

function boundedArray(value, max, code) {
  if (!Array.isArray(value) || value.length > max) fail(code)
  return value
}

function more(value) {
  return value === undefined || typeof value === 'boolean'
}

function unique(items, code) {
  if (items.some((item) => !record(item)) || new Set(items.map((item) => item.id)).size !== items.length) fail(code)
}

export function safeJourneyText(value) {
  return typeof value === 'string' ? value.replace(CONTROL_CHARACTERS, '').trim() : ''
}

export function safeJourneyPath(value) {
  if (typeof value !== 'string') return ''
  const path = safeJourneyText(value).split(/[?#]/)[0]
  // Signing credentials and auth callback material are never useful admin links.
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')
    || /(?:sign|token|callback|reset-password|verify-email)/i.test(path)) return ''
  return path
}

export function safeJourneyReferrer(value) {
  const source = safeJourneyText(value)
  if (!source || source.startsWith('/')) return ''
  try {
    const url = new URL(source.includes('://') ? source : `https://${source}`)
    return ['http:', 'https:'].includes(url.protocol) ? url.hostname : ''
  } catch {
    return ''
  }
}

export function readWebsiteJourney(response, requestedPage = 1) {
  const meta = response?.meta
  if (!record(meta) || response.error || meta.error || !record(meta.summary)
    || ![meta.current_page, meta.last_page].every((n) => count(n) && n > 0)
    || meta.current_page !== requestedPage || !count(meta.total)
    || !date(meta.generated_at) || meta.retention_days !== 90
    || !['sessions', 'page_views', 'active_ms'].every((key) => count(meta.summary[key]))
    || typeof meta.collection_enabled !== 'boolean' || typeof meta.replay_enabled !== 'boolean'
    || !more(meta.has_more)
    || (meta.limits !== undefined && (!record(meta.limits)
      || Object.values(meta.limits).some((value) => !count(value) || value === 0)))) fail()

  const sessions = boundedArray(response.data, JOURNEY_LIMITS.sessions)
  unique(sessions)
  for (const session of sessions) {
    if (!record(session) || !UUID.test(session.id) || !date(session.started_at)
      || !date(session.last_observed_at) || !count(session.active_ms) || !count(session.page_count)
      || !['device', 'browser', 'referrer'].every((key) => text(session[key]))
      || !more(session.has_more)) fail()
    const visits = boundedArray(session.visits, JOURNEY_LIMITS.visits)
    unique(visits)
    if (session.page_count < visits.length) fail()
    for (const visit of visits) {
      if (!record(visit) || !UUID.test(visit.id)
        || !['path', 'route', 'form_label'].every((key) => text(visit[key], 500))
        || !date(visit.started_at) || !date(visit.observed_at)
        || (visit.active_ms !== null && !count(visit.active_ms))
        || typeof visit.ended !== 'boolean'
        || !['authenticated', 'before_login'].includes(visit.provenance)
        || !count(visit.click_count) || !REPLAY_STATUSES.has(visit.replay_status)
        || !more(visit.has_more) || !more(visit.clicks_has_more) || !more(visit.replay_segments_has_more)) fail()
      const clicks = boundedArray(visit.clicks, JOURNEY_LIMITS.clicks)
      const segments = boundedArray(visit.replay_segments, JOURNEY_LIMITS.replay_segments)
      unique(clicks)
      unique(segments)
      if (visit.click_count < clicks.length) fail()
      if (clicks.some((click) => !record(click) || !UUID.test(click.id) || !date(click.at) || !ACTIONS.has(click.action))) fail()
      if (segments.some((segment) => !record(segment)
        || (!(count(segment.id) && segment.id > 0) && !UUID.test(segment.id))
        || !count(segment.sequence))) fail()
    }
  }
  if (meta.total < sessions.length || meta.summary.sessions < sessions.length) fail()
  return {
    data: sessions.slice().sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)).map((session) => ({
      ...session,
      visits: session.visits.slice().sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at)).map((visit) => ({
        ...visit,
        clicks: visit.clicks.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
        replay_segments: visit.replay_segments.slice().sort((a, b) => a.sequence - b.sequence),
      })),
    })),
    meta,
  }
}

export function journeyDuration(value, locale = 'en') {
  if (!count(value)) return null
  const seconds = Math.floor(value / 1000)
  const formatter = new Intl.NumberFormat(locale)
  return `${formatter.format(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`
}

// No captured CSS, URLs or browser-controlled attributes reach rrweb. Even
// seemingly passive stylesheet/image attributes can issue credentialed requests.
const TAGS = new Set(['html', 'head', 'body', 'div', 'span', 'p', 'section', 'main', 'header', 'footer', 'nav', 'aside',
  'article', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody',
  'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'br', 'hr', 'strong', 'em', 'small', 'b', 'i', 'u',
  'label', 'button', 'a', 'form', 'input', 'textarea', 'select', 'option', 'fieldset', 'legend'])
const INERT_TAGS = { a: 'span', form: 'div', input: 'span', textarea: 'div', select: 'div', option: 'span', button: 'span' }
const SAFE_STYLE = new Set(['display', 'position', 'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height',
  'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'padding', 'padding-top', 'padding-bottom',
  'padding-left', 'padding-right', 'gap', 'row-gap', 'column-gap', 'top', 'left', 'right', 'bottom', 'border-width',
  'border-radius', 'border-style', 'border-color', 'color', 'background-color', 'font-size', 'font-weight', 'line-height',
  'text-align', 'direction', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'overflow', 'opacity'])
const STYLE_VALUE = /^(?:-?[\d.]+(?:px|em|rem|%|vh|vw)?|#[\da-f]{3,8}|[a-z-]+)(?:\s+(?:-?[\d.]+(?:px|em|rem|%|vh|vw)?|#[\da-f]{3,8}|[a-z-]+))*$/i

function safeStyle(value) {
  if (typeof value !== 'string' || value.length > 5000) return ''
  return value.split(';').map((declaration) => declaration.split(':')).filter(([property, v, extra]) =>
    !extra && SAFE_STYLE.has(property.trim()) && v?.trim().length <= 100 && STYLE_VALUE.test(v.trim()),
  ).map(([property, v]) => `${property.trim()}:${v.trim()}`).join(';')
}

function attributes(attrs) {
  if (!record(attrs)) fail('unsafe_website_replay')
  const result = {}
  if (attrs.style) result.style = safeStyle(attrs.style)
  if (['ltr', 'rtl', 'auto'].includes(attrs.dir)) result.dir = attrs.dir
  return result
}

function nodeId(value) {
  return Number.isSafeInteger(value) && value > 0 && value < 100_000_000
}

function replayNumber(value, max = 1_000_000) {
  return Number.isFinite(value) && value >= 0 && value <= max
}

function cleanNode(node, budget, depth = 0) {
  if (!record(node) || !nodeId(node.id) || depth > 50 || ++budget.nodes > 10_000) fail('unsafe_website_replay')
  const base = { id: node.id, type: node.type }
  if (node.type === 0) {
    if (depth !== 0) fail('unsafe_website_replay')
    const children = boundedArray(node.childNodes, 10_000, 'unsafe_website_replay').map((child) => cleanNode(child, budget, depth + 1))
    const html = children.filter((child) => child.tagName === 'html')
    if (html.length !== 1 || html[0].childNodes.filter((child) => child.tagName === 'head').length !== 1
      || html[0].childNodes.filter((child) => child.tagName === 'body').length !== 1) fail('unsafe_website_replay')
    return { ...base, childNodes: children, compatMode: 'CSS1Compat' }
  }
  if (node.type === 1) return { ...base, name: 'html', publicId: '', systemId: '' }
  if (node.type === 3 || node.type === 4 || node.type === 5) {
    if (typeof node.textContent !== 'string' || node.textContent.length > 100_000) fail('unsafe_website_replay')
    return { ...base, type: 3, textContent: node.textContent.replace(/\S/g, '•') }
  }
  if (node.type !== 2 || typeof node.tagName !== 'string') fail('unsafe_website_replay')
  const tag = node.tagName.toLowerCase()
  if (!TAGS.has(tag)) return { ...base, tagName: 'span', attributes: {}, childNodes: [] }
  const children = boundedArray(node.childNodes, 10_000, 'unsafe_website_replay').map((child) => cleanNode(child, budget, depth + 1))
  if (tag === 'html' && !children.some((child) => child.tagName === 'head')) {
    children.unshift({
      type: 2, id: budget.cspId++, tagName: 'head', attributes: {},
      childNodes: [{
        type: 2, id: budget.cspId++, tagName: 'meta',
        attributes: { 'http-equiv': 'content-security-policy', content: WEBSITE_REPLAY_CSP },
        childNodes: [],
      }],
    })
  }
  if (tag === 'head') {
    // rrweb removes a captured site's title-case CSP. This is our own trusted
    // policy, using the equivalent lower-case directive so it stays enforced.
    children.unshift({
      type: 2, id: budget.cspId++, tagName: 'meta',
      attributes: { 'http-equiv': 'content-security-policy', content: WEBSITE_REPLAY_CSP },
      childNodes: [],
    })
  }
  return { ...base, tagName: INERT_TAGS[tag] || tag, attributes: attributes(node.attributes), childNodes: children }
}

function cleanIncremental(data, budget) {
  if (!record(data)) fail('unsafe_website_replay')
  if (data.source === 0) {
    return {
      source: 0,
      adds: boundedArray(data.adds, 10_000, 'unsafe_website_replay').map((add) => {
        if (!nodeId(add.parentId) || (add.nextId !== null && !nodeId(add.nextId))
          || ![2, 3, 5].includes(add.node?.type)) fail('unsafe_website_replay')
        return { parentId: add.parentId, nextId: add.nextId, node: cleanNode(add.node, budget) }
      }),
      removes: boundedArray(data.removes, 10_000, 'unsafe_website_replay').map((remove) => {
        if (!nodeId(remove.parentId) || !nodeId(remove.id)) fail('unsafe_website_replay')
        return { parentId: remove.parentId, id: remove.id }
      }),
      texts: boundedArray(data.texts, 10_000, 'unsafe_website_replay').map((entry) => {
        if (!nodeId(entry.id) || typeof entry.value !== 'string' || entry.value.length > 100_000) fail('unsafe_website_replay')
        return { id: entry.id, value: entry.value.replace(/\S/g, '•') }
      }),
      attributes: boundedArray(data.attributes, 10_000, 'unsafe_website_replay').map((entry) => {
        if (!nodeId(entry.id)) fail('unsafe_website_replay')
        return { id: entry.id, attributes: attributes(entry.attributes) }
      }),
    }
  }
  if (data.source === 2 && nodeId(data.id) && replayNumber(data.x) && replayNumber(data.y)
    && [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].includes(data.type)) {
    return { source: 2, id: data.id, type: data.type, x: data.x, y: data.y }
  }
  if (data.source === 3 && nodeId(data.id) && replayNumber(data.x) && replayNumber(data.y)) {
    return { source: 3, id: data.id, x: data.x, y: data.y }
  }
  if (data.source === 4 && replayNumber(data.width, 10_000) && replayNumber(data.height, 10_000)) {
    return { source: 4, width: data.width, height: data.height }
  }
  // Input, CSSOM, canvas, fonts, plugins and custom events are not supported:
  // do not silently skip them and misrepresent a broken segment as complete.
  fail('unsafe_website_replay')
}

export function readWebsiteReplay(response) {
  const rawEvents = boundedArray(response?.data?.events, 5000, 'unsafe_website_replay')
  if (!rawEvents.length || JSON.stringify(rawEvents).length > 512 * 1024) fail('unsafe_website_replay')
  const firstSnapshot = rawEvents.findIndex((event) => event?.type === 2)
  const hasMetadata = rawEvents.slice(0, firstSnapshot).some((event) => event?.type === 4)
  // Standalone snapshots may omit viewport metadata. A neutral viewport keeps
  // these schematic recordings playable without reconstructing resource URLs.
  const events = firstSnapshot >= 0 && !hasMetadata
    ? [{ type: 4, timestamp: rawEvents[0]?.timestamp, data: { width: 1024, height: 768 } }, ...rawEvents]
    : rawEvents
  const budget = { nodes: 0, cspId: 100_000_001 }
  let previous = 0
  let snapshotSeen = false
  let metadataSeen = false
  const sanitized = events.map((event) => {
    if (!record(event) || !Number.isSafeInteger(event.timestamp) || event.timestamp < previous) fail('unsafe_website_replay')
    previous = event.timestamp
    const base = { type: event.type, timestamp: event.timestamp }
    if (event.type === 0 || event.type === 1) return { ...base, data: {} }
    if (event.type === 4 && replayNumber(event.data?.width, 10_000) && replayNumber(event.data?.height, 10_000)
      && event.data.width > 0 && event.data.height > 0) {
      metadataSeen = true
      return { ...base, data: { href: 'about:blank', width: event.data.width, height: event.data.height } }
    }
    if (event.type === 2 && metadataSeen && event.data?.node?.type === 0) {
      snapshotSeen = true
      return { ...base, data: { node: cleanNode(event.data.node, budget), initialOffset: { top: 0, left: 0 } } }
    }
    if (event.type === 3 && snapshotSeen) return { ...base, data: cleanIncremental(event.data, budget) }
    fail('unsafe_website_replay')
  })
  if (!snapshotSeen) fail('unsafe_website_replay')
  return { events: sanitized }
}
