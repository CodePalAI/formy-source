import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleStudioRequest } from '~/lib/studio/mock/server'

/**
 * The development stand-in runs a change the way the API does: the run ends
 * in a final state even when some documents fail (a timeout says it can run
 * again), the reason buckets split the yellow documents one each with a file
 * problem first, and "run the failed again" runs only the red ones.
 */
async function call(method: string, path: string, options: Record<string, unknown> = {}) {
  const pending = handleStudioRequest(method, path, options)
  await vi.advanceTimersByTimeAsync(1000)
  return pending as Promise<any>
}

function later(seconds: number) {
  vi.setSystemTime(Date.now() + seconds * 1000)
}

async function finishedRun(workspace: number) {
  const created = await call('POST', `/studio/${workspace}/runs`, { body: { instruction: 'שנו את "המוסד לביטוח לאומי" ל"הביטוח הלאומי"' } })
  later(5)
  await call('POST', `/studio/${workspace}/runs/${created.run.id}/start`, { body: {} })
  later(200)
  const { run } = await call('GET', `/studio/${workspace}/runs/${created.run.id}`)
  return run
}

describe('studio stand-in: a run to its end, its reasons and a second try', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-15T09:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('ends with its results even when some documents failed, a timeout among them', async () => {
    const run = await finishedRun(911)
    expect(run.status).toBe('completed_with_issues')
    expect(run.counts.done).toBe(run.counts.total)
    expect(run.counts.red).toBeGreaterThan(0)

    const red = await call('GET', `/studio/911/runs/${run.id}/items`, { query: { grade: 'red', per_page: 100 } })
    const reasons = red.data.map((item: any) => item.qa.reasons_he[0])
    expect(reasons).toContain('תם הזמן – אפשר להריץ שוב')
    expect(red.data.find((item: any) => item.qa.reason_codes.includes('timeout'))).toBeTruthy()
  })

  it('splits the yellow documents into three buckets, a file problem first, that add up', async () => {
    const run = await finishedRun(912)
    const { legal_review: legal, technical, review } = run.counts.reasons
    expect(legal + technical + review).toBe(run.counts.yellow)
    expect(review).toBeGreaterThan(0)

    const technicalItems = await call('GET', `/studio/912/runs/${run.id}/items`, { query: { grade: 'yellow', reason: 'technical', per_page: 100 } })
    expect(technicalItems.meta.total).toBe(technical)
    expect(technicalItems.data.some((item: any) => item.qa.reason_codes.includes('legal_review'))).toBe(true)

    const reviewItems = await call('GET', `/studio/912/runs/${run.id}/items`, { query: { grade: 'yellow', reason: 'review', per_page: 100 } })
    expect(reviewItems.meta.total).toBe(review)
    expect(reviewItems.data.every((item: any) => item.qa.reason_codes.every((code: string) => code === 'review_needed'))).toBe(true)
  })

  it('runs only the failed documents again, and ends again', async () => {
    const run = await finishedRun(913)
    const { green, red } = run.counts

    const retried = await call('POST', `/studio/913/runs/${run.id}/retry-failed`)
    expect(retried.message).toBe('המסמכים שנכשלו נשלחו להרצה חוזרת.')
    expect(retried.run.status).toBe('running')
    expect(retried.run.counts.red).toBe(0)
    expect(retried.run.counts.done).toBe(run.counts.total - red)

    later(60)
    const { run: after } = await call('GET', `/studio/913/runs/${run.id}`)
    expect(after.status).toBe('completed_with_issues')
    expect(after.counts.red).toBe(0)
    expect(after.counts.green).toBe(green + red)
    expect(after.counts.done).toBe(after.counts.total)

    const again = handleStudioRequest('POST', `/studio/913/runs/${run.id}/retry-failed`).catch(error => error)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await again).toMatchObject({ status: 409, data: { code: 'nothing_to_retry' } })
  })
})

describe('studio stand-in: a saved question counts again after approval', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-15T09:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('counts fewer forms with the old name once the verified ones are approved, and all of them again after undo', async () => {
    const { check } = await call('POST', '/studio/914/checks', {
      body: { kind: 'query', params: { query: { all: [{ phrase: 'המוסד לביטוח לאומי' }] } }, label_he: 'עדיין כתוב בהם «המוסד לביטוח לאומי»' },
    })
    const before = check.count
    expect(before).toBeGreaterThan(0)

    const run = await finishedRun(914)
    // A finished run alone changes nothing a question counts: its results wait for approval.
    const counted = async () => (await call('GET', '/studio/914/checks')).checks.find((entry: any) => entry.id === check.id).count
    expect(await counted()).toBe(before)
    const { approved } = await call('POST', `/studio/914/runs/${run.id}/approve-green`)
    expect(approved).toBeGreaterThan(0)
    const after = await counted()
    expect(after).toBeLessThan(before)
    expect(after).toBeGreaterThanOrEqual(before - approved)

    await call('POST', `/studio/914/runs/${run.id}/rollback`)
    expect(await counted()).toBe(before)
  })
})

describe('studio stand-in: an Arabic name read off the forms (looked_up)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-15T09:00:00Z'))
    localStorage.setItem('formy:studio-mock-arabic-write', '1')
    localStorage.setItem('formy:studio-mock-arabic-lookup', '1')
  })

  afterEach(() => {
    localStorage.removeItem('formy:studio-mock-arabic-write')
    localStorage.removeItem('formy:studio-mock-arabic-lookup')
    vi.useRealTimers()
  })

  it('says the name and its proposal were found automatically, then only the name once the person writes their own', async () => {
    const created = await call('POST', '/studio/913/runs', { body: { instruction: 'שנו את "המוסד לביטוח לאומי" ל"הביטוח הלאומי"' } })
    later(5)
    const { run } = await call('GET', `/studio/913/runs/${created.run.id}`)
    const arabic = run.plan.rules.find((rule: any) => rule.language === 'ar')
    expect(arabic.looked_up).toBe(true)
    expect(arabic.note_he).toBe('השם בערבית נמצא אוטומטית בטפסים, והנוסח החדש בערבית הוצע אוטומטית. כדאי לבדוק את שניהם לפני ההפעלה.')

    const updated = await call('PATCH', `/studio/913/runs/${created.run.id}/plan`, { body: { rules: [{ id: arabic.id, replace: 'التأمين الوطني الجديد' }] } })
    const edited = (updated.run ?? updated).plan.rules.find((rule: any) => rule.id === arabic.id)
    expect(edited.looked_up).toBe(true)
    expect(edited.note_he).toBe('השם בערבית נמצא אוטומטית בטפסים. כדאי לבדוק אותו לפני ההפעלה.')
  })
})
