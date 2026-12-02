import { describe, expect, it, vi } from 'vitest'
import { questionShifts } from '~/lib/studio/sentence'

const calls = vi.hoisted(() => ({ order: [] as string[], lists: [] as unknown[] }))
vi.mock('~/api/studio', () => ({
  studioApi: {
    checks: {
      list: () => {
        calls.order.push('read')
        return Promise.resolve(calls.lists.shift())
      },
    },
  },
}))

import { useQuestionShifts } from '~/composables/studio/useQuestionShifts'

/**
 * "אישור כל המאומתים" and undo say what they did to the person's saved
 * questions, in one quiet line each: only the ones whose count moved, at most
 * two, counted fresh before and after.
 */
const question = (id: string, label: string, count: number, extra: Record<string, unknown> = {}) => ({ id, label, count, isDefault: false, ...extra })

describe('what an approval did to the saved questions', () => {
  it('names only those that moved, at most two, by what sets them apart', () => {
    const before = [question('a', 'מזכירים «המוסד לביטוח לאומי»', 480), question('b', 'מזכירים «בפקס» · בתיקיית אבטלה', 11), question('c', 'מזכירים «פקס»', 157), question('d', 'מזכירים «לוגו»', 40)]
    const after = [question('a', 'מזכירים «המוסד לביטוח לאומי»', 468), question('b', 'מזכירים «בפקס» · בתיקיית אבטלה', 11), question('c', 'מזכירים «פקס»', 150), question('d', 'מזכירים «לוגו»', 30)]

    expect(questionShifts(before, after)).toEqual([
      { id: 'a', name: '«המוסד לביטוח לאומי»', label: 'מזכירים «המוסד לביטוח לאומי»', before: 480, after: 468 },
      { id: 'c', name: '«פקס»', label: 'מזכירים «פקס»', before: 157, after: 150 },
    ])
    // Undo: the count goes back up.
    expect(questionShifts(after.slice(0, 1), before.slice(0, 1))[0]).toMatchObject({ before: 468, after: 480 })
    // A question saved since, or one without a count yet, is not a change.
    expect(questionShifts([], after)).toEqual([])
    expect(questionShifts(before, [question('a', 'x', Number.NaN)])).toEqual([])
  })

  it('reads the counts right before and right after the action, never from a cache', async () => {
    calls.order.length = 0
    calls.lists.push({ checks: [{ id: 'a', label_he: 'מזכירים «המוסד לביטוח לאומי»', count: 480 }] })
    calls.lists.push({ checks: [{ id: 'a', label_he: 'מזכירים «המוסד לביטוח לאומי»', count: 468 }] })
    const { shifts, around } = useQuestionShifts(() => 7)

    const result = await around(() => {
      calls.order.push('approve')
      return Promise.resolve({ approved: 12 })
    })
    await vi.waitFor(() => expect(shifts.value).toHaveLength(1))

    expect(result).toEqual({ approved: 12 })
    expect(calls.order).toEqual(['read', 'approve', 'read'])
    expect(shifts.value[0]).toMatchObject({ name: '«המוסד לביטוח לאומי»', before: 480, after: 468 })
  })
})
