import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'
import { useTemplateWorkspaceDock } from '../../composables/components/useTemplateWorkspaceDock'

const mobile = ref(false)
vi.mock('@vueuse/core', () => ({
  useMediaQuery: () => mobile,
}))

beforeEach(() => { mobile.value = false })

describe('template workspace utility docking', () => {
  it('keeps desktop controls in their original location', () => {
    const dock = useTemplateWorkspaceDock({ name: 'templates-my-templates' })
    expect(dock.isTemplateWorkspace.value).toBe(true)
    expect(dock.docked.value).toBe(false)
    expect(dock.supportTarget.value).toBe('body')
    expect(dock.adminTarget.value).toBe('body')
  })

  it.each(['home', 'templates', 'templates-slug', 'forms-create', 'admin-users'])('does not change mobile controls on %s', (name) => {
    mobile.value = true
    expect(useTemplateWorkspaceDock({ name }).docked.value).toBe(false)
  })

  it('reacts to resizing and navigation without creating a second control', () => {
    const route = reactive({ name: 'templates-my-templates' })
    const dock = useTemplateWorkspaceDock(route)
    mobile.value = true
    expect(dock.docked.value).toBe(true)
    expect(dock.supportTarget.value).toBe('#template-workspace-support-dock')
    expect(dock.adminTarget.value).toBe('#template-workspace-admin-dock')
    route.name = 'home'
    expect(dock.docked.value).toBe(false)
    expect(dock.supportTarget.value).toBe('body')
    route.name = 'templates-my-templates'
    mobile.value = false
    expect(dock.docked.value).toBe(false)
  })
})
