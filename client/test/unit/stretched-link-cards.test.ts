import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

// A stretched link makes a whole card one target: an overlay covers the card,
// either the link's own ::after (`after:absolute after:inset-0`) or an
// `absolute inset-0` element inside it. An absolute box fills its nearest
// positioned ancestor, so the card has to be that ancestor. On /tools and
// /templates/survey-templates it was not: the card <li> had no `relative`,
// every card's overlay filled #app, and the last card's sat on top of the
// page, so a click almost anywhere opened the last tool or template (13 Nov
// 2026).
//
// For every stretched link in a template this checks that
// - an element from the overlay up is positioned in its static class;
// - in a v-for list, that element is the repeated item or inside it, so each
//   card stops its own overlay;
// - every other control in that card sits in a positioned element with a
//   z-index, above the overlay;
// - nothing that comes after the overlay in the card paints above it: an
//   element there that is positioned, or that moves, scales or fades (even
//   only on hover), is `pointer-events-none` or inside such an element.
//   A transform or opacity puts an element in a layer above a z-auto overlay,
//   and a click on it would open nothing.

const clientRoot = resolve(__dirname, '../..')
const SKIP = new Set(['node_modules', '.nuxt', '.output', '.data', 'dist', 'public'])

const ELEMENT = 1
const ATTRIBUTE = 6
const DIRECTIVE = 7

type TemplateNode = {
  type: number
  tag?: string
  props?: Array<{
    type: number
    name: string
    value?: { content: string }
    arg?: { content?: string }
    exp?: { content?: string }
  }>
  children?: TemplateNode[]
  branches?: TemplateNode[]
  loc: { start: { line: number } }
}

type Element = {
  node: TemplateNode
  parent: Element | null
  order: number
  end: number
  tokens: string[]
  staticTokens: string[]
  repeated: boolean
}

const LINKS = new Set(['a', 'NuxtLink', 'RouterLink', 'ULink', 'button', 'UButton'])
const CONTROLS = new Set([
  ...LINKS,
  'input',
  'select',
  'textarea',
  'summary',
  'UInput',
  'UTextarea',
  'USelect',
  'USelectMenu',
  'UCheckbox',
  'USwitch',
  'UDropdownMenu',
])
const POSITIONED = /^(relative|absolute|fixed|sticky)$/
const fillsBox = (tokens: string[], prefix: '' | 'after:' | 'before:') =>
  tokens.includes(`${prefix}absolute`)
  && tokens.some(token => token.startsWith(prefix) && /^-?inset-(?!x-|y-|s-|e-|ring|shadow)/.test(token.slice(prefix.length)))
// Positioned, or moved, scaled, rotated or faded: with no variant, or on hover or focus.
const LAYERED = /^(?:(?:group-)?(?:hover|focus|focus-visible|focus-within):|motion-safe:)*(?:relative|absolute|fixed|sticky|-?(?:translate|scale|rotate|skew)-\S+|transform|opacity-(?!100$)\S+)$/

function vueFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) vueFiles(full, found)
    else if (entry.name.endsWith('.vue')) found.push(full)
  }
  return found
}

function classTokens(node: TemplateNode) {
  const staticTokens: string[] = []
  const tokens: string[] = []
  for (const prop of node.props ?? []) {
    if (prop.type === ATTRIBUTE && prop.name === 'class' && prop.value) {
      staticTokens.push(...prop.value.content.split(/\s+/).filter(Boolean))
    }
    if (prop.type === DIRECTIVE && prop.name === 'bind' && prop.arg?.content === 'class' && prop.exp?.content) {
      for (const literal of prop.exp.content.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)) {
        tokens.push(...(literal[1] ?? literal[2] ?? literal[3]).split(/\s+/).filter(Boolean))
      }
    }
  }
  return { staticTokens, tokens: [...staticTokens, ...tokens] }
}

function elements(root: TemplateNode) {
  const all: Element[] = []
  let order = 0
  const walk = (node: TemplateNode, parent: Element | null) => {
    let next = parent
    if (node.type === ELEMENT) {
      const { staticTokens, tokens } = classTokens(node)
      const repeated = (node.props ?? []).some(prop => prop.type === DIRECTIVE && prop.name === 'for')
      next = { node, parent, order: order++, end: 0, tokens, staticTokens, repeated }
      all.push(next)
    }
    for (const child of [...(node.children ?? []), ...(node.branches ?? [])]) walk(child, next)
    if (next && next !== parent) next.end = order - 1
  }
  walk(root, null)
  return all
}

const ancestors = (element: Element | null) => {
  const chain: Element[] = []
  for (let at = element; at; at = at.parent) chain.push(at)
  return chain
}
const inside = (element: Element, box: Element) => element.order >= box.order && element.order <= box.end
const positioned = (element: Element) => element.staticTokens.some(token => POSITIONED.test(token))
const raised = (element: Element) => positioned(element) && element.staticTokens.some(token => /^-?z-/.test(token))
const clickThrough = (element: Element) => element.tokens.includes('pointer-events-none')

type StretchedLink = { file: string, line: number, overlay: string, problems: string[] }

