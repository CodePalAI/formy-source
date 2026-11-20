import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

// Until Vue hydrates a public form, the page is the server's HTML: a <form> of named inputs with no
// submit handler. Enter in a field, or a press on its submit button, then submitted it natively: a
// GET that reloaded the page with the typed answers, or the form password, in its URL.
// `method="dialog"` turns that submit into a no-op outside a <dialog>, and `@submit.prevent` takes
// every submit once hydrated. Browser proof: test/e2e/public-form-prehydration-submit.spec.ts.
const root = new URL('../../', import.meta.url)
const ELEMENT = 1
const ATTRIBUTE = 6
const DIRECTIVE = 7

function rootForm(path: string) {
  const ast = parse(readFileSync(new URL(path, root), 'utf8')).descriptor.template?.ast
  const elements = (ast?.children || []).filter((node: any) => node.type === ELEMENT)
  expect(elements).toHaveLength(1)
  return elements[0] as any
}

const modifierNames = (directive: any) => (directive?.modifiers || [])
  .map((modifier: any) => (typeof modifier === 'string' ? modifier : modifier.content))

describe.each([
  'components/open/forms/OpenForm.vue',
  'components/open/forms/OpenFormFocused.vue',
])('%s', (path) => {
  const form = rootForm(path)

  it('renders its root form with the static dialog method', () => {
    expect(form.tag).toBe('form')
    const method = form.props.filter((prop: any) => prop.name === 'method'
      || (prop.type === DIRECTIVE && prop.arg?.content === 'method'))
    expect(method).toHaveLength(1)
    expect(method[0].type).toBe(ATTRIBUTE)
    expect(method[0].value?.content).toBe('dialog')
  })

  it('cancels every submit once hydrated', () => {
    const submit = form.props.filter((prop: any) => prop.type === DIRECTIVE
      && prop.name === 'on' && prop.arg?.content === 'submit')
    expect(submit).toHaveLength(1)
    expect(modifierNames(submit[0])).toContain('prevent')
  })

  it('declares no action that a native submit could navigate to', () => {
    expect(form.props.some((prop: any) => prop.name === 'action'
      || (prop.type === DIRECTIVE && prop.arg?.content === 'action'))).toBe(false)
  })
})
