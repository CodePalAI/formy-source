import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from '@babel/parser'
import { parse as parseSfc } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
const files = [
  ...['pages/features', 'pages/tools'].flatMap(directory => (
    readdirSync(resolve(root, directory))
      .filter(file => file.endsWith('.vue'))
      .map(file => `${directory}/${file}`)
  )),
  'data/seo/blog-posts.js',
  'data/seo/solution-pages.js',
  'data/seo/comparison-pages.js',
]

describe('public SEO copy is plain text, not HTML-encoded text', () => {
  it.each(files)('%s does not print escaped punctuation into text or structured data', (file) => {
    const source = readFileSync(resolve(root, file), 'utf8')
    const descriptor = file.endsWith('.vue') ? parseSfc(source).descriptor : null
    const script = descriptor?.scriptSetup || descriptor?.script
    const tokens = parse(script?.content || source, { sourceType: 'module', tokens: true }).tokens || []
    const escapedText = tokens
      .filter(token => token.type.label === 'string' && /&(?:mdash|ndash|quot|ldquo|rdquo|lsquo|rsquo);/.test(token.value))
      .map(token => token.value)

    expect(escapedText).toEqual([])
  })
})
