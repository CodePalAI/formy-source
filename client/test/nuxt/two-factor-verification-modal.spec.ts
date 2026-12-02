import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import TwoFactorVerificationModal from '~/components/pages/auth/TwoFactorVerificationModal.vue'

// Mock the API
vi.mock('~/api/auth', () => ({
  authApi: {
    twoFactor: {
      verify: vi.fn(),
    },
  },
}))

describe('TwoFactorVerificationModal', () => {
  let authApi

  beforeEach(async () => {
    // Import mocked API
    const apiModule = await import('~/api/auth')
    authApi = apiModule.authApi
    
    // Reset mocks
    vi.clearAllMocks()
    vi.stubGlobal('useI18n', () => ({
      t: (key) => ({
        'auth.login.two_factor_title': 'אימות דו-שלבי',
        'auth.login.two_factor_subtitle': 'הזינו את הקוד מאפליקציית האימות.',
        'auth.login.two_factor_code': 'קוד אימות',
        'auth.login.two_factor_recovery_code': 'קוד שחזור',
        'auth.login.two_factor_recovery_placeholder': 'קוד שחזור בן 8 תווים',
        'auth.login.two_factor_verify_recovery': 'אימות קוד שחזור',
        'auth.login.two_factor_cancel': 'ביטול וחזרה להתחברות',
        'auth.login.two_factor_use_code': 'שימוש בקוד אימות',
        'auth.login.two_factor_recovery': 'השתמשו בקוד שחזור',
        'auth.login.two_factor_code_invalid': 'הזינו קוד בן 6 ספרות.',
        'auth.login.two_factor_recovery_invalid': 'הזינו קוד שחזור בן 8 תווים.',
        'auth.login.two_factor_expired': 'סשן ההתחברות פג. חזרו להתחברות ונסו שוב.',
        'auth.login.two_factor_network_error': 'לא ניתן לאמת את הקוד כרגע. בדקו את החיבור ונסו שוב.',
      })[key] || key,
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const createWrapper = (props = {}) => {
    return mount(TwoFactorVerificationModal, {
      props: {
        show: true,
        pendingAuthToken: 'test-token-123',
        ...props,
      },
      global: {
        stubs: {
          UModal: {
            template: '<div class="modal"><slot name="header" /><slot name="body" /><slot name="footer" /></div>',
            props: ['open', 'dismissible'],
          },
          UAlert: {
            template: '<div class="alert" v-if="description">{{ description }}</div>',
            props: ['color', 'variant', 'description'],
          },
          UButton: {
            template: '<button><slot /></button>',
            props: ['variant', 'size', 'color', 'block', 'loading'],
            emits: ['click'],
          },
          UIcon: true,
          TextInput: {
            template: '<input data-testid="recovery-input" />',
            props: ['modelValue', 'label', 'placeholder'],
            emits: ['update:modelValue', 'keyup.enter'],
          },
          VTransition: {
            template: '<div><slot /></div>',
            props: ['name'],
          },
        },
      },
    })
  }

  describe('Rendering', () => {
    it('should render modal when show is true and pendingAuthToken exists', () => {
      const wrapper = createWrapper()
      expect(wrapper.exists()).toBe(true)
      expect(wrapper.find('.modal').exists()).toBe(true)
    })

    it('should render modal when show is false', () => {
      const wrapper = createWrapper({ show: false })
      expect(wrapper.exists()).toBe(true)
    })

    it('should render modal when pendingAuthToken is missing', () => {
      const wrapper = createWrapper({ pendingAuthToken: null })
      expect(wrapper.exists()).toBe(true)
    })
  })

  describe('Code Verification', () => {
    it('should call verify API when handleComplete is called with valid code', async () => {
      const wrapper = createWrapper()
      
      authApi.twoFactor.verify.mockResolvedValue({
        token: 'verified-token',
        user: { id: 1 },
      })
      
      // Call the method directly
      await wrapper.vm.handleComplete('123456')
      
      await wrapper.vm.$nextTick()
      await new Promise(resolve => setTimeout(resolve, 100))
      
      expect(authApi.twoFactor.verify).toHaveBeenCalledWith({
        pending_auth_token: 'test-token-123',
        code: '123456',
      })
    })

    it('sends a code typed in reading order unchanged, also in a right-to-left page', async () => {
      document.documentElement.setAttribute('dir', 'rtl')
      authApi.twoFactor.verify.mockResolvedValue({ token: 'verified-token' })
      const wrapper = createWrapper()

      await wrapper.get('[data-testid="otp-code-input"]').setValue('569184')
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(authApi.twoFactor.verify).toHaveBeenCalledTimes(1)
      expect(authApi.twoFactor.verify).toHaveBeenCalledWith({
        pending_auth_token: 'test-token-123',
        code: '569184',
      })
      document.documentElement.removeAttribute('dir')
    })

    it('should not verify if code is invalid', async () => {
      const wrapper = createWrapper()
      
      // Try with invalid code (not 6 digits)
      await wrapper.vm.handleComplete('123')
      
      expect(authApi.twoFactor.verify).not.toHaveBeenCalled()
    })

    it('should emit verified event on successful verification', async () => {
      const wrapper = createWrapper()
      
      const response = {
        token: 'verified-token',
        user: { id: 1 },
      }
      authApi.twoFactor.verify.mockResolvedValue(response)
      
      await wrapper.vm.handleComplete('123456')
      await wrapper.vm.$nextTick()
      await new Promise(resolve => setTimeout(resolve, 100))
      
      expect(wrapper.emitted('verified')).toBeTruthy()
      expect(wrapper.emitted('verified')[0]).toEqual([response])
    })
  })

  describe('Error Handling', () => {
    it('should handle API errors with response data', async () => {
      const wrapper = createWrapper()
      
      authApi.twoFactor.verify.mockRejectedValue({
        response: {
          _data: {
            message: 'Invalid code',
          },
        },
      })
      
      await wrapper.vm.handleComplete('123456')
      await wrapper.vm.$nextTick()
      await new Promise(resolve => setTimeout(resolve, 100))
      
      expect(wrapper.vm.error).toBe('Invalid code')
    })

    it('should handle network errors gracefully', async () => {
      const wrapper = createWrapper()
      
      authApi.twoFactor.verify.mockRejectedValue(new Error('Network error'))
      
      await wrapper.vm.handleComplete('123456')
      await wrapper.vm.$nextTick()
      await new Promise(resolve => setTimeout(resolve, 100))
      
      expect(wrapper.vm.error).toContain('לא ניתן לאמת את הקוד')
    })

    it('should show error when pendingAuthToken is missing', async () => {
      const wrapper = createWrapper({ pendingAuthToken: null })
      
      await wrapper.vm.verifyCode('123456')
      
      expect(wrapper.vm.error).toContain('סשן ההתחברות פג')
      expect(authApi.twoFactor.verify).not.toHaveBeenCalled()
    })
  })

  describe('Recovery Code', () => {
    it('should verify an eight-character recovery code', async () => {
      const wrapper = createWrapper()
      
      authApi.twoFactor.verify.mockResolvedValue({
        token: 'verified-token',
        user: { id: 1 },
      })
      
      wrapper.vm.recoveryCode = 'AB12CD34'
      await wrapper.vm.verifyRecoveryCode()
      
      await wrapper.vm.$nextTick()
      await new Promise(resolve => setTimeout(resolve, 100))
      
      expect(authApi.twoFactor.verify).toHaveBeenCalledWith({
        pending_auth_token: 'test-token-123',
        code: 'AB12CD34',
      })
    })

    it('accepts a recovery code typed in lower case or with a space', async () => {
      const wrapper = createWrapper()
      authApi.twoFactor.verify.mockResolvedValue({ token: 'verified-token' })

      wrapper.vm.recoveryCode = 'ab12 cd34'
      await wrapper.vm.verifyRecoveryCode()

      expect(authApi.twoFactor.verify).toHaveBeenCalledWith({
        pending_auth_token: 'test-token-123',
        code: 'AB12CD34',
      })
    })

    it('rejects a six-digit TOTP as a recovery code', async () => {
      const wrapper = createWrapper()

      wrapper.vm.recoveryCode = '123456'
      await wrapper.vm.verifyRecoveryCode()

      expect(authApi.twoFactor.verify).not.toHaveBeenCalled()
      expect(wrapper.vm.error).toContain('8 תווים')
    })
  })

  describe('Cancel', () => {
    it('should emit cancel event when handleCancel is called', () => {
      const wrapper = createWrapper()
      
      wrapper.vm.handleCancel()
      
      expect(wrapper.emitted('cancel')).toBeTruthy()
    })

    it('should clear state on cancel', () => {
      const wrapper = createWrapper()
      
      // Set some state
      wrapper.vm.code = '123'
      wrapper.vm.recoveryCode = 'test'
      wrapper.vm.showRecoveryCode = true
      
      wrapper.vm.handleCancel()
      
      expect(wrapper.vm.code).toBe('')
      expect(wrapper.vm.recoveryCode).toBe('')
      expect(wrapper.vm.showRecoveryCode).toBe(false)
    })
  })

  describe('State Management', () => {
    it('should reset state when modal opens', async () => {
      const wrapper = createWrapper({ show: false })
      
      // Set some state
      wrapper.vm.error = 'Some error'
      wrapper.vm.code = '123'
      
      // Open modal
      await wrapper.setProps({ show: true })
      await wrapper.vm.$nextTick()
      
      // State should be reset (watch handler runs)
      // Note: watch runs on next tick, so we need to wait
      await new Promise(resolve => setTimeout(resolve, 50))
      
      expect(wrapper.vm.error).toBe(null)
      expect(wrapper.vm.code).toBe('')
    })
  })
})
