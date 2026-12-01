import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  resolve(__dirname, '../../components/open/forms/OpenCompleteForm.vue'),
  'utf8',
)

describe('OpenCompleteForm dark-mode contract', () => {
  it('passes the reactive prop ref without writing back into it', () => {
    expect(source).toContain("const darkModeRef = toRef(props, 'darkMode')")
    expect(source).toMatch(/useFormManager\(props\.form, props\.mode, \{[\s\S]*darkMode: darkModeRef/)
    expect(source).not.toContain('formManager.setDarkMode')
  })
})