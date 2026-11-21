import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { pruneInactiveRepeaterAnswers, repeaterSubmissionOverrides } from '~/lib/forms/repeater-submission.js'
import { useFormSubmission } from '~/lib/forms/composables/useFormSubmission.js'
import { useFormValidation } from '~/lib/forms/composables/useFormValidation.js'
import { newPublicSubmissionVersion, publicSubmissionPayload } from '~/lib/forms/submission-revision.js'
import Errors from '~/composables/lib/vForm/Errors.js'
import * as prefill from '~/lib/forms/prefill.js'

const config = {
  properties: [{
    id: 'items',
    type: 'repeater',
    repeater: {
      fields: [
        { id: 'category', type: 'select', select: { options: [{ name: 'א' }, { name: 'ב' }] } },
        {
          id: 'subcategory', type: 'text',
          show_when: {
            version: 1,
            conditions: {
              operatorIdentifier: 'and',
              children: [{
                identifier: 'category',
                value: {
                  operator: 'equals', value: 'א',
                  property_meta: { id: 'category', type: 'select', scope: 'item', repeater_id: 'items' },
                },
              }],
            },
          },
        },
        { id: 'amount', type: 'number' },
        { id: 'report', type: 'computed', formula: '-{amount}', hidden: true },
      ],
    },
  }],
}

function rootCondition(id: string, type: string, value: unknown) {
  return {
    version: 1,
    conditions: {
      identifier: id,
      value: { operator: 'equals', value, property_meta: { id, type, scope: 'form' } },
    },
  }
}

afterEach(() => vi.restoreAllMocks())

