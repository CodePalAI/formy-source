import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const userWorkspacesSource = readFileSync(
  resolve(__dirname, '../../components/pages/admin/UserWorkspaces.vue'),
  'utf8',
)
const lookupPageSource = readFileSync(
  resolve(__dirname, '../../pages/admin/lookup.vue'),
  'utf8',
)

/**
 * `/moderator/fetch-user/{identifier}` returns `workspaces` as a sibling of
 * `user`, and the lookup page merges the two. Child actions (block, 2FA)
 * re-emit only the bare user row, so anything that assumes the merged shape
 * survives has to tolerate the key being absent.
 */
describe('admin lookup workspaces panel', () => {
  it('never slices the workspaces prop without a fallback', () => {
    expect(userWorkspacesSource).not.toContain('props.user.workspaces.slice')
    expect(userWorkspacesSource).toContain('props.user?.workspaces ?? []')
  })

  it('paginates the same list it renders', () => {
    // The pager used to read a `ref([])` that was never populated, so it never
    // appeared for users with more workspaces than fit on one page.
    expect(userWorkspacesSource).not.toContain('const workspaces = ref([])')
    expect(userWorkspacesSource).toContain('workspaces.value.slice(')
  })

  it('keeps the workspaces list when a child re-emits the user', () => {
    // The page now holds `workspaces` in its own slot rather than folded into
    // the user object, so a child emitting a bare user row cannot drop it.
    // The merge must stay a merge — reassigning `profile.user = updatedUser`
    // would still discard whatever else the row is missing.
    expect(lookupPageSource).not.toMatch(/function onUserUpdate\(updatedUser\) \{\s*profile\.user = updatedUser\s*\}/)
    expect(lookupPageSource).toContain('profile.user = { ...profile.user, ...updatedUser }')
    expect(lookupPageSource).toContain('const workspaces = computed(() => profile.workspaces ?? [])')
  })
})
