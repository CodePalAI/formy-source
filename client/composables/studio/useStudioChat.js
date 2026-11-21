import { computed, onScopeDispose, toValue } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { ENTERPRISE_USAGE_ROOT } from '~/lib/enterprise/usage-query'
import { normalizeChatMessage, normalizeConversation, normalizePage, normalizeRun, normalizeTurn } from '~/lib/studio/normalize'
import {
  applyError,
  applyMessage,
  applyRerun,
  applyTurn,
  createTurn,
  isSettled,
  scopeBody,
  scopeFromAnswer,
  THINKING_MAX_POLLS,
  THINKING_POLL_MS,
  turnsFromMessages,
} from '~/lib/studio/chat'
import { withoutArabic } from '~/lib/studio/dsl'

/** POST /query takes the Arabic of at most this many changed or added phrases. */
const ARABIC_FOR_MAX = 8

function isNotFound(cause) {
  return Number(cause?.status ?? cause?.statusCode) === 404
}

let localId = 0
function localTurnId() {
  localId += 1
  return `turn-${Date.now()}-${localId}`
}

/**
 * The conversation on the library page: "מה תרצו לעשות?".
 *
 * Every message is a turn (see `~/lib/studio/chat`). `POST /chat` either
 * answers at once or says it is thinking; a thinking turn is read back from
 * the conversation until it settles, its steps updating as it goes. The
 * conversation is kept for the session per workspace, so returning from a
 * plan finds it where it was. An API from before the chat (404) gets the
 * request as a run, the way the studio worked before, and the chat is not
 * tried again this session.
 */
