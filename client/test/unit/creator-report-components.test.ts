import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'

const components = [
  'BackofficeCreatorActivation',
  'BackofficeCreatorActivationResults',
  'BackofficeActivationRate',
  'BackofficeReportDateFields',
  'BackofficeCreatorReportAudit',
  'BackofficeCreatorReturn',
  'BackofficeCreatorReturnResults',
  'BackofficeCreatorReturnRate',
]

// Unit-only compiler validation does not launch Nuxt or rewrite the live dev .nuxt directory.
describe('creator report SFC compilation', () => {
  it.each(components)('compiles %s with its setup bindings', (name) => {
    const filename = new URL(`../../components/backoffice/analytics/${name}.vue`, import.meta.url)
    const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename: filename.pathname })
    expect(errors).toEqual([])
    const script = compileScript(descriptor, { id: name })
    const template = compileTemplate({
      id: name,
      filename: filename.pathname,
      source: descriptor.template!.content,
      compilerOptions: { bindingMetadata: script.bindings },
    })
    expect(template.errors).toEqual([])
  })
})
