/**
 * The Formy asterisk, vector-redrawn from `/img/logo-96.png`.
 *
 * Copied from `public/img/social-preview.svg`, which already carries the mark
 * as a path. Its box runs -1..121 by 0..128 and it turns about (60, 64), which
 * is why every consumer draws it in the symmetric box `-8 -4 136 136`.
 *
 * Shared by the 2D mark (an SVG and a CSS mask) and the 3D mark (extruded from
 * the same outline), so the two can never drift apart: the fallback that shows
 * while WebGL loads is the same shape the scene then lights.
 */
export const MARK_PATH = 'M60 0 C68 0 75 6 76 14 L78 42 L100 26 C107 21 117 23 121 30 C125 38 123 47 116 51 L94 64 L116 77 C123 82 125 91 121 98 C117 105 107 107 100 102 L78 86 L76 114 C75 122 68 128 60 128 C52 128 45 122 44 114 L42 86 L20 102 C13 107 3 105 -1 98 C-5 91 -3 82 4 77 L26 64 L4 51 C-3 47 -5 38 -1 30 C3 23 13 21 20 26 L42 42 L44 14 C45 6 52 0 60 0 Z'

export const MARK_CENTER = { x: 60, y: 64 }
export const MARK_SIZE = 128

/**
 * The path as a flat list of absolute commands. Only `M`, `L`, `C` and `Z`
 * occur in the mark, so that is all this reads.
 */
export function parseMarkPath(d = MARK_PATH) {
  const tokens = d.match(/[MLCZ]|-?\d*\.?\d+/g) || []
  const commands = []
  let i = 0
  while (i < tokens.length) {
    const type = tokens[i++]
    const arity = { M: 2, L: 2, C: 6, Z: 0 }[type]
    if (arity === undefined) break
    const args = tokens.slice(i, i + arity).map(Number)
    i += arity
    commands.push({ type, args })
  }
  return commands
}
