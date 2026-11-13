// Just enough HCL for contract tests on infra/terraform: comments removed, and
// the bodies of blocks found by a header pattern ending in `{`.
export function hclWithoutComments(source: string) {
  return source.replace(/^\s*#.*$/gm, '')
}

export function hclBlocks(source: string, header: RegExp): string[] {
  return [...source.matchAll(header)].map((match) => {
    const open = match.index! + match[0].length - 1
    let depth = 0
    for (let i = open; i < source.length; i++) {
      if (source[i] === '{') depth++
      else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i)
    }
    throw new Error(`unbalanced block after ${match[0]}`)
  })
}
