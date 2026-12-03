import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const readClientFile = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')

const homeSource = readClientFile('pages/home.vue')
const formCardSource = readClientFile('components/pages/home/FormCard.vue')
const extraMenuSource = readClientFile('components/pages/forms/show/ExtraMenu.vue')
const folderRailSource = readClientFile('components/pages/home/FolderRail.vue')
const createFolderModalSource = readClientFile('components/pages/home/CreateFolderModal.vue')
const editorPageSource = readClientFile('pages/forms/create/index.vue')
const editorSource = readClientFile('components/open/forms/components/FormEditor.vue')
const editorNavbarSource = readClientFile('components/open/forms/components/FormEditorNavbar.vue')
const editorPreviewSource = readClientFile(
  'components/open/forms/components/form-components/FormEditorPreview.vue',
)
const navigationListSource = readClientFile('components/global/NavigationList.vue')
const sharedNavigationSource = readClientFile('composables/components/useSharedNavigation.js')
const formTemplateModalSource = readClientFile(
  'components/open/forms/components/templates/FormTemplateModal.vue',
)

describe('logged-in route performance contracts', () => {
  it('prefetches expensive dashboard destinations on intent instead of visibility', () => {
    expect(homeSource).toMatch(
      /:to="createFormRoute"[\s\S]*?no-prefetch/,
    )
    expect(homeSource).toContain('@pointerenter="preloadCreateForm"')
    expect(formCardSource).toMatch(
      /name: 'forms-slug-edit'[\s\S]*?prefetch-on="interaction"/,
    )
    expect(formCardSource).toMatch(
      /const submissionsRoute = computed\(\(\) => \(\{[\s\S]*?name: 'forms-slug-show-submissions'/,
    )
    expect(formCardSource.match(/:to="submissionsRoute"\s+prefetch-on="interaction"/g)).toHaveLength(2)
    expect(sharedNavigationSource).toContain("prefetchOn: 'interaction'")
    expect(sharedNavigationSource).toContain('noPrefetch: true')
    expect(navigationListSource).toContain('@pointerenter="prefetchItem(item)"')
    expect(navigationListSource).toContain('preloadRouteComponents(item.to)')
  })

  it('does not issue standalone folder reads from mutation-only dashboard components', () => {
    expect(folderRailSource).toContain("useFolders(toRef(props, 'workspaceId'), { enabled: false })")
    expect(createFolderModalSource).toContain("useFolders(toRef(props, 'workspaceId'), { enabled: false })")
  })

  it('does not fetch the workspace form list just to open an existing form', () => {
    expect(editorPageSource).not.toContain('useFormsList(workspaceId')
  })

  it('defers closed editor panels until the user opens them', () => {
    expect(editorSource).toContain("import('./form-components/FormCustomization.vue')")
    expect(editorSource).toContain("import('./form-components/FormEditorSidebar.vue')")
    expect(editorSource).toContain('<FormEditorSidebar v-if="hasLoadedInspector"')
    expect(editorNavbarSource).toContain(
      "import('~/components/open/forms/components/form-components/FormSettingsModal.vue')",
    )
    expect(editorNavbarSource).toContain('v-if="hasLoadedSettingsModal"')
    expect(editorPreviewSource).toContain(':form="previewForm"')
    expect(editorPreviewSource).toContain('workingFormStore.mutationRevision')
    expect(editorPreviewSource).toContain('workingFormStore.historySessionId')
    expect(editorPreviewSource).toContain('reconcilePreviewSnapshot(previewForm.value, snapshot)')
    expect(editorPreviewSource).toContain('setTimeout(refreshPreviewForm, 100)')
    expect(editorPreviewSource).toContain(
      'watch(() => workingFormStore.contentRevision, refreshConfirmedPreview)',
    )
    expect(editorPreviewSource).toContain(
      'function refreshConfirmedPreview() {\n  refreshPreviewForm()\n}',
    )
  })

  it('defers form-card modals until their menu actions are used', () => {
    expect(extraMenuSource).toContain(
      'import("../../../open/forms/components/templates/FormTemplateModal.vue")',
    )
    expect(extraMenuSource).toContain(
      'import("../../../open/forms/components/FormWorkspaceModal.vue")',
    )
    expect(extraMenuSource).toContain('hasLoadedTemplateModal.value = true')
    expect(extraMenuSource).toContain('hasLoadedWorkspaceModal.value = true')
    expect(formTemplateModalSource).toMatch(
      /watch\(isOpen,[\s\S]*?\}, \{ immediate: true \}\)/,
    )
  })
})
