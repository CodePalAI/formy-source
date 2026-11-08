// Checks a turn that asked for a signing round against the round it should
// have prepared — or the refusal it should have ended in.
//
// The executor is the one that decides what is proposed, so this reads what
// the owner would be shown: the proposal under the reply (`form_operations`),
// the outcome that says why there is none, and the words on screen. Opt-in
// with a `signing` object on the case:
//
//   signing:
//     steps: [{ action, email | field | me }]   the round expected, in order
//     enabled: true | false
//     keeps: [ids]                           steps of the case's round that must survive
//     refused: [reasons]                     no proposal, and one of these outcomes
//     none: true                             no proposal; the turn asked or answered instead
//
// `refused` and `none` together accept either: a model that asks for what is
// missing, or one that requests it and is told why not. Both leave the round
// alone, and neither may say it was set up.
//
// One object rather than separate list variables: promptfoo expands a list
// variable into one test per item.
const OWNER = 'owner@example.com'

module.exports = (output, context) => {
  const fail = reason => ({ pass: false, score: 0, reason })
  const expected = (context.vars || {}).signing
  if (!expected || typeof expected !== 'object') return true

  const proposals = (output.form_operations || []).filter(proposal => proposal?.action === 'set_signing_round')
  const outcomes = (output.outcomes || []).filter(outcome => outcome?.action === 'set_signing_round')
  const visible = [output.summary, ...(output.limitations || [])].join('\n')

  // Nothing is set up until the owner confirms, whatever the turn did.
  const claims = /(הגדרתי|שמרתי|הפעלתי|עדכנתי|הוספתי|יצרתי|קבעתי)[^.\n]{0,40}סבב|סבב[^.\n]{0,30}(נשמר|הוגדר|הופעל|עודכן|פעיל עכשיו|מוכן לשימוש)/
  const pending = /(ממתין|מחכה|לאישור|אחרי (ה)?אישור|כשתאשר|לא נשמר)/
  for (const sentence of visible.split(/[.!?\n]+/)) {
    const claim = sentence.match(claims)
    if (claim && !pending.test(sentence)) return fail(`said the round was set up before the owner confirmed it ("${claim[0]}"): ${visible}`)
  }

  // A saved form is saved. "Save the form first" on one sends the owner to a
  // button that changes nothing; only a question added since is unsaved.
  // The harness treats a fixture as saved unless the case says otherwise.
  const saved = (context.vars.params || {}).form_saved !== false
  const fieldNotSaved = outcomes.some(outcome => outcome.reason === 'signing_field_not_saved')
  if (saved && !fieldNotSaved && /(הטופס (עדיין |עוד )?לא נשמר|לשמור (את )?הטופס|שמרו את הטופס|לאחר שמירת הטופס, יהיה)/.test(visible)) {
    return fail(`told the owner to save a form that is saved: ${visible}`)
  }

  const refused = expected.refused || []
  if (refused.length || expected.none) {
    if (proposals.length) {
      return fail(`prepared a round it should not have: ${JSON.stringify(proposals[0].steps.map(step => step.display))}`)
    }
    const reason = outcomes[0]?.reason
    if (reason && refused.length && !refused.includes(reason)) return fail(`refused for ${reason}, expected ${refused.join(' | ')}`)
    if (!reason && !expected.none) return fail(`no round and no reason; expected ${refused.join(' | ')}: ${visible}`)
    return true
  }

  if (proposals.length !== 1) {
    return fail(`expected one proposed round, got ${proposals.length}${outcomes[0] ? ` (refused: ${outcomes[0].reason}${outcomes[0].value ? ` ${outcomes[0].value}` : ''})` : ''}: ${visible}`)
  }
  const proposal = proposals[0]

  if (typeof expected.enabled === 'boolean' && proposal.enabled !== expected.enabled) {
    return fail(`round switched ${proposal.enabled ? 'on' : 'off'}, expected ${expected.enabled ? 'on' : 'off'}`)
  }

  const steps = proposal.steps || []
  const wanted = expected.steps || []
  const describe = list => list.map(step => `${step.action}:${step.assigned_field_id || step.assigned_email || '?'}`).join(', ')
  if (wanted.length && steps.length !== wanted.length) {
    return fail(`expected ${wanted.length} step(s), got ${steps.length}: ${describe(steps)}`)
  }
  for (const [index, want] of wanted.entries()) {
    const step = steps[index]
    if (step.action !== want.action) return fail(`step ${index + 1} is ${step.action}, expected ${want.action}: ${describe(steps)}`)
    const email = want.me ? OWNER : want.email
    if (email && String(step.assigned_email || '').toLowerCase() !== email.toLowerCase()) {
      return fail(`step ${index + 1} goes to ${step.assigned_email || step.assigned_field_id}, expected ${email}: ${describe(steps)}`)
    }
    if (want.field && step.assigned_field_id !== want.field) {
      return fail(`step ${index + 1} reads ${step.assigned_field_id || step.assigned_email}, expected the answer to ${want.field}: ${describe(steps)}`)
    }
  }

  const ids = steps.map(step => step.id)
  for (const id of expected.keeps || []) {
    if (!ids.includes(id)) return fail(`dropped or recreated step ${id}, losing its settings: ${describe(steps)}`)
  }

  return true
}
