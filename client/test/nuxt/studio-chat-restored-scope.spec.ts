import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'

/**
 * A conversation reopened from history (the recent menu, «חזרה», a reload)
 * restored its turns with no scope, so every way on from them asked about the
 * whole library. Each restored turn now keeps the scope its message was asked
 * with (GET /chat/{id} gives it), and each way on sends it. A request from
 * before selections were kept says, before any way on, that it reaches the
 * whole library.
 */
const api = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn(), query: vi.fn(), cancel: vi.fn() }))
vi.mock('~/api/studio', () => ({
  studioApi: {
    chat: { get: api.get, send: api.send, list: vi.fn(), turn: vi.fn(), cancel: api.cancel },
    query: api.query,
    runs: { create: vi.fn() },
  },
}))

import { useStudioChat } from '~/composables/studio/useStudioChat'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import StudioAnswerLine from '~/components/studio/map/StudioAnswerLine.vue'

const query = { all: [{ phrase: 'פקס', morphology: 'he_noun' }], any: [], variants_of: null, filters: {} }

const stored = {
  conversation: {
    id: 'c1',
    title_he: 'פקס',
    messages: [
      // A request about two chosen forms, answered with a question back
      { id: 'u1', role: 'user', text: 'הסירו את הפקס', scope: { document_ids: ['d1', 'd2'] } },
      { id: 'm1', role: 'assistant', kind: 'clarify', question_he: 'איזה פקס?', options: [{ label_he: 'בתחתית העמוד', count: 2, document_ids: ['d1'] }] },
      // A question asked under a filter, answered with a reading
      { id: 'u2', role: 'user', text: 'אילו טפסים מזכירים פקס?', scope: { filter: { folder: 'אבטלה' } } },
      { id: 'm2', role: 'assistant', kind: 'question', answer_he: '2 טפסים', document_ids: ['d1', 'd2'], query, count: 2 },
      // A request about one form, that failed
      { id: 'u3', role: 'user', text: 'מה כתוב בטופס?', scope: { document_ids: ['d3'] } },
      { id: 'm3', role: 'assistant', kind: 'question', status: 'failed', error_he: 'לא הצלחנו' },
      // A request about one form the studio could not do, with a way to ask instead
      { id: 'u4', role: 'user', text: 'תרגמו את הטופס', scope: { document_ids: ['d4'] } },
      { id: 'm4', role: 'assistant', kind: 'unsupported', message_he: 'אי אפשר לתרגם', alternatives: [{ kind: 'message', label_he: 'שאלה על הטופס', message: 'מה כתוב בטופס?' }] },
      // From before selections were kept: no scope at all
      { id: 'u5', role: 'user', text: 'שנו את הלוגו' },
      { id: 'm5', role: 'assistant', kind: 'clarify', question_he: 'איזה לוגו?', options: [{ label_he: 'הישן' }] },
    ],
  },
}

const answered = { conversation_id: 'c1', message: { id: 'm9', role: 'assistant', kind: 'question', answer_he: 'אין', document_ids: [] } }

async function reopened(workspace: string) {
  api.get.mockResolvedValue(stored)
  api.send.mockReset().mockResolvedValue(answered)
  api.query.mockReset().mockResolvedValue({ message: { kind: 'question', answer_he: 'אין', document_ids: [] }, query })
  api.cancel.mockReset().mockResolvedValue(null)
  let chat: any
  const Probe = defineComponent({
    setup() {
      chat = useStudioChat(() => workspace)
      return () => h('div')
    },
  })
  await mountSuspended(Probe)
  await chat.open('c1')
  return chat
}

const turn = (chat: any, id: string) => chat.turns.value.find((entry: any) => entry.id === id)

