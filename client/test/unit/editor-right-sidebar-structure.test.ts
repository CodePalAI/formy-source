import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sidebarSource = readFileSync(
  resolve(__dirname, '../../components/open/editors/EditorRightSidebar.vue'),
  'utf8',
)

describe('EditorRightSidebar structural contract', () => {
  it('renders the heavy inspector directly instead of through a root transition', () => {
    expect(sidebarSource).toMatch(/<div\s+v-if="show"/)
    expect(sidebarSource).not.toMatch(/<Transition[^>]*>[\s\S]*?v-if="show"/)
    expect(sidebarSource).not.toMatch(/editor-sidebar-enter-from/)
  })

  it('runs overlay focus setup when the lazy sidebar mounts already open', () => {
    expect(sidebarSource).toMatch(
      /watch\(\(\) => props\.show, \(open\) => \{[\s\S]*?^\}, \{ immediate: true \}\)$/m,
    )
    expect(sidebarSource).toContain('nextTick(focusInsidePanel)')
    expect(sidebarSource).toMatch(
      /onMounted\(\(\) => \{[\s\S]*?props\.show[\s\S]*?focusInsidePanel\(\)/,
    )
  })
})