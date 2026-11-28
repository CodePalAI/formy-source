import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

// @nuxt/icon in CSS mode writes an icon's mask rule into the page only when
// <UIcon> or <Icon> renders that icon. A hand-written
// <span class="iconify i-lucide:check">, or a bare i-lucide:check class, gets
// no rule of its own, so unless the component rendered the same icon on that
// page it was an empty box (the client icon bundle holds icon data, not CSS).
// In November 2026 that left 4,506 blank icons on 137 public pages. Render
// every icon through <UIcon name="i-lucide-check" />, which brings its own CSS
// rule.

const clientRoot = resolve(__dirname, '../..')
const SKIP = new Set(['node_modules', '.nuxt', '.output', '.data', 'dist', 'public'])
const ICONIFY_TOKEN = /(?<![\w@/:.-])iconify(?![\w/-])/
const RAW_ICON_CLASS = /(?<![\w:-])i-(?:bxl|cib|clarity|devicon|heroicons|ic|ix|lucide|material-symbols|octicon|tabler|opnform)[:-]/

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
  loc: { start: { line: number }, source: string }
}

function vueFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) vueFiles(full, found)
    else if (entry.name.endsWith('.vue')) found.push(full)
  }
  return found
}

function classBindings(node: TemplateNode): string[] {
  const values: string[] = []
  for (const prop of node.props ?? []) {
    if (prop.type === ATTRIBUTE && prop.name === 'class' && prop.value) values.push(prop.value.content)
    if (prop.type === DIRECTIVE && prop.name === 'bind' && prop.arg?.content === 'class' && prop.exp?.content) {
      values.push(prop.exp.content)
    }
    if (prop.type === DIRECTIVE && prop.name === 'bind' && !prop.arg && prop.exp?.content && ICONIFY_TOKEN.test(prop.exp.content)) {
      values.push(prop.exp.content)
    }
  }
  return values
}

function rawIconifyElements(node: TemplateNode, file: string, offenders: string[]) {
  if (node.type === ELEMENT && classBindings(node).some(value => ICONIFY_TOKEN.test(value) || RAW_ICON_CLASS.test(value))) {
    offenders.push(`${file}:${node.loc.start.line} ${node.loc.source.replace(/\s+/g, ' ').slice(0, 160)}`)
  }
  for (const child of node.children ?? []) rawIconifyElements(child, file, offenders)
}

const files = vueFiles(clientRoot).map(path => ({
  rel: relative(clientRoot, path),
  descriptor: parse(readFileSync(path, 'utf8'), { filename: path }).descriptor,
}))

describe('icons render through UIcon', () => {
  it('scans the client components and pages', () => {
    expect(files.length).toBeGreaterThan(500)
    expect(files.some(({ rel }) => rel === 'pages/templates/israeli-government-forms.vue')).toBe(true)
  })

  it('has no element whose class or :class names the iconify class', () => {
    const offenders: string[] = []
    for (const { rel, descriptor } of files) {
      if (descriptor.template?.ast) rawIconifyElements(descriptor.template.ast as unknown as TemplateNode, rel, offenders)
    }
    expect(offenders, 'Use <UIcon name="i-lucide-…" /> instead of a raw iconify element').toEqual([])
  })

  it('builds no iconify class string in a script block', () => {
    const offenders: string[] = []
    for (const { rel, descriptor } of files) {
      for (const block of [descriptor.script, descriptor.scriptSetup]) {
        if (!block) continue
        block.content.split('\n').forEach((line, index) => {
          if (ICONIFY_TOKEN.test(line)) offenders.push(`${rel}:${block.loc.start.line + index} ${line.trim()}`)
        })
      }
    }
    expect(offenders, 'Pass the icon name to <UIcon :name> instead of composing an iconify class').toEqual([])
  })

  it('catches the patterns it guards against', () => {
    const sample = parse(`<template>
  <div>
    <span class="iconify i-lucide:check h-4 w-4" aria-hidden="true" />
    <span :class="['iconify h-5 w-5', item.icon]" />
    <span class="h-4 w-4" :class="copied ? 'iconify i-lucide:check' : 'iconify i-lucide:copy'" />
    <span class="i-lucide:check h-4 w-4" />
    <span v-bind="{ class: 'iconify i-lucide:x' }" />
    <UIcon name="i-lucide-check" class="h-4 w-4" aria-hidden="true" />
    <p class="text-sm">Powered by @iconify/json and iconify-icon</p>
  </div>
</template>`, { filename: 'Sample.vue' }).descriptor
    const offenders: string[] = []
    rawIconifyElements(sample.template!.ast as unknown as TemplateNode, 'Sample.vue', offenders)
    expect(offenders.map(line => line.split(' ')[0])).toEqual(['Sample.vue:3', 'Sample.vue:4', 'Sample.vue:5', 'Sample.vue:6', 'Sample.vue:7'])
    expect(ICONIFY_TOKEN.test("import icons from '@iconify-json/lucide/icons.json'")).toBe(false)
    expect(ICONIFY_TOKEN.test("const icon = 'iconify i-lucide:check'")).toBe(true)
    expect(ICONIFY_TOKEN.test("el.querySelector('.iconify')")).toBe(false)
  })
})
