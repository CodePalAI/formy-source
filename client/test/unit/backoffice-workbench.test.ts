import { describe, expect, it } from 'vitest'
import { isEmailWorkbench, usesWorkbenchTools } from '../../lib/backoffice/workbench.js'

describe('route-owned admin workbench tools', () => {
  it.each(['/admin/emails', '/admin/emails/broadcasts/new', '/admin/emails/templates/example', '/admin/emails/suppressions'])(
    'keeps floating utilities out of %s',
    (path) => {
      expect(isEmailWorkbench({ path })).toBe(true)
      expect(usesWorkbenchTools({ path })).toBe(true)
    },
  )

  it('retains the users workbench opt-in without changing other admin routes', () => {
    expect(usesWorkbenchTools({ path: '/admin/users', meta: { adminUsersWorkbench: true } })).toBe(true)
    expect(isEmailWorkbench({ path: '/admin/users' })).toBe(false)
  })

  it.each(['/admin', '/admin/lookup', '/admin/emails-archive', '/templates/my-templates', '/forms/example'])(
    'preserves other route-specific utility behavior on %s',
    (path) => { expect(usesWorkbenchTools({ path })).toBe(false) },
  )
})