export function useStudioChat(workspaceId) {
  const queryClient = useQueryClient()
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const store = useState('studio-chat', () => ({}))
  const timers = new Set()
  let disposed = false

  const thread = computed(() => {
    const key = String(wsId.value ?? '')
    if (!store.value[key]) store.value[key] = { conversationId: null, turns: [], legacy: false, scope: null, generation: 0 }
    return store.value[key]
  })

  function update(turnId, change) {
    thread.value.turns = thread.value.turns.map(turn => (turn.id === turnId ? change(turn) : turn))
  }

  function settle(turnId, message) {
    update(turnId, turn => applyMessage(turn, message))
    afterSettle(message)
  }

  function fail(turnId, cause) {
    update(turnId, turn => applyError(turn, { cause, retryable: true }))
    // A refused or failed turn moved an organisation's pool too: refunded,
    // or found paused.
    queryClient.invalidateQueries({ queryKey: ENTERPRISE_USAGE_ROOT })
  }

  /** A queued turn (`GET /chat/turns/{id}`), read until it settles. */
  function pollTurn(turnId, serverTurnId, generation, attempt = 0) {
    if (disposed || generation !== thread.value.generation) return
    if (attempt >= THINKING_MAX_POLLS) {
      fail(turnId, { status: 408 })
      return
    }

    const timer = setTimeout(() => {
      timers.delete(timer)
      if (disposed || generation !== thread.value.generation) return
      const current = thread.value.turns.find(entry => entry.id === turnId)
      if (!current || isSettled(current)) return
      studioApi.chat.turn(wsId.value, serverTurnId)
        .then((response) => {
          if (generation !== thread.value.generation) return
          const record = normalizeTurn(response)
          if (!record) {
            pollTurn(turnId, serverTurnId, generation, attempt + 1)
            return
          }
          if (record.conversationId) thread.value.conversationId = record.conversationId
          update(turnId, turn => applyTurn(turn, record))
          if (record.status === 'queued' || record.status === 'running') {
            pollTurn(turnId, serverTurnId, generation, attempt + 1)
            return
          }
          afterSettle(record.result)
        })
        .catch(() => pollTurn(turnId, serverTurnId, generation, attempt + 1))
    }, THINKING_POLL_MS)
    timers.add(timer)
  }

  function afterSettle(message) {
    if (message?.kind === 'change') queryClient.invalidateQueries({ queryKey: ['studio', wsId.value, 'runs'] })
    queryClient.invalidateQueries({ queryKey: ['studio', wsId.value, 'chat'] })
    // What the turn cost, or its refund when it needed no model.
    queryClient.invalidateQueries({ queryKey: ENTERPRISE_USAGE_ROOT })
  }

  function poll(turnId, messageId, generation, attempt = 0) {
    if (disposed || generation !== thread.value.generation) return
    if (attempt >= THINKING_MAX_POLLS) {
      fail(turnId, { status: 408 })
      return
    }

    const timer = setTimeout(() => {
      timers.delete(timer)
      if (disposed || generation !== thread.value.generation) return
      studioApi.chat.get(wsId.value, thread.value.conversationId)
        .then((response) => {
          if (generation !== thread.value.generation) return
          const conversation = normalizeConversation(response)
          const message = conversation?.messages.find(entry => entry.id === messageId)
          if (!message) {
            poll(turnId, messageId, generation, attempt + 1)
            return
          }
          if (message.status === 'thinking' || message.status === 'pending') {
            update(turnId, turn => applyMessage(turn, message))
            poll(turnId, messageId, generation, attempt + 1)
            return
          }
          settle(turnId, message)
        })
        .catch(() => poll(turnId, messageId, generation, attempt + 1))
    }, THINKING_POLL_MS)
    timers.add(timer)
  }

  function viaRuns(text, scope) {
    const body = { instruction: text }
    const target = scopeBody(scope)
    if (target?.document_ids) body.document_ids = target.document_ids
    else if (target?.filter) body.filter = target.filter

    return studioApi.runs.create(wsId.value, body).then((response) => {
      const run = normalizeRun(response)
      if (!run?.id) throw new Error('missing run id')
      return normalizeChatMessage({ id: `legacy-${run.id}`, role: 'assistant', kind: 'change', run: response?.run ?? response })
    })
  }

  /**
   * Sends one message about `scope` (or the thread's own scope, such as the
   * documents an answer found). Resolves with the settled or thinking turn.
   */
  function send(text, { scope } = {}) {
    const message = String(text ?? '').trim()
    if (!message || !wsId.value || thread.value.turns.some(turn => !isSettled(turn))) return Promise.resolve(null)

    const effectiveScope = scope === undefined ? thread.value.scope : scope
    const turn = createTurn({ id: localTurnId(), text: message, scope: effectiveScope })
    thread.value.turns = [...thread.value.turns, turn]
    const generation = thread.value.generation

    const body = { message }
    if (thread.value.conversationId) body.conversation_id = thread.value.conversationId
    const target = scopeBody(effectiveScope)
    if (target) body.scope = target

    const request = thread.value.legacy
      ? viaRuns(message, effectiveScope)
      : studioApi.chat.send(wsId.value, body)
        .then((response) => {
          if (response?.conversation_id) thread.value.conversationId = String(response.conversation_id)
          // A queued turn (the async API) is read back until it settles.
          const record = normalizeTurn(response)
          if (record) return { turn: record }
          const answer = normalizeChatMessage(response?.message ?? response)
          if (!answer) throw new Error('empty answer')
          return answer
        })
        .catch((cause) => {
          if (!isNotFound(cause)) throw cause
          thread.value.legacy = true
          return viaRuns(message, effectiveScope)
        })

    return request
      .then((answer) => {
        if (generation !== thread.value.generation) return null
        if (answer?.turn) {
          if (answer.turn.conversationId) thread.value.conversationId = answer.turn.conversationId
          update(turn.id, current => applyTurn(current, answer.turn))
          if (answer.turn.status === 'queued' || answer.turn.status === 'running') pollTurn(turn.id, answer.turn.id, generation)
          else afterSettle(answer.turn.result)
        } else if (answer.status === 'thinking' || answer.status === 'pending') {
          update(turn.id, current => applyMessage(current, answer))
          poll(turn.id, answer.id, generation)
        } else {
          settle(turn.id, answer)
        }
        return thread.value.turns.find(entry => entry.id === turn.id) ?? null
      })
      .catch((cause) => {
        if (generation !== thread.value.generation) return null
        fail(turn.id, cause)
        return thread.value.turns.find(entry => entry.id === turn.id) ?? null
      })
  }

  /** Stops a turn that is still thinking. */
  function cancel(turnId) {
    const turn = thread.value.turns.find(entry => entry.id === turnId)
    if (!turn || isSettled(turn)) return Promise.resolve(null)
    const generation = thread.value.generation
    update(turnId, current => ({ ...current, phase: 'cancelled' }))
    if (!turn.turnId) return Promise.resolve(null)
    return studioApi.chat.cancel(wsId.value, turn.turnId)
      .then((response) => {
        if (generation !== thread.value.generation) return null
        const record = normalizeTurn(response)
        if (record?.status === 'done') update(turnId, current => applyTurn(current, record))
        return record
      })
      .catch(() => null)
  }

  /**
   * Runs an answer's reading again with an edit (an interpretation chip), or a
   * literal search when the model is unavailable: code only, no model call.
   */
  /**
   * The reading again, as edited in its sentence. `arabicFor`: the phrases
   * changed or added there, for the server to find their Arabic as a first
   * answer would (up to 8). Any that comes back with none was searched in
   * Hebrew alone; with `notify` (the answer reaches Arabic) the answer says so.
   */
  function rerun(turnId, query, { arabicFor = [], notify = false } = {}) {
    const turn = thread.value.turns.find(entry => entry.id === turnId)
    if (!turn || !query || !wsId.value) return Promise.resolve(null)
    const body = { query }
    const target = scopeBody(turn.scope)
    if (target) body.scope = target
    const asked = [...new Set(arabicFor.map(phrase => String(phrase ?? '').trim()).filter(Boolean))].slice(0, ARABIC_FOR_MAX)
    if (asked.length) body.arabic_for = asked
    return studioApi.query(wsId.value, body).then((response) => {
      const answer = response?.message ?? response
      const message = normalizeChatMessage({ kind: 'question', ...answer, query: response?.query ?? answer?.query ?? query })
      if (message) {
        message.hebrewOnly = notify ? withoutArabic(message.query, asked) : []
        update(turnId, current => applyRerun(current, message))
      }
      return message
    })
  }

  /**
   * «ניסיון נוסף»: a failed turn's message, sent again in its place about the
   * same forms. A stopped turn is not asked again: its stop may still be
   * settling on the server, and a second click on «ביטול» would send what the
   * person meant to stop. Nothing is taken away unless it is sent: a turn with
   * no words of its own, or one while another request still runs, stays.
   */
  function retry(turnId) {
    const turn = thread.value.turns.find(entry => entry.id === turnId)
    if (!turn || turn.phase !== 'error' || !String(turn.text ?? '').trim() || !wsId.value) return Promise.resolve(null)
    if (thread.value.turns.some(entry => !isSettled(entry))) return Promise.resolve(null)
    thread.value.turns = thread.value.turns.filter(entry => entry.id !== turnId)
    return send(turn.text, { scope: turn.scope })
  }

  /** "בחירת המסמכים האלה": the next message is about what this answer found. */
  function selectAnswer(turnId) {
    const turn = thread.value.turns.find(entry => entry.id === turnId)
    const scope = scopeFromAnswer(turn?.message)
    if (scope) thread.value.scope = scope
    return scope
  }

  function setScope(scope) {
    thread.value.scope = scope ?? null
  }

  function stopTimers() {
    timers.forEach(timer => clearTimeout(timer))
    timers.clear()
  }

  /** A fresh conversation; the history keeps the old one. */
  function reset() {
    stopTimers()
    thread.value.generation += 1
    thread.value.conversationId = null
    thread.value.turns = []
    thread.value.scope = null
  }

  /** Opens a conversation from the history. */
  function open(conversationId) {
    if (!conversationId || !wsId.value) return Promise.resolve(null)
    return studioApi.chat.get(wsId.value, conversationId).then((response) => {
      const conversation = normalizeConversation(response)
      if (!conversation) return null
      stopTimers()
      thread.value.generation += 1
      thread.value.conversationId = conversation.id
      thread.value.turns = turnsFromMessages(conversation.messages)
      thread.value.scope = null
      return conversation
    })
  }

  onScopeDispose(() => {
    disposed = true
    stopTimers()
  })

  return {
    turns: computed(() => thread.value.turns),
    conversationId: computed(() => thread.value.conversationId),
    scope: computed(() => thread.value.scope),
    legacy: computed(() => thread.value.legacy),
    busy: computed(() => thread.value.turns.some(turn => !isSettled(turn))),
    send,
    retry,
    cancel,
    rerun,
    selectAnswer,
    setScope,
    reset,
    open,
  }
}

/** Earlier conversations, newest first. `unavailable` on an API without the chat. */
export function useStudioChatHistory(workspaceId, { enabled = true, page = 1 } = {}) {
  const wsId = computed(() => toValue(workspaceId) ?? null)
  const query = useQuery({
    queryKey: computed(() => ['studio', wsId.value, 'chat', 'history', toValue(page) || 1]),
    queryFn: ({ signal }) => studioApi.chat.list(wsId.value, { page: toValue(page) || 1 }, { signal }),
    enabled: computed(() => Boolean(wsId.value) && toValue(enabled) !== false),
    staleTime: 10_000,
    retry: (count, cause) => count < 1 && !isNotFound(cause),
  })

  const pageData = computed(() => normalizePage(query.data.value))

  return {
    query,
    conversations: computed(() => pageData.value.items.map(normalizeConversation).filter(Boolean)),
    total: computed(() => pageData.value.total),
    lastPage: computed(() => pageData.value.lastPage),
    unavailable: computed(() => isNotFound(query.error.value)),
  }
}
