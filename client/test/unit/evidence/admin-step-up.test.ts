import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SECURITY_KEY_ERRORS, useAdminStepUp } from '../../../composables/useAdminStepUp.js'
import { evidenceApi } from '../../../api/evidence.js'
import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import he from '../../../i18n/lang/he.json'
import en from '../../../i18n/lang/en.json'

vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}))

vi.mock('../../../api/evidence.js', () => ({
  evidenceApi: {
    admin: {
      stepUpOptions: vi.fn(),
      stepUpVerify: vi.fn(),
      securityKeyOptions: vi.fn(),
      registerSecurityKey: vi.fn(),
    },
  },
}))

describe('useAdminStepUp', () => {
  beforeEach(() => vi.clearAllMocks())

  it('performs step-up and reuses the same payload for the action', async () => {
    const payload = { reason_code: 'maintenance', note: 'planned' }
    evidenceApi.admin.stepUpOptions.mockResolvedValue({ challenge_id: 'c1', options: { challenge: 'x' } })
    startAuthentication.mockResolvedValue({ id: 'cred' })
    evidenceApi.admin.stepUpVerify.mockResolvedValue({ step_up_id: 's1' })
    const action = vi.fn().mockResolvedValue({ ok: true })

    const result = await useAdminStepUp().withStepUp('pause', payload, action)

    expect(evidenceApi.admin.stepUpOptions).toHaveBeenCalledWith({ purpose: 'pause', payload })
    expect(action).toHaveBeenCalledWith({ ...payload, step_up_id: 's1' })
    expect(result).toEqual({ ok: true })
  })

  it('normalizes cancellation', async () => {
    evidenceApi.admin.stepUpOptions.mockResolvedValue({ challenge_id: 'c1', options: {} })
    startAuthentication.mockRejectedValue(Object.assign(new Error('cancel'), { name: 'NotAllowedError' }))
    await expect(useAdminStepUp().stepUp('pause', {})).rejects.toThrow('admin.signing_service.step_up.errors.cancelled')
  })

  it('normalizes missing key', async () => {
    evidenceApi.admin.stepUpOptions.mockRejectedValue({ data: { code: 'no_security_key' } })
    await expect(useAdminStepUp().stepUp('pause', {})).rejects.toThrow('admin.signing_service.step_up.errors.no_key')
  })

  it('normalizes restart, throttling, unavailable, not ready and delayed step-up responses', async () => {
    for (const [code, key] of [
      ['step_up_required', 'restart'],
      ['too_many_attempts', 'too_many_attempts'],
      ['plane_unreachable', 'plane_unreachable'],
      ['not_ready', 'not_ready'],
      ['change_delayed', 'change_delayed'],
    ]) {
      evidenceApi.admin.stepUpOptions.mockRejectedValueOnce({ response: { status: 403, data: { code } } })
      await expect(useAdminStepUp().stepUp('pause', {})).rejects.toMatchObject({
        i18nKey: `admin.signing_service.step_up.errors.${key}`,
      })
    }
  })

  it('registers a key with WebAuthn registration', async () => {
    evidenceApi.admin.securityKeyOptions.mockResolvedValue({ challenge_id: 'r1', options: {} })
    startRegistration.mockResolvedValue({ id: 'new' })
    evidenceApi.admin.registerSecurityKey.mockResolvedValue({ id: 1 })
    await useAdminStepUp().registerSecurityKey({ name: 'Ops key', password: 'secret' })
    expect(evidenceApi.admin.registerSecurityKey).toHaveBeenCalledWith({ challenge_id: 'r1', name: 'Ops key', credential: { id: 'new' } })
  })

  it('steps up with an existing key before registering a second key', async () => {
    evidenceApi.admin.securityKeyOptions
      .mockRejectedValueOnce({ response: { status: 403, data: { code: 'step_up_required', purpose: 'security_key.add' } } })
      .mockResolvedValueOnce({ challenge_id: 'r2', options: {} })
    evidenceApi.admin.stepUpOptions.mockResolvedValue({ challenge_id: 'c1', options: {} })
    startAuthentication.mockResolvedValue({ id: 'old-key' })
    evidenceApi.admin.stepUpVerify.mockResolvedValue({ step_up_id: 's9' })
    startRegistration.mockResolvedValue({ id: 'new' })
    evidenceApi.admin.registerSecurityKey.mockResolvedValue({ id: 2 })

    await useAdminStepUp().registerSecurityKey({ name: 'Backup key', password: 'secret' })

    expect(evidenceApi.admin.stepUpOptions).toHaveBeenCalledWith({ purpose: 'security_key.add', payload: {} })
    expect(evidenceApi.admin.securityKeyOptions).toHaveBeenNthCalledWith(1, { password: 'secret' })
    expect(evidenceApi.admin.securityKeyOptions).toHaveBeenNthCalledWith(2, { password: 'secret', step_up_id: 's9' })
    expect(evidenceApi.admin.registerSecurityKey).toHaveBeenCalledWith({ challenge_id: 'r2', name: 'Backup key', credential: { id: 'new' } })
  })

  it('does not step up for other registration refusals', async () => {
    evidenceApi.admin.securityKeyOptions.mockRejectedValueOnce({ response: { status: 403, data: { code: 'step_up_required' } } })
    await expect(useAdminStepUp().registerSecurityKey({ name: 'Ops key', password: 'secret' })).rejects.toMatchObject({
      i18nKey: 'admin.signing_service.step_up.errors.restart',
    })
    expect(evidenceApi.admin.stepUpOptions).not.toHaveBeenCalled()
  })

  it('explains a key still in its cooling-off period and actions only the operator may take', async () => {
    evidenceApi.admin.stepUpOptions.mockRejectedValueOnce({ response: { status: 409, data: { code: 'security_key_cooling_off', not_before: '2026-10-09T08:00:00.000000Z' } } })
    await expect(useAdminStepUp().stepUp('resume', {})).rejects.toMatchObject({
      i18nKey: 'admin.signing_service.step_up.errors.security_key_cooling_off',
      notBefore: '2026-10-09T08:00:00.000000Z',
    })
    evidenceApi.admin.stepUpOptions.mockRejectedValueOnce({ response: { status: 409, data: { code: 'operator_required' } } })
    await expect(useAdminStepUp().stepUp('resume', {})).rejects.toMatchObject({
      i18nKey: 'admin.signing_service.step_up.errors.operator_required',
    })
    for (const code of ['security_key_cooling_off', 'operator_required']) {
      expect((he as any).admin.signing_service.step_up.errors[code], `he:${code}`).toBeTruthy()
      expect((en as any).admin.signing_service.step_up.errors[code], `en:${code}`).toBeTruthy()
    }
    expect((he as any).admin.signing_service.step_up.errors.security_key_cooling_off).toContain('{not_before}')
    expect((en as any).admin.signing_service.step_up.errors.security_key_cooling_off).toContain('{not_before}')
  })

  it('gives each security key registration refusal its own translated message', async () => {
    const failingField = { two_factor_required: 'password', password_incorrect: 'password', invalid_challenge: 'challenge_id', invalid_attestation: 'credential' } as Record<string, string>
    evidenceApi.admin.securityKeyOptions.mockResolvedValue({ challenge_id: 'r1', options: {} })
    startRegistration.mockResolvedValue({ id: 'new' })
    for (const code of SECURITY_KEY_ERRORS) {
      const refusal = { response: { status: 422, data: { message: code, errors: { [failingField[code]]: [code] } } } }
      if (failingField[code] === 'password') evidenceApi.admin.securityKeyOptions.mockRejectedValueOnce(refusal)
      else evidenceApi.admin.registerSecurityKey.mockRejectedValueOnce(refusal)
      await expect(useAdminStepUp().registerSecurityKey({ name: 'Ops key', password: 'secret' })).rejects.toMatchObject({
        i18nKey: `admin.signing_service.security_keys.errors.${code}`,
      })
      expect((he as any).admin.signing_service.security_keys.errors[code], `he:${code}`).toBeTruthy()
      expect((en as any).admin.signing_service.security_keys.errors[code], `en:${code}`).toBeTruthy()
    }
  })

  it('keeps other validation errors instead of reporting them as not ready', async () => {
    const validation = { response: { status: 422, data: { message: 'The scope ref field is required.', errors: { scope_ref: ['The scope ref field is required.'] } } } }
    evidenceApi.admin.stepUpOptions.mockResolvedValue({ challenge_id: 'c1', options: {} })
    startAuthentication.mockResolvedValue({ id: 'cred' })
    evidenceApi.admin.stepUpVerify.mockResolvedValue({ step_up_id: 's1' })
    await expect(useAdminStepUp().withStepUp('hold.place', {}, vi.fn().mockRejectedValue(validation))).rejects.toBe(validation)

    evidenceApi.admin.stepUpOptions.mockRejectedValueOnce({ response: { status: 422, data: {} } })
    await expect(useAdminStepUp().stepUp('resume', {})).rejects.toMatchObject({ i18nKey: 'admin.signing_service.step_up.errors.not_ready' })
  })
})
