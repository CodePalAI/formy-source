// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import he from '../../i18n/lang/he.json'

const { navigateToImport } = vi.hoisted(() => ({ navigateToImport: vi.fn() }))

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  resend: vi.fn(),
  requestCode: vi.fn(),
  confirmCode: vi.fn(),
  invalidateUser: vi.fn(),
  openPlanLimitUpgrade: vi.fn(),
  navigateTo: vi.fn(),
  writeText: vi.fn(),
  confirmSignedPublish: vi.fn(),
  notePublished: vi.fn(),
  toggleOptions: null as Record<string, unknown> | null,
  user: {
    value: {
      email: 'owner@example.test',
      email_verified_at: '2026-08-22T10:00:00Z',
    },
  },
}))

vi.mock('~/api/auth', () => ({
  authApi: {
    emailVerification: {
      resend: mocks.resend,
      requestCode: mocks.requestCode,
      confirmCode: mocks.confirmCode,
    },
  },
}))

vi.mock('~/composables/query/forms/useForms', () => ({
  useForms: () => ({
    togglePublish: (options: Record<string, unknown>) => {
      mocks.toggleOptions = options
      return {
        isPending: { value: false },
        mutateAsync: mocks.mutateAsync,
      }
    },
  }),
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    user: () => ({ data: mocks.user }),
    invalidateUser: mocks.invalidateUser,
  }),
}))

vi.mock('~/composables/useEmailVerificationRequired', () => ({
  extractEmailVerificationPayload: (error: { data?: { type?: string } }) =>
    error?.data?.type === 'email_verification_required' ? error.data : null,
}))

vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  extractPlanLimitPayload: (error: { data?: { type?: string } }) =>
    error?.data?.type === 'plan_limit' ? error.data : null,
  openPlanLimitUpgrade: mocks.openPlanLimitUpgrade,
}))

// The signed-document question itself is covered by signed-publish-guard.spec.ts;
// here, only that this dialog asks it and abides by the answer.
vi.mock('~/composables/useSignedAllowance', () => ({
  useSignedPublishGuard: () => ({ confirmPublish: mocks.confirmSignedPublish }),
  useSignedAllowanceConsequence: () => ({ notePublished: mocks.notePublished }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', async () => {
  const { ref } = await import('vue')
  return {
    useCurrentWorkspace: () => ({
      current: ref({ id: 3, plan_tier: 'free', signed_submissions_limit: 5, signed_submissions_used: 4 }),
      workspaces: ref([]),
    }),
  }
})

const translate = (key: string) => {
  const value = key.split('.').reduce<unknown>((current, part) => {
    return current && typeof current === 'object'
      ? (current as Record<string, unknown>)[part]
      : undefined
  }, he)
  if (typeof value !== 'string') throw new Error(`Missing translation: ${key}`)
  return value
}

vi.stubGlobal('useI18n', () => ({ t: translate }))
vi.stubGlobal('navigateTo', mocks.navigateTo)
mockNuxtImport('navigateTo', () => navigateToImport)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import DraftPublishDialog from '../../components/pages/forms/show/DraftPublishDialog.vue'

const form = {
  id: 1,
  definition_revision: 1,
  etag: '"form-1-v1"',
  slug: 'customer-intake',
  visibility: 'draft',
  share_url: 'https://formy.co.il/forms/customer-intake',
}
const mounted: ReturnType<typeof mount>[] = []

function mountDialog(props: Record<string, unknown> = {}) {
  const wrapper = mount(DraftPublishDialog, {
    props: {
      form: { ...form },
      open: true,
      ...props,
    },
    global: {
      mocks: { $t: translate },
      stubs: {
        UModal: {
          props: ['open', 'title', 'description', 'dismissible'],
          emits: ['update:open'],
          template: `
            <section v-if="open" class="modal">
              <h2>{{ title }}</h2>
              <p>{{ description }}</p>
              <slot name="body" />
              <slot name="footer" />
            </section>
          `,
        },
        UAlert: {
          props: ['title', 'description', 'color', 'variant', 'icon'],
          template: '<div class="alert"><strong>{{ title }}</strong><span>{{ description }}</span></div>',
        },
        UButton: {
          props: ['label', 'loading', 'disabled', 'to', 'target'],
          emits: ['click'],
          template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
        },
        UFormField: {
          props: ['label', 'error'],
          template: '<div class="form-field"><label>{{ label }}</label><slot /><span class="field-error">{{ error }}</span></div>',
        },
        UInput: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
        },
      },
    },
  })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.toggleOptions = null
  mocks.confirmSignedPublish.mockResolvedValue('publish')
  mocks.requestCode.mockResolvedValue({ expires_in: 900 })
  mocks.confirmCode.mockResolvedValue({})
  mocks.invalidateUser.mockResolvedValue(undefined)
  mocks.user.value = {
    email: 'owner@example.test',
    email_verified_at: '2026-08-22T10:00:00Z',
  }
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: mocks.writeText },
  })
  afterEach(() => mounted.splice(0).forEach(wrapper => wrapper.unmount()))
})

