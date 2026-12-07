const BLOCKED = new Set(['script', 'style', 'link', 'meta', 'iframe', 'object', 'embed', 'img', 'video', 'audio', 'canvas', 'svg', 'input', 'textarea', 'select', 'option'])
const NUMERIC_ATTRIBUTES = new Set(['width', 'height', 'colspan', 'rowspan'])

function attributes(values = {}) {
  const result = {}
  for (const key of NUMERIC_ATTRIBUTES) {
    if (/^\d{1,4}$/.test(String(values[key] ?? ''))) result[key] = String(values[key])
  }
  return result
}

function node(value, budget) {
  if (!value || !Number.isInteger(value.id) || --budget.remaining < 0) throw new Error('Replay node budget exceeded')
  const base = { id: value.id, type: value.type }
  if (value.type === 0) return { ...base, childNodes: (value.childNodes || []).map(child => node(child, budget)) }
  if (value.type === 1) return { ...base, name: 'html', publicId: '', systemId: '' }
  if (value.type === 3) return { ...base, textContent: '***' }
  if (value.type !== 2) return { ...base, type: 3, textContent: '' }
  const tag = String(value.tagName).toLowerCase()
  if (!/^[a-z][a-z0-9-]{0,30}$/.test(tag) || BLOCKED.has(tag)) {
    return { ...base, tagName: 'div', attributes: {}, childNodes: [] }
  }
  return {
    ...base, tagName: tag, attributes: attributes(value.attributes),
    childNodes: (value.childNodes || []).map(child => node(child, budget)),
  }
}

function point(data) {
  return { x: Math.max(0, Math.min(100000, Number(data.x) || 0)), y: Math.max(0, Math.min(100000, Number(data.y) || 0)) }
}

/** Rebuild all retained shapes; blacklist-only masking misses DOM attributes. */
export function sanitizeReplayEvent(event, path) {
  if (!event || !Number.isFinite(event.timestamp)) return null
  const base = { type: event.type, timestamp: event.timestamp }
  const data = event.data || {}
  if (event.type === 4) {
    return { ...base, data: { href: path, width: Math.min(10000, Number(data.width) || 0), height: Math.min(10000, Number(data.height) || 0) } }
  }
  if (event.type === 2) {
    return { ...base, data: { node: node(data.node, { remaining: 2000 }), initialOffset: { left: 0, top: 0 } } }
  }
  if (event.type !== 3) return null
  if (data.source === 0) {
    const budget = { remaining: 2000 }
    return { ...base, data: {
      source: 0,
      texts: (data.texts || []).map(item => ({ id: item.id, value: '***' })),
      attributes: (data.attributes || []).map(item => ({ id: item.id, attributes: attributes(item.attributes) })),
      removes: (data.removes || []).map(item => ({ id: item.id, parentId: item.parentId })),
      adds: (data.adds || []).map(item => ({
        parentId: item.parentId, nextId: item.nextId ?? null, node: node(item.node, budget),
      })),
    } }
  }
  if (data.source === 2 && data.type === 2) {
    return { ...base, data: { source: 2, type: 2, id: data.id, ...point(data) } }
  }
  if (data.source === 3) return { ...base, data: { source: 3, id: data.id, ...point(data) } }
  if (data.source === 4) {
    return { ...base, data: { source: 4, width: Math.min(10000, Number(data.width) || 0), height: Math.min(10000, Number(data.height) || 0) } }
  }
  return null
}
