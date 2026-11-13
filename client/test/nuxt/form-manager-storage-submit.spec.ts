// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import { useFormManager } from '../../lib/forms/composables/useFormManager'
import { hash } from '../../lib/utils.js'

const apiCalls: Array<{ url: string; config: Record<string, any> }> = []

vi.mock('~/api/base', () => ({
  apiService: {
    mutate: vi.fn((url: string, config: Record<string, any>) => {
      apiCalls.push({ url, config })
      if (config?.headers?.Precognition) return Promise.resolve(null)
      return Promise.resolve({
        type: 'success',
        processing_status: 'accepted',
        form_revision: config?.body?.expected_form_revision,
        submission_revision: null,
        submission_id: null,
        submission_hash: null,
        etag: null,
      })
    }),
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: { value: 'he' } }))
vi.stubGlobal('useAlert', () => ({ error: vi.fn(), formValidationError: vi.fn() }))
vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: vi.fn() }))
vi.stubGlobal('useFeatureFlag', () => () => false)
vi.stubGlobal('useAmplitude', () => ({ logEvent: vi.fn() }))
vi.stubGlobal('useConfetti', () => ({ play: vi.fn() }))
vi.stubGlobal('useIsIframe', () => false)

const wrappers: VueWrapper[] = []

const form = {
  id: 386,
  slug: 'storage-backed-paged-form',
  definition_revision: 1,
  form_pending_submission_key: 'openform-386-pending-submission-test',
  auto_save: true,
  enable_partial_submissions: false,
  presentation_style: 'classic',
  workspace_id: 304,
  use_captcha: false,
  properties: [
    {
      id: 'experience',
      type: 'select',
      name: 'ותק מקצועי',
      required: true,
      hidden: false,
      select: { options: [{ name: 'עד שנה' }, { name: 'שנה ומעלה' }] },
      without_dropdown: true,
    },
    {
      id: 'page-1',
      type: 'nf-page-break',
      name: 'מעבר לחלק ב',
      hidden: false,
      next_btn_text: 'להמשך',
      previous_btn_text: 'חזרה',
    },
    {
      id: 'matrix',
      type: 'matrix',
      name: 'ידע נתפס',
      required: true,
      hidden: false,
      rows: ['אני מכיר/ה את המדד.', 'אני משתמש/ת בו.'],
      columns: ['1', '2', '3'],
    },
    {
      id: 'page-2',
      type: 'nf-page-break',
      name: 'מעבר לחלק ג',
      hidden: false,
      next_btn_text: 'להמשך',
      previous_btn_text: 'חזרה',
    },
    {
      id: 'barrier',
      type: 'select',
      name: 'החסם העיקרי',
      required: true,
      hidden: false,
      select: { options: [{ name: 'זמן' }, { name: 'הדרכה' }] },
      without_dropdown: true,
    },
  ],
}

async function mountManager() {
  let manager: ReturnType<typeof useFormManager> | undefined
  const wrapper = mount(defineComponent({
    setup() {
      manager = useFormManager(form, FormMode.LIVE)
      return () => h('div')
    },
  }))
  wrappers.push(wrapper)
  if (!manager) throw new Error('Expected form manager to initialize')
  await manager.initialize({ eagerStructure: true, skipUrlParams: true })
  await flushPromises()
  return manager
}

function fillVisibleAnswerableFields(manager: ReturnType<typeof useFormManager>) {
  for (const field of manager.config.value.properties || []) {
    if (!field?.id || field.type?.startsWith('nf-')) continue
    if (manager.fieldState.getState(field).hidden) continue

    if (field.type === 'matrix') {
      manager.form[field.id] = Object.fromEntries(field.rows.map((row: string) => [row, field.columns[0]]))
    } else if (field.type === 'select') {
      manager.form[field.id] = field.select.options[0].name
    }
  }
}

describe('public submit with unavailable pending-submission storage', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.history.replaceState({}, '', `/forms/${form.slug}`)
    apiCalls.length = 0
  })

  afterEach(() => {
    wrappers.splice(0).forEach(wrapper => wrapper.unmount())
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('still posts a brand-new final answer after page precognition succeeds', async () => {
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (String(key).startsWith(form.form_pending_submission_key)) throw new Error('Storage unavailable')
      return setItem.call(this, key, value)
    })
    const manager = await mountManager()

    while (!manager.structure.value.isLastPage.value) {
      fillVisibleAnswerableFields(manager)
      await expect(manager.nextPage()).resolves.toBe(true)
      await nextTick()
    }

    fillVisibleAnswerableFields(manager)
    await expect(manager.submit()).resolves.toMatchObject({ type: 'success' })

    expect(apiCalls.filter(call => call.url === `/forms/${form.slug}/answer` && call.config?.headers?.Precognition))
      .toHaveLength(2)
    expect(apiCalls.some(call => call.url === `/forms/${form.slug}/answer` && !call.config?.headers?.Precognition))
      .toBe(true)
  })

  // Answers with no draft bookkeeping are either a draft from before response
  // versions shipped or what an autosave wrote back after a send cleared the
  // draft; the second offered the last respondent's answers for sending again.
  // Either way the respondent starts afresh and can always send.
  it('starts afresh over answers that carry no draft bookkeeping, and still posts', async () => {
    const draftKey = `${form.form_pending_submission_key}-${hash(window.location.href)}`
    window.localStorage.setItem(draftKey, JSON.stringify({ experience: 'עד שנה' }))
    const manager = await mountManager()

    expect(manager.form.experience ?? null).toBeNull()
    expect(manager.pendingSubmission.versionIssue.value).toBeNull()
    manager.form.experience = 'עד שנה'
    while (!manager.structure.value.isLastPage.value) {
      fillVisibleAnswerableFields(manager)
      await expect(manager.nextPage()).resolves.toBe(true)
      await nextTick()
    }

    fillVisibleAnswerableFields(manager)
    await expect(manager.submit()).resolves.toMatchObject({ type: 'success' })
    const finalPost = apiCalls.find(call => call.url === `/forms/${form.slug}/answer` && !call.config?.headers?.Precognition)
    expect(finalPost?.config?.body).toMatchObject({ experience: 'עד שנה', submission_hash: null, expected_form_revision: 1 })
  })
})