describe('repeater submission boundary', () => {
  it('excludes only inactive cells and does not mutate temporary answers', () => {
    const answers = {
      invoice: '123',
      items: [
        { category: 'א', subcategory: 'מתאים', amount: 100 },
        { category: 'ב', subcategory: 'לשחזור בזמן המילוי', amount: 200, report: -200, __formy_entry_index: 1 },
      ],
    }
    const result = pruneInactiveRepeaterAnswers(config, answers)
    expect(result.items).toEqual([
      answers.items[0],
      { category: 'ב', amount: 200, report: -200, __formy_entry_index: 1 },
    ])
    expect(result.invoice).toBe('123')
    expect(answers.items[1].subcategory).toBe('לשחזור בזמן המילוי')
    expect(result.items[0]).not.toHaveProperty('report')
  })

  it('retains applicable answers and does not manufacture client calculations', () => {
    const answers = { items: [{ category: 'א', subcategory: 'מתאים', amount: 100 }] }
    expect(pruneInactiveRepeaterAnswers(config, answers)).toBe(answers)
    expect(repeaterSubmissionOverrides(config, answers)).toEqual({})
    expect(answers.items[0]).not.toHaveProperty('report')
  })

  it('does not change how unrelated uploads or fields are serialized', () => {
    const attachment = new File(['test-only'], 'invoice.txt', { type: 'text/plain' })
    const answers = { attachment, invoice: '123', items: [{ category: 'ב', subcategory: 'temporary' }] }
    expect(repeaterSubmissionOverrides(config, answers)).toEqual({ items: [{ category: 'ב' }] })
    expect(answers.attachment).toBe(attachment)
  })

  it('leaves legacy forms and malformed entries for standard validation', () => {
    const answers = { other: 'value' }
    expect(pruneInactiveRepeaterAnswers({ properties: [] }, answers)).toBe(answers)
    expect(pruneInactiveRepeaterAnswers(config, { items: ['invalid'] })).toEqual({ items: ['invalid'] })
  })

  it('uses the applicable copy for final submission and precognition without changing live answers', async () => {
    const answers = { items: [{ category: 'ב', subcategory: 'temporary', amount: 100 }] }
    const post = vi.fn(() => Promise.resolve({ type: 'success', processing_status: 'accepted', form_revision: 1 }))
    const validate = vi.fn(() => Promise.resolve({ success: true }))
    const form = ref({ data: () => answers, post, validate })
    const formConfig = ref({ ...config, id: 42, definition_revision: 1, slug: 'test-only' })
    const submissionVersion = newPublicSubmissionVersion(formConfig.value)

    await useFormSubmission(formConfig, form).submit({ completionTime: 12, submissionVersion })
    expect(post).toHaveBeenCalledWith('/forms/test-only/answer', {
      data: publicSubmissionPayload(submissionVersion, {
        items: [{ category: 'ב', amount: 100 }], completion_time: 12,
      }),
      retry: 0,
      shouldApplyResult: expect.any(Function),
    })
    await useFormValidation(formConfig, form).validateFields(['items'])
    expect(validate).toHaveBeenCalledWith('POST', '/forms/test-only/answer', {
      data: { items: [{ category: 'ב', amount: 100 }] },
    }, ['items'])
    expect(answers.items[0].subcategory).toBe('temporary')
  })

  it('pins only hidden scalar defaults while preserving ordinary values, uploads, zero and false', () => {
    const attachment = new File(['test-only'], 'invoice.txt', { type: 'text/plain' })
    const formConfig = {
      properties: [
        {
          ...config.properties[0],
          repeater: { fields: [
            ...config.properties[0].repeater.fields,
            { id: 'rootDetail', type: 'text', show_when: rootCondition('rootCategory', 'select', 'א') },
          ] },
        },
        { id: 'rootCategory', type: 'select', hidden: true, prefill: 'א', select: { options: [{ name: 'א' }, { name: 'ב' }] } },
        { id: 'rate', type: 'number', hidden: true, prefill: 100 },
        { id: 'approved', type: 'checkbox', hidden: true, prefill: true },
        { id: 'attachment', type: 'files', hidden: true, prefill: 'never-replace-upload' },
        { id: 'emptyUpload', type: 'files', hidden: true, prefill: 'never-add-upload' },
        { id: 'total', type: 'computed', hidden: true, prefill: 999, formula: '-{rate}' },
        { id: 'generated', type: 'text', hidden: true, prefill: 'never-generate', generates_uuid: true },
        { id: 'visibleDefault', type: 'text', prefill: 'never-add-visible' },
        {
          id: 'conditionalRoot', type: 'text', hidden: true, prefill: 'never-add-conditional',
          logic: { conditions: rootCondition('rootCategory', 'select', 'א').conditions, actions: ['show-block'] },
        },
      ],
    }
    const answers = {
      rootCategory: null, rate: 0, approved: false, attachment, invoice: '123', total: -12,
      items: [{ category: 'ב', subcategory: 'temporary', rootDetail: 'applicable', amount: 12, report: -12 }],
    }
    const expected = {
      ...answers,
      rootCategory: 'א',
      items: [{ category: 'ב', rootDetail: 'applicable', amount: 12, report: -12 }],
    }

    expect(pruneInactiveRepeaterAnswers(formConfig, answers)).toEqual(expected)
    expect(repeaterSubmissionOverrides(formConfig, answers)).toEqual({
      rootCategory: 'א', items: expected.items,
    })
    expect(pruneInactiveRepeaterAnswers(formConfig, answers).attachment).toBe(attachment)
    expect(answers.rootCategory).toBeNull()
    expect(answers.items[0].subcategory).toBe('temporary')
  })

  it.each([
    ['missing', {}],
    ['undefined', { rate: undefined }],
    ['null', { rate: null }],
    ['empty string', { rate: '' }],
    ['empty array', { rate: [] }],
  ])('includes a %s hidden scalar default even when no item array needs pruning', (_name, answers) => {
    const formConfig = {
      properties: [...config.properties, { id: 'rate', type: 'number', hidden: true, prefill: 20 }],
    }
    expect(pruneInactiveRepeaterAnswers(formConfig, answers)).toEqual({ ...answers, rate: 20 })
    expect(repeaterSubmissionOverrides(formConfig, answers)).toEqual({ rate: 20 })
  })

  it('resolves today once before pruning multiple groups and preserves that date on subsequent snapshots', () => {
    const today = '2026-09-14T00:00:00+03:00'
    const nextDay = '2026-09-15T00:00:00+03:00'
    const resolveToday = vi.spyOn(prefill, 'resolvePrefillValue')
      .mockReturnValueOnce(today)
      .mockReturnValue(nextDay)
    const formConfig = {
      properties: [
        { id: 'today', type: 'date', hidden: true, prefill_today: true },
        ...['items', 'otherItems'].map(id => ({
          id, type: 'repeater', repeater: {
            fields: [{ id: 'detail', type: 'text', show_when: rootCondition('today', 'date', today) }],
          },
        })),
      ],
    }
    const answers = { items: [{ detail: 'first group' }], otherItems: [{ detail: 'second group' }] }
    const projected = pruneInactiveRepeaterAnswers(formConfig, answers)

    expect(projected).toEqual({ ...answers, today })
    expect(resolveToday).toHaveBeenCalledOnce()
    expect(projected.items).toBe(answers.items)
    expect(projected.otherItems).toBe(answers.otherItems)
    expect(pruneInactiveRepeaterAnswers(formConfig, projected)).toBe(projected)
    expect(repeaterSubmissionOverrides(formConfig, projected)).toEqual({})
    expect(resolveToday).toHaveBeenCalledOnce()
    expect(answers).not.toHaveProperty('today')
  })

  it('sends the same selective root and item overrides through final submission and precognition', async () => {
    const formConfig = ref({
      ...config, id: 42, definition_revision: 1, slug: 'test-only',
      properties: [...config.properties, { id: 'rate', type: 'number', hidden: true, prefill: 20 }],
    })
    const attachment = new File(['test-only'], 'invoice.txt', { type: 'text/plain' })
    const answers = { attachment, invoice: '123', rate: null, items: [{ category: 'ב', subcategory: 'temporary' }] }
    const post = vi.fn().mockResolvedValue({ type: 'success', processing_status: 'accepted', form_revision: 1 })
    const validate = vi.fn().mockResolvedValue({ success: true })
    const form = ref({ data: () => answers, post, validate })
    const overrides = { rate: 20, items: [{ category: 'ב' }] }
    const submissionVersion = newPublicSubmissionVersion(formConfig.value)

    await useFormSubmission(formConfig, form).submit({ submissionVersion })
    expect(post).toHaveBeenCalledWith('/forms/test-only/answer', {
      data: publicSubmissionPayload(submissionVersion, overrides),
      retry: 0,
      shouldApplyResult: expect.any(Function),
    })
    await useFormValidation(formConfig, form).validateFields(['items'])
    expect(validate).toHaveBeenCalledWith('POST', '/forms/test-only/answer', { data: overrides }, ['items'])
    expect(answers.attachment).toBe(attachment)
    expect(answers.rate).toBeNull()
    expect(answers.items[0].subcategory).toBe('temporary')
  })

  it('finds the page containing a nested item error', () => {
    const errors = new Errors()
    errors.set({ 'items.1.amount': ['נדרש סכום'] })
    const validation = useFormValidation(ref(config), ref({ errors }))
    expect(validation.findFirstPageWithError([
      [{ id: 'invoice', type: 'number' }],
      [{ id: 'items', type: 'repeater' }],
    ])).toBe(1)
  })
})
