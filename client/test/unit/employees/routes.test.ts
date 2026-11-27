import { describe, expect, it } from 'vitest'
import { isEmployeePortalPage } from '~/lib/employees/routes.js'
import { isCredentialPath } from '~/lib/privacy/credential-routes.js'

describe('employee portal privacy', () => {
  it('treats a hire link as private and as a credential', () => {
    expect(isEmployeePortalPage('/k/abc123?step=4')).toBe(true)
    expect(isEmployeePortalPage('/K/abc123')).toBe(true)
    expect(isCredentialPath('/k/abc123')).toBe(true)
    expect(isCredentialPath('/employee-portal/abc123/items/1')).toBe(true)
  })

  it('leaves other pages alone', () => {
    expect(isEmployeePortalPage('/k')).toBe(false)
    expect(isEmployeePortalPage('/kits/abc')).toBe(false)
    expect(isEmployeePortalPage('/employees')).toBe(false)
  })
})
