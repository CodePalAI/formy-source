// The quick-navigation chips of pages/templates/[slug].vue, by package. Every
// chip lives in a `const xJumpLinks = [...]` list that is one template's
// package: the page renders it only from
// `if (isXTemplate.value) { return { …, jumpLinks: xJumpLinks } }`, where
// `const isXTemplate = computed(() => legacySlug.value === '<slug>')`. The
// legacy slug is null for a Formy-owned template
// (lib/templates/legacy-template-package.js), so an owned template's package
// never renders: its chips may name sections the owned record does not have.

const CHIP = /\{\s*label:[^}]*?href:\s*'#([^']+)'\s*\}/g
const FLAG = /^const (is\w+Template) = computed\(\(\) => legacySlug\.value === '([^']+)'\)$/gm
const LIST = /^const (\w+JumpLinks) = \[\n[\s\S]*?^\]$/gm
const GATE = /if \((is\w+Template)\.value\) \{\s*return \{([\s\S]*?)\n {4}\}/g

/**
 * Every chip's anchor, with the slugs of the templates whose page can render
 * it. `slugs` is null when the page could render the chip for any template: a
 * chip outside a list, or a list the page also uses without a one-template
 * flag. The guard always checks such a chip.
 *
 * @param {string} source pages/templates/[slug].vue
 * @returns {Array<{ anchor: string, slugs: string[] | null }>}
 */
export function readJumpLinkChips(source) {
  const slugOf = new Map([...source.matchAll(FLAG)].map(([, flag, slug]) => [flag, slug]))
  const gates = new Map()
  for (const [, flag, body] of source.matchAll(GATE)) {
    for (const [, list] of body.matchAll(/\bjumpLinks: (\w+JumpLinks)\b/g)) {
      gates.set(list, [...(gates.get(list) ?? []), flag])
    }
  }

  const lists = [...source.matchAll(LIST)].map((match) => {
    const flags = gates.get(match[1]) ?? []
    const uses = source.match(new RegExp(`\\b${match[1]}\\b`, 'g')).length - 1
    const gated = flags.length > 0 && uses === flags.length && flags.every(flag => slugOf.has(flag))
    return {
      start: match.index,
      end: match.index + match[0].length,
      slugs: gated ? [...new Set(flags.map(flag => slugOf.get(flag)))] : null,
    }
  })

  return [...source.matchAll(CHIP)].map((match) => {
    const list = lists.find(({ start, end }) => match.index > start && match.index < end)
    return { anchor: match[1], slugs: list?.slugs ?? null }
  })
}

/** Whether the page can still render the chip: some template it names is not owned. */
export const chipCanRender = (chip, isOwned) => chip.slugs === null || chip.slugs.some(slug => !isOwned(slug))

/**
 * The anchors of chips the page can render that point at no rendered id.
 *
 * @param {Array<{ anchor: string, slugs: string[] | null }>} chips
 * @param {Set<string>} renderedIds
 * @param {(slug: string) => boolean} isOwned
 */
export function danglingJumpLinks(chips, renderedIds, isOwned) {
  return [...new Set(chips.filter(chip => chipCanRender(chip, isOwned)).map(chip => chip.anchor))]
    .filter(anchor => !renderedIds.has(anchor))
}
