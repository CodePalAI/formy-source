import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleStudioRequest } from '~/lib/studio/mock/server'

/**
 * The development stand-in answers the v2 chat the way the API is specified
 * to: a message is a queued turn that thinks in named steps, then settles
 * into its result; a question carries its reading (the query) and can be run
 * again without the model; a check lights its documents through the index.
 */
async function call(method: string, path: string, options: Record<string, unknown> = {}) {
  const pending = handleStudioRequest(method, path, options)
  await vi.advanceTimersByTimeAsync(1000)
  return pending as Promise<any>
}

async function settle(workspace: number, message: string, extra: Record<string, unknown> = {}) {
  const sent = await call('POST', `/studio/${workspace}/chat`, { body: { message, ...extra } })
  vi.setSystemTime(Date.now() + 5000)
  const { turn } = await call('GET', `/studio/${workspace}/chat/turns/${sent.turn.id}`)
  return { sent, turn }
}

describe('studio stand-in: chat turns, queries and the index', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-15T09:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('thinks in named steps, then answers a question with its reading and matching documents', async () => {
    const sent = await call('POST', '/studio/901/chat', { body: { message: 'אילו טפסים עדיין מציעים לשלוח בפקס?' } })
    expect(sent.turn.status).toBe('running')
    expect(sent.turn.steps[0]).toMatchObject({ label_he: 'מבינים את הבקשה', status: 'active' })

    vi.setSystemTime(new Date('2026-10-15T09:00:05Z'))
    const { turn } = await call('GET', `/studio/901/chat/turns/${sent.turn.id}`)
    expect(turn.status).toBe('done')
    expect(turn.steps.every((step: any) => step.status === 'done')).toBe(true)
    expect(turn.steps[1].label_he).toMatch(/נמצאו/)
    const answer = turn.result
    expect(answer).toMatchObject({ kind: 'question', query: { all: [{ phrase: 'בפקס' }] } })
    expect(answer.document_ids).toHaveLength(answer.count)
    expect(answer.documents[0].snippets[0].highlights[0]).toHaveLength(2)

    // The same reading, edited, without the model.
    const narrowed = await call('POST', '/studio/901/query', { body: { query: { all: [{ phrase: 'בפקס' }, { not: { phrase: 'וואטסאפ' } }] } } })
    expect(narrowed.count).toBeLessThanOrEqual(answer.count)
    expect(narrowed.query.all).toHaveLength(2)
  })

  it('pins a question as a check that the index carries as a bit', async () => {
    const { turn } = await settle(902, 'אילו טפסים עדיין מציעים לשלוח בפקס?')
    const { check } = await call('POST', '/studio/902/checks', { body: { message_id: turn.result.id } })
    expect(check.count).toBe(turn.result.count)

    const index = await call('GET', '/studio/902/documents', { query: { view: 'index' } })
    const bit = index.check_bits[check.id]
    expect(bit).toBeGreaterThan(0)
    expect(index.documents.filter((doc: any) => (doc.checks & bit) === bit)).toHaveLength(check.count)
    // No default checks: the only one is the question just saved.
    expect(Object.keys(index.check_bits)).toEqual([check.id])
  })

  it('pins by the turn id, as the page sends it, and finds the same question again', async () => {
    const { sent, turn } = await settle(903, 'אילו טפסים עדיין מציעים לשלוח בפקס?')
    const { check } = await call('POST', '/studio/903/checks', { body: { message_id: sent.turn.id } })
    expect(check).toMatchObject({ default: false, count: turn.result.count })

    const again = await call('POST', '/studio/903/checks', { body: { message_id: turn.result.id } })
    expect(again.check.id).toBe(check.id)
  })

  it('asks back with options that carry their counts and documents, and can be cancelled', async () => {
    const { turn } = await settle(903, 'תעדכנו את הטלפון')
    expect(turn.result.kind).toBe('clarify')
    expect(turn.result.options[0].count).toBe(turn.result.options[0].document_ids.length)

    const sent = await call('POST', '/studio/903/chat', { body: { message: 'אילו טפסים עדיין עם הלוגו הישן?' } })
    const cancelled = await call('POST', `/studio/903/chat/turns/${sent.turn.id}/cancel`)
    expect(cancelled.turn.status).toBe('cancelled')
  })

  it('opens a run whose plan replaces the call-centre number however it is written', async () => {
    const { turn } = await settle(904, 'החליפו את 04-8812345 במספר 08-6060606')
    expect(turn.result.kind).toBe('change')

    vi.setSystemTime(Date.now() + 5000)
    const { run } = await call('GET', `/studio/904/runs/${turn.result.run.id}`)
    const rule = run.plan.rules.find((entry: any) => entry.type === 'replace_text')
    expect(rule).toMatchObject({ digits_flexible: true })
    expect(rule.pairs[0]).toMatchObject({ find: '04-8812345', replace: '08-6060606' })
  })

  it('takes "בפקס" out of the sending instructions rather than every fax mention', async () => {
    const { turn } = await settle(905, 'הסירו את "בפקס" מהוראות המשלוח')
    vi.setSystemTime(Date.now() + 5000)
    const { run } = await call('GET', `/studio/905/runs/${turn.result.run.id}`)
    expect(run.plan.rules.map((entry: any) => entry.type)).toEqual(['replace_text'])
    expect(run.plan.rules[0].pairs[0]).toMatchObject({ find: 'בדואר, בפקס או', replace: 'בדואר או' })
  })

  it('lists, beside each change\'s count, the forms behind it, as the API does', async () => {
    const { turn } = await settle(906, 'שנו את שם הארגון לשם החדש, החליפו את הלוגו, הוסיפו שורת וואטסאפ ועדכנו את תאריך הגרסה')
    vi.setSystemTime(Date.now() + 5000)
    const { run } = await call('GET', `/studio/906/runs/${turn.result.run.id}`)
    // The rename has its Arabic row beside it (R4 #1), off until the engine writes Arabic
    expect(run.plan.rules.map((entry: any) => entry.type)).toEqual(['rename_entity', 'rename_entity', 'replace_logo', 'insert_line', 'bump_version_label'])
    expect(run.plan.rules[1]).toMatchObject({ language: 'ar', of_rule: 'r1', enabled: false })
    expect(run.plan.arabic_write).toBe(false)
    run.plan.rules.forEach((rule: any) => {
      expect(rule.document_ids.length).toBe(rule.counts?.documents ?? rule.documents)
      expect(new Set(rule.document_ids).size).toBe(rule.document_ids.length)
    })
    expect(run.plan.rules[0].document_ids.length).toBeGreaterThan(0)
  })
})
