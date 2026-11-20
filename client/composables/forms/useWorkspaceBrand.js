import { computed } from 'vue'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { applyWorkspaceBrand } from '~/lib/forms/workspace-brand.js'
import { workspaceHasPlanFeature } from '~/lib/plan/feature-gates.js'

/**
 * The workspace brand as the editor and the dashboard resolve it for their
 * own previews and printouts. Respondents and server PDFs get the same
 * result from the API (`FormBrand`), so nothing here is ever saved: the
 * editor always stores the form's own values.
 *
 * A form whose workspace is not in the signed-in user's list (a public page,
 * a shared link) is returned untouched, because the API already resolved it.
 *
 * The workspaces come from `useCurrentWorkspace`, like every other editor
 * surface, so a caller needs no more context than they do.
 */
export function useWorkspaceBrand() {
  const { current, workspaces } = useCurrentWorkspace()

  const list = computed(() => {
    const all = Array.isArray(workspaces?.value) ? workspaces.value : []
    if (all.length) return all
    return current?.value ? [current.value] : []
  })

  const workspaceFor = (form) => {
    const id = form?.workspace_id ?? form?.workspace?.id ?? current?.value?.id
    if (id === null || id === undefined) return null
    return list.value.find(workspace => String(workspace?.id) === String(id)) || null
  }

  /** May the form's owner print a letterhead (`remove_branding`, Lite and up)? */
  const letterheadAllowedFor = (form, workspace = workspaceFor(form)) => (
    Boolean(workspace) && workspaceHasPlanFeature(workspace, 'remove_branding')
  )

  /** The form as respondents and the PDF see it. Never mutates `form`. */
  const brandForm = (form) => {
    const workspace = workspaceFor(form)
    if (!form || !workspace) return form
    return applyWorkspaceBrand(form, workspace.brand ?? null, {
      letterheadAllowed: letterheadAllowedFor(form, workspace),
    })
  }

  /** Changes whenever the brand a form would wear changes (for watchers). */
  const brandKeyFor = (form) => {
    const workspace = workspaceFor(form)
    if (!workspace) return ''
    return JSON.stringify([workspace.id, workspace.brand ?? null, letterheadAllowedFor(form, workspace)])
  }

  return { workspaces: list, workspaceFor, letterheadAllowedFor, brandForm, brandKeyFor }
}
