/**
 * What the members of a workspace an enterprise contract covers should be
 * told about it, worked out from the usage payload alone so every surface says
 * the same thing.
 *
 * At most one notice per subject (the contract's phase, AI, messages), the
 * most severe first. The meters only matter while the contract entitles: once
 * only export is left the workspace is back on its owner's own plan, and an AI
 * figure would describe a pool nobody draws from any more.
 */

const ENTITLING_PHASES = new Set(['active', 'grace'])

/**
 * @param {object|null} usage the `enterprise` block of
 *   `GET /open/workspaces/{workspace}/enterprise/usage`
 * @param {object} [options]
 * @param {string[]} [options.subjects] which subjects to consider
 * @returns {Array<{ key: string, subject: 'contract'|'ai'|'messages', tone: 'error'|'warning', dismissible: boolean }>}
 */
export function enterpriseNotices(usage, { subjects = ['contract', 'ai', 'messages'] } = {}) {
  if (!usage?.contract) return []
  const wanted = new Set(subjects)
  const notices = []
  const phase = usage.contract.phase

  if (wanted.has('contract')) {
    if (phase === 'export_only') {
      // The export window is the last chance to take the library out, so it
      // is never hidden.
      notices.push({ key: 'export_only', subject: 'contract', tone: 'error', dismissible: false })
    } else if (phase === 'grace') {
      notices.push({ key: 'grace', subject: 'contract', tone: 'warning', dismissible: true })
    }
  }

  if (!ENTITLING_PHASES.has(phase)) return notices

  const ai = usage.ai
  if (wanted.has('ai') && ai) {
    if (ai.paused_manually) {
      notices.push({ key: 'ai_paused_manually', subject: 'ai', tone: 'error', dismissible: true })
    } else if (ai.paused) {
      notices.push({ key: 'ai_paused', subject: 'ai', tone: 'error', dismissible: true })
    } else if (ai.level === 'full') {
      notices.push({ key: 'ai_full', subject: 'ai', tone: 'warning', dismissible: true })
    } else if (ai.level === 'warn') {
      notices.push({ key: 'ai_warn', subject: 'ai', tone: 'warning', dismissible: true })
    }
  }

  const messages = usage.messages
  if (wanted.has('messages') && messages) {
    if (messages.level === 'full' || messages.level === 'paused') {
      notices.push({ key: 'messages_full', subject: 'messages', tone: 'warning', dismissible: true })
    } else if (messages.level === 'warn') {
      notices.push({ key: 'messages_warn', subject: 'messages', tone: 'warning', dismissible: true })
    }
  }

  return notices
}

/**
 * Where a hidden notice is remembered. Tied to the contract year and to the
 * limit, so a new year or a pack Formy adds brings it back if it still holds.
 */
export function noticeStorageKey(usage, notice) {
  const contract = usage?.contract ?? {}
  const meter = notice.subject === 'ai' ? usage?.ai : notice.subject === 'messages' ? usage?.messages : null
  return [
    'formy:enterprise-notice',
    contract.id ?? '',
    contract.period_start ?? '',
    notice.key,
    meter?.limit ?? '',
  ].join(':')
}