describe('DraftPublishDialog', () => {
  it('asks for confirmation and publishes without the global toast interceptors', async () => {
    mocks.mutateAsync.mockResolvedValue({
      ...form,
      visibility: 'public',
    })
    const wrapper = mountDialog()

    expect(wrapper.text()).toContain('לפרסם את הטופס?')
    expect(mocks.toggleOptions).toEqual({ handleGateErrors: false })

    await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
    await flushPromises()

    expect(mocks.mutateAsync).toHaveBeenCalledWith({
      id: form.id,
      expectedRevision: 1,
      visibility: 'public',
    })
    expect(wrapper.find('[data-testid="draft-publish-success"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="draft-publish-open-form"]').exists()).toBe(true)
  })

  it('turns an email-verification block into an inline recovery flow', async () => {
    mocks.mutateAsync.mockRejectedValue({
      data: {
        type: 'email_verification_required',
        code: 'publish_forms',
      },
    })
    const wrapper = mountDialog()

    await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('כמעט באוויר')
    expect(wrapper.text()).toContain('הקוד בן 6 הספרות')
    expect(wrapper.find('[data-testid="draft-publish-resend"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="draft-publish-verification-retry"]').exists()).toBe(true)
  })

  it('resends a code from the dialog and reports success inline', async () => {
    mocks.user.value = {
      email: 'owner@example.test',
      email_verified_at: null,
    }
    const wrapper = mountDialog()
    await flushPromises()
    mocks.requestCode.mockClear()

    await wrapper.get('[data-testid="draft-publish-resend"]').trigger('click')
    await flushPromises()

    // A code, not the signed link — the step asks for a code, and the old
    // `resend()` call also used a `source` the server rejects.
    expect(mocks.requestCode).toHaveBeenCalledTimes(1)
    expect(mocks.resend).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="draft-publish-verification-notice"]').text())
      .toContain('קוד חדש נשלח')
  })

  it('asks for a code as soon as the verification step opens, so the mail is already travelling', async () => {
    mocks.user.value = { email: 'owner@example.test', email_verified_at: null }
    mountDialog()
    await flushPromises()

    expect(mocks.requestCode).toHaveBeenCalledTimes(1)
  })

  it('verifies by code and publishes without a second click', async () => {
    mocks.user.value = { email: 'owner@example.test', email_verified_at: null }
    mocks.mutateAsync.mockResolvedValue({ ...form, visibility: 'public' })
    const wrapper = mountDialog()
    await flushPromises()

    await wrapper.get('[data-testid="draft-publish-code-input"]').setValue('123456')
    await wrapper.get('[data-testid="draft-publish-code-submit"]').trigger('click')
    await flushPromises()

    expect(mocks.confirmCode).toHaveBeenCalledWith('123456')
    // The whole point: verifying continues straight into publishing.
    expect(mocks.mutateAsync).toHaveBeenCalledWith({ id: 1, expectedRevision: 1, visibility: 'public' })
    expect(wrapper.find('[data-testid="draft-publish-success"]').exists()).toBe(true)
  })

  it('keeps a wrong code on screen with the reason, and does not publish', async () => {
    mocks.user.value = { email: 'owner@example.test', email_verified_at: null }
    mocks.confirmCode.mockRejectedValue({ data: { reason: 'invalid', message: 'הקוד שגוי. בדקו את המייל ונסו שוב.' } })
    const wrapper = mountDialog()
    await flushPromises()

    await wrapper.get('[data-testid="draft-publish-code-input"]').setValue('000000')
    await wrapper.get('[data-testid="draft-publish-code-submit"]').trigger('click')
    await flushPromises()

    expect(mocks.mutateAsync).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('הקוד שגוי')
  })

  it('asks for a fresh code every time the step is entered, not just when it changes', async () => {
    // Reopening after the previous code expired used to request nothing: the
    // step was already `verification`, so a state watcher never fired and the
    // author was handed a stale code with no clue why it was rejected.
    mocks.user.value = { email: 'owner@example.test', email_verified_at: null }
    const wrapper = mountDialog({ open: false })

    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(mocks.requestCode).toHaveBeenCalledTimes(1)

    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    await flushPromises()

    expect(mocks.requestCode).toHaveBeenCalledTimes(2)
  })

  it('publishes even if refreshing the cached user fails after a good code', async () => {
    // Verification already succeeded server-side; a bookkeeping failure must
    // not tell the author to retype a code that worked.
    mocks.user.value = { email: 'owner@example.test', email_verified_at: null }
    mocks.invalidateUser.mockRejectedValue(new Error('network'))
    mocks.mutateAsync.mockResolvedValue({ ...form, visibility: 'public' })
    const wrapper = mountDialog()
    await flushPromises()

    await wrapper.get('[data-testid="draft-publish-code-input"]').setValue('123456')
    await wrapper.get('[data-testid="draft-publish-code-submit"]').trigger('click')
    await flushPromises()

    expect(mocks.mutateAsync).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="draft-publish-success"]').exists()).toBe(true)
  })

  it('explains a plan limit and links directly to both resolution paths', async () => {    const payload = {
      type: 'plan_limit',
      code: 'active_forms',
      limit: 5,
      current: 5,
      target_plan: 'lite',
    }
    mocks.mutateAsync.mockRejectedValue({ data: payload })
    const wrapper = mountDialog()

    await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('מכסת הטפסים המפורסמים מלאה')
    await wrapper.get('[data-testid="draft-publish-view-plans"]').trigger('click')
    expect(mocks.openPlanLimitUpgrade).toHaveBeenCalledWith(payload)
  })

  it('tells a refused long draft that it is saved, and how to publish it', async () => {
    const payload = {
      type: 'plan_limit',
      code: 'fields_per_form',
      limit: 30,
      current: 34,
      target_plan: 'lite',
      context: { action: 'publish' },
    }
    mocks.mutateAsync.mockRejectedValue({ data: payload })
    const wrapper = mountDialog()

    await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain(he.forms.show.publish_dialog.field_cap_title)
    expect(wrapper.text()).toContain(he.forms.show.publish_dialog.field_cap_step_title)
    expect(wrapper.text()).not.toContain('מכסת הטפסים המפורסמים מלאה')
    expect(wrapper.find('[data-testid="draft-publish-manage-forms"]').exists()).toBe(false)

    await wrapper.get('[data-testid="draft-publish-edit-form"]').trigger('click')
    expect(navigateToImport).toHaveBeenCalledWith({ name: 'forms-slug-edit', params: { slug: form.slug } })
  })

  it('completes a draft share action with an explicit copy step', async () => {
    mocks.mutateAsync.mockResolvedValue({
      ...form,
      visibility: 'public',
    })
    mocks.writeText.mockResolvedValue(undefined)
    const wrapper = mountDialog({ intent: 'share' })

    await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="draft-publish-copy-link"]').trigger('click')
    await flushPromises()

    expect(mocks.writeText).toHaveBeenCalledWith(form.share_url)
    expect(wrapper.get('[data-testid="draft-publish-copy-notice"]').text())
      .toContain('הקישור הועתק')
  })

  it('keeps an unexpected server error visible and retryable', async () => {
    mocks.mutateAsync.mockRejectedValue({
      data: { message: 'לא ניתן לפרסם כרגע בגלל עבודות תחזוקה.' },
    })
    const wrapper = mountDialog()

    await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="draft-publish-error"]').text())
      .toContain('לא ניתן לפרסם כרגע בגלל עבודות תחזוקה.')
    expect(wrapper.find('[data-testid="draft-publish-retry"]').exists()).toBe(true)
  })

  it('uses the revision approved on open and never rebases a rejected publish', async () => {
    mocks.mutateAsync.mockRejectedValue({
      status: 412, data: { code: 'form_revision_conflict', definition_revision: 3, etag: '"form-1-v3"' },
    })
    const wrapper = mountDialog()
    await wrapper.setProps({ form: { ...form, definition_revision: 2, etag: '"form-1-v2"' } })
    await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
    await flushPromises()
    expect(mocks.mutateAsync).toHaveBeenCalledExactlyOnceWith({ id: 1, expectedRevision: 1, visibility: 'public' })
    expect(wrapper.get('[data-testid="draft-publish-error"]').text()).toContain(translate('editor.save_errors.failure_conflict'))
    expect(wrapper.find('[data-testid="draft-publish-retry"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="draft-publish-review-latest"]').exists()).toBe(true)
    wrapper.vm.publishForm()
    expect(mocks.mutateAsync).toHaveBeenCalledOnce()
    expect(wrapper.emitted('published')).toBeUndefined()
  })

  it('does not publish a new target when an earlier verification finishes', async () => {
    mocks.user.value = { email: 'owner@example.test', email_verified_at: null }
    let verify!: () => void
    mocks.confirmCode.mockReturnValue(new Promise<void>(resolve => { verify = resolve }))
    const wrapper = mountDialog()
    await wrapper.get('[data-testid="draft-publish-code-input"]').setValue('123456')
    await wrapper.get('[data-testid="draft-publish-code-submit"]').trigger('click')
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ form: { ...form, id: 2, etag: '"form-2-v1"' } })
    await wrapper.setProps({ open: true })
    verify()
    await flushPromises()
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
    expect(wrapper.emitted('published')).toBeUndefined()
  })

  it('ignores an old acknowledgement after the same form is reviewed again', async () => {
    let finish!: (value: typeof form) => void
    mocks.mutateAsync.mockReturnValue(new Promise<typeof form>(resolve => { finish = resolve }))
    const wrapper = mountDialog()
    await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
    await flushPromises()
    wrapper.vm.publishForm()
    await flushPromises()
    expect(mocks.mutateAsync).toHaveBeenCalledOnce()
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    finish({ ...form, visibility: 'public' })
    await flushPromises()
    expect(wrapper.emitted('published')).toBeUndefined()
    expect(wrapper.find('[data-testid="draft-publish-confirm"]').exists()).toBe(true)
  })

  describe('a form that collects signatures', () => {
    const signatureForm = { ...form, properties: [{ id: 'sig', type: 'signature', name: 'Signature' }] }

    it('asks about the account\'s signed documents first, and keeps the draft unless the author publishes', async () => {
      mocks.confirmSignedPublish.mockResolvedValue('cancel')
      const wrapper = mountDialog({ form: { ...signatureForm } })

      await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
      await flushPromises()

      expect(mocks.confirmSignedPublish).toHaveBeenCalledWith({
        form: expect.objectContaining({ id: 1, properties: signatureForm.properties }),
        workspace: expect.objectContaining({ id: 3 }),
        surface: 'form_page_dialog',
      })
      expect(mocks.mutateAsync).not.toHaveBeenCalled()
      // Still on the question this dialog asked, ready to publish again.
      const confirm = wrapper.get('[data-testid="draft-publish-confirm"]')
      expect(confirm.attributes('disabled')).toBeUndefined()
      expect(wrapper.emitted('published')).toBeUndefined()
    })

    it('stays busy while that question is open, so a second click cannot ask twice', async () => {
      let answer!: (value: string) => void
      mocks.confirmSignedPublish.mockReturnValue(new Promise<string>(resolve => { answer = resolve }))
      const wrapper = mountDialog({ form: { ...signatureForm } })

      await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
      expect(wrapper.get('[data-testid="draft-publish-confirm"]').attributes('disabled')).toBeDefined()
      wrapper.vm.publishForm()
      expect(mocks.confirmSignedPublish).toHaveBeenCalledOnce()

      mocks.mutateAsync.mockResolvedValue({ ...form, visibility: 'public' })
      answer('publish')
      await flushPromises()
      expect(mocks.mutateAsync).toHaveBeenCalledOnce()
    })

    it('publishes anyway when asked, and remembers that a signature form went live', async () => {
      const published = { ...signatureForm, visibility: 'public' }
      Object.defineProperty(published, 'signedAllowance', {
        value: { limit: 5, used: 4, state: 'low' },
        enumerable: false,
      })
      mocks.mutateAsync.mockResolvedValue(published)
      const wrapper = mountDialog({ form: { ...signatureForm } })

      await wrapper.get('[data-testid="draft-publish-confirm"]').trigger('click')
      await flushPromises()

      expect(mocks.mutateAsync).toHaveBeenCalledWith({ id: 1, expectedRevision: 1, visibility: 'public' })
      expect(mocks.notePublished).toHaveBeenCalledWith(1)
      expect(wrapper.find('[data-testid="draft-publish-success"]').exists()).toBe(true)
    })
  })
})