describe('a reopened conversation keeps each request\'s forms', () => {
  it('restores each turn with the forms its message was asked with', async () => {
    const chat = await reopened('ws-restore')
    expect(chat.turns.value.map((entry: any) => [entry.id, entry.phase, entry.scope?.documentIds ?? entry.scope?.filter ?? null, entry.scopeUnknown])).toEqual([
      ['u1', 'clarify', ['d1', 'd2'], false],
      ['u2', 'answered', { folder: 'אבטלה' }, false],
      ['u3', 'error', ['d3'], false],
      ['u4', 'unsupported', ['d4'], false],
      ['u5', 'clarify', null, true],
    ])
  })

  it('sends a clarify option with its request\'s forms (the page asks it with the turn\'s scope)', async () => {
    const chat = await reopened('ws-clarify')
    const asked = turn(chat, 'u1')
    await chat.send(asked.message.suggestions[0].message, { scope: asked.scope })
    expect(api.send.mock.calls.at(-1)?.[1]).toEqual({ message: 'בתחתית העמוד', conversation_id: 'c1', scope: { document_ids: ['d1', 'd2'] } })
  })

  it('sends a message alternative with its request\'s forms', async () => {
    const chat = await reopened('ws-alternative')
    const asked = turn(chat, 'u4')
    await chat.send(asked.message.alternatives[0].message, { scope: asked.scope })
    expect(api.send.mock.calls.at(-1)?.[1]).toEqual({ message: 'מה כתוב בטופס?', conversation_id: 'c1', scope: { document_ids: ['d4'] } })
  })

  it('sends «ניסיון נוסף» on a restored failed turn with its forms', async () => {
    const chat = await reopened('ws-retry')
    await chat.retry('u3')
    expect(api.send.mock.calls.at(-1)?.[1]).toEqual({ message: 'מה כתוב בטופס?', conversation_id: 'c1', scope: { document_ids: ['d3'] } })
  })

  it('works a restored answer\'s edited sentence out over its filter', async () => {
    const chat = await reopened('ws-rerun')
    await chat.rerun('u2', { ...query, all: [{ phrase: 'מספר פקס', morphology: 'he_noun' }] })
    expect(api.query.mock.calls.at(-1)?.[1]).toMatchObject({ scope: { filter: { folder: 'אבטלה' } } })
  })

  it('says a request from before its forms were kept reaches the whole library, before any way on is taken', async () => {
    const chat = await reopened('ws-unknown')
    const unknown = turn(chat, 'u5')
    const stubs = { UIcon: true, UButton: true, UInput: true, AnswerSentence: true, AnswerPlan: true, AnswerImport: true }
    const line = await mountSuspended(StudioAnswerLine, { props: { turn: unknown }, global: { stubs } })
    expect(line.find('[data-testid="studio-answer-scope-unknown"]').exists()).toBe(true)

    const known = await mountSuspended(StudioAnswerLine, { props: { turn: turn(chat, 'u1') }, global: { stubs } })
    expect(known.find('[data-testid="studio-answer-scope-unknown"]').exists()).toBe(false)

    // Its way on asks about the library: nothing is guessed in its place
    await chat.send(unknown.message.suggestions[0].message, { scope: unknown.scope })
    expect(api.send.mock.calls.at(-1)?.[1]).toEqual({ message: 'הישן', conversation_id: 'c1' })
  })

  it('never sends a stopped request again: a second click on «ביטול» sends nothing more', async () => {
    const chat = await reopened('ws-cancelled')
    api.send.mockResolvedValueOnce({ conversation_id: 'c1', message: { id: 'm8', role: 'assistant', kind: 'question', status: 'thinking' } })
    const sent = await chat.send('הסירו את הפקס מהטפסים האלה', { scope: turn(chat, 'u1').scope })
    await chat.cancel(sent.id)
    expect(turn(chat, sent.id).phase).toBe('cancelled')
    const calls = api.send.mock.calls.length

    expect(await chat.retry(sent.id)).toBeNull()
    expect(api.send.mock.calls).toHaveLength(calls)
    expect(turn(chat, sent.id).phase).toBe('cancelled')
  })

  it('keeps a failed turn, and sends nothing, while another request is still running', async () => {
    const chat = await reopened('ws-busy')
    api.send.mockResolvedValueOnce({ conversation_id: 'c1', message: { id: 'm8', role: 'assistant', kind: 'question', status: 'thinking' } })
    await chat.send('אילו טפסים מזכירים וואטסאפ?', { scope: null })
    const calls = api.send.mock.calls.length

    expect(await chat.retry('u3')).toBeNull()
    expect(api.send.mock.calls).toHaveLength(calls)
    expect(turn(chat, 'u3').phase).toBe('error')
  })

  it('offers «ניסיון נוסף» on a failed turn, none on a stopped one, and none on a reply with no words', async () => {
    const stubs = { UIcon: true, UInput: true, UButton: { props: ['label'], template: '<button type="button" v-bind="$attrs">{{ label }}</button>' } }
    const line = await mountSuspended(StudioAnswerLine, { props: { turn: { id: 't1', text: 'שנו את הלוגו', phase: 'thinking', scope: null, scopeUnknown: false, message: null, steps: [] } }, global: { stubs } })
    await line.get('[data-testid="studio-answer-cancel"]').trigger('click')
    expect(line.emitted('cancel')).toHaveLength(1)
    // Stopped: where «ביטול» was there is nothing to click, so a second click sends nothing
    await line.setProps({ turn: { id: 't1', text: 'שנו את הלוגו', phase: 'cancelled', scope: null, scopeUnknown: false, message: null } })
    expect(line.find('[data-testid="studio-answer-cancelled"]').exists()).toBe(true)
    expect(line.find('[data-testid="studio-answer-cancelled"] button').exists()).toBe(false)
    expect(line.emitted('retry')).toBeUndefined()

    const failed = await mountSuspended(StudioAnswerLine, { props: { turn: { id: 't2', text: 'שנו את הלוגו', phase: 'error', scope: null, scopeUnknown: false, message: null, error: { retryable: true } } }, global: { stubs } })
    await failed.get('[data-testid="studio-answer-retry"]').trigger('click')
    expect(failed.emitted('retry')).toHaveLength(1)

    const wordless = await mountSuspended(StudioAnswerLine, { props: { turn: { id: 'm2-turn', text: '', phase: 'error', scope: null, scopeUnknown: true, message: null, error: { retryable: true } } }, global: { stubs } })
    expect(wordless.find('[data-testid="studio-answer-retry"]').exists()).toBe(false)
  })
})
