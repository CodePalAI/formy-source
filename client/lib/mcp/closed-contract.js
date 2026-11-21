import { mcpError } from './errors.js'

export function assertShape(condition) {
  if (!condition) throw mcpError('invalid_response')
}

export function closedRecord(value, keys) {
  assertShape(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)))
}

export function boundedInteger(value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum
}

export function matchesEntire(value, pattern) {
  return typeof value === 'string' && pattern.exec(value)?.[0] === value
}

export function isMcpFieldReference(value) {
  return typeof value === 'string' && value.length <= 202
    && matchesEntire(value, /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}(?:::[A-Za-z0-9][A-Za-z0-9_-]{0,99})?$/)
}

export function boundedText(value, maximum, minimum = 0) {
  assertShape(typeof value === 'string' && value.length <= maximum * 2)
  const characters = Array.from(value)
  assertShape(characters.length >= minimum && characters.length <= maximum)
  assertShape(characters.every(character => character.codePointAt(0) < 0xd800 || character.codePointAt(0) > 0xdfff))
  return value
}

export function uniqueList(value, maximum, valid) {
  assertShape(Array.isArray(value) && value.length <= maximum
    && value.every(item => valid(item)) && new Set(value).size === value.length)
  return [...value]
}

export function jsonBytes(value) {
  // The server's JSON encoder escapes Unicode line and paragraph separators.
  const json = JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  return new TextEncoder().encode(json).length
}

export function assertJsonBudget(value) {
  let nodes = 0
  function visit(current) {
    assertShape(++nodes <= 10000)
    if (Array.isArray(current)) current.forEach(visit)
    else if (current && typeof current === 'object') {
      Object.entries(current).forEach(([key, child]) => { visit(key); visit(child) })
    }
  }
  visit(value)
  assertShape(jsonBytes(value) <= 65536)
}

export function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze)
    Object.freeze(value)
  }
  return value
}