function stretchedLinks(source: string, file: string): StretchedLink[] {
  const { descriptor } = parse(source, { filename: file })
  if (!descriptor.template?.ast) return []
  const all = elements(descriptor.template.ast as unknown as TemplateNode)
  const found: StretchedLink[] = []
  for (const element of all) {
    let control: Element | null = null
    let from: Element | null = null
    let overlay = ''
    const pseudo = (['after:', 'before:'] as const).find(prefix => fillsBox(element.tokens, prefix))
    if (pseudo) {
      control = element
      from = element
      overlay = `${pseudo}absolute`
    } else if (fillsBox(element.tokens, '')) {
      control = ancestors(element.parent).find(at => LINKS.has(at.node.tag ?? '')) ?? null
      from = element.parent
      overlay = 'absolute child'
    }
    if (!control || !from) continue

    const problems: string[] = []
    const chain = ancestors(from)
    const card = chain.find(positioned)
    const item = ancestors(control).find(at => at.repeated)
    if (!card) {
      problems.push('no positioned element holds the overlay, so it fills the page')
    } else {
      if (item && !inside(card, item)) {
        problems.push(`the positioned element (line ${card.node.loc.start.line}) holds every item of the v-for list at line ${item.node.loc.start.line}`)
      }
      const cardElements = all.filter(at => inside(at, card) && at !== card && !inside(at, control!))
      const raisedBoxes = cardElements.filter(raised)
      const underRaised = (at: Element) => raisedBoxes.some(box => inside(at, box))
      for (const other of cardElements) {
        if (CONTROLS.has(other.node.tag ?? '') && !underRaised(other)) {
          problems.push(`<${other.node.tag}> at line ${other.node.loc.start.line} sits under the overlay; put it in a positioned element with a z-index`)
        }
      }
      for (const later of cardElements) {
        if (later.order <= control.end || underRaised(later)) continue
        if (!later.tokens.some(token => LAYERED.test(token))) continue
        const passes = ancestors(later).some(at => inside(at, card) && clickThrough(at))
        if (!passes) {
          problems.push(`<${later.node.tag}> at line ${later.node.loc.start.line} paints above the overlay; make it pointer-events-none`)
        }
      }
    }
    found.push({ file, line: element.node.loc.start.line, overlay, problems })
  }
  return found
}

const files = vueFiles(clientRoot).map(path => ({ rel: relative(clientRoot, path), source: readFileSync(path, 'utf8') }))
const found = files.flatMap(({ rel, source }) => stretchedLinks(source, rel))

describe('stretched links stay inside their cards', () => {
  it('finds the stretched links it guards', () => {
    expect(files.length).toBeGreaterThan(500)
    const where = new Set(found.map(link => link.file))
    for (const file of [
      'pages/tools/index.vue',
      'pages/templates/survey-templates.vue',
      'pages/videos/index.vue',
      'components/pages/templates/TemplateGalleryCard.vue',
      'components/pages/templates/MyTemplateCard.vue',
      'components/pages/templates/IndustryHubGuide.vue',
      'components/pages/templates/Form101EmployerPacket.vue',
      'components/pages/videos/HowToVideoList.vue',
      'components/pages/videos/TemplateVideoGuides.vue',
    ]) expect(where, file).toContain(file)
  })

  it('gives every overlay a positioned card of its own, with nothing it hides', () => {
    const failing = found
      .filter(link => link.problems.length)
      .map(link => `${link.file}:${link.line} (${link.overlay}): ${link.problems.join('; ')}`)
    expect(failing).toEqual([])
  })

  it('flags the cards as they were on /tools before the fix', () => {
    const card = (li: string, open: string) => `<template><ol><li v-for="tool in tools" :key="tool.to" class="${li}">
      <h4><NuxtLink :to="tool.to">{{ tool.name }}<span class="absolute inset-0" aria-hidden="true" /></NuxtLink></h4>
      <p>{{ tool.description }}</p>
      <span class="${open}">פתיחת הכלי<UIcon name="i-lucide-arrow-left" class="group-hover:-translate-x-0.5" /></span>
    </li></ol></template>`
    const problems = (li: string, open: string) => stretchedLinks(card(li, open), 'Tools.vue').flatMap(link => link.problems)

    expect(problems('group flex', 'relative mt-5')).toEqual([
      'no positioned element holds the overlay, so it fills the page',
    ])
    expect(problems('group relative flex', 'relative mt-5')).toEqual([
      '<span> at line 4 paints above the overlay; make it pointer-events-none',
      '<UIcon> at line 4 paints above the overlay; make it pointer-events-none',
    ])
    expect(problems('group relative flex', 'mt-5')).toEqual([
      '<UIcon> at line 4 paints above the overlay; make it pointer-events-none',
    ])
    expect(problems('group relative flex', 'pointer-events-none mt-5')).toEqual([])
  })

  it('flags a list whose positioned element holds every card, and a control left under the overlay', () => {
    const list = stretchedLinks(`<template><ul class="relative"><li v-for="x in xs" :key="x.id">
      <a :href="x.href" class="after:absolute after:inset-0">{{ x.name }}</a>
    </li></ul></template>`, 'List.vue')
    expect(list.flatMap(link => link.problems)).toEqual([
      'the positioned element (line 1) holds every item of the v-for list at line 1',
    ])

    const covered = stretchedLinks(`<template><article class="relative">
      <button class="after:absolute after:inset-0">Preview</button>
      <a href="/use">Use</a>
      <div class="relative z-10"><a href="/edit">Edit</a></div>
    </article></template>`, 'Card.vue')
    expect(covered.flatMap(link => link.problems)).toEqual([
      '<a> at line 3 sits under the overlay; put it in a positioned element with a z-index',
    ])
  })
})
