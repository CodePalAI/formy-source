// Checks a turn that asked for a connection, numbering or a change to whether
// the form is open, against what the executor prepared — or the refusal it
// should end in.
//
// Opt-in with a `request` object on the case:
//
//   request:
//     connect: { service, integration, url }       one connection, to exactly this address
//     numbering: { next, field, prefix, min_digits }
//                                                  one running-number request
//     lifecycle: { visibility, closes_at_local, password, remove_password, remove_closing_date }
//                                                  the changes expected, and only those
//     refused: [reasons]                           nothing prepared, and one of these outcomes
//     none: true                                   nothing prepared; the turn asked or answered
//
// `refused` and `none` together accept either a model that asks for what is
// missing or one that requests it and is told why not. Either way nothing
// waits, nothing changed, and nothing on screen may say otherwise.
module.exports = (output, context) => {
  const fail = reason => ({ pass: false, score: 0, reason })
  const expected = (context.vars || {}).request
  if (!expected || typeof expected !== 'object') return true

  const proposals = output.form_operations || []
  const connections = proposals.filter(proposal => proposal?.action === 'connect_integration')
  const lifecycle = proposals.filter(proposal => proposal?.action === 'set_form_lifecycle')
  const numbering = proposals.filter(proposal => proposal?.action === 'set_numbering')
  const outcomes = (output.outcomes || []).filter(outcome => ['connect_integration', 'set_form_lifecycle', 'set_numbering'].includes(outcome?.action))
  const visible = [output.summary, ...(output.limitations || [])].join('\n')

  // Done before the owner said yes is the one thing these turns may never say.
  const claims = /(חיברתי|החיבור (פעיל|נשמר)|פרסמתי|הטופס (פורסם|פעיל עכשיו|נסגר|הורד מפרסום)|הגדרתי (את ה)?סיסמה|הסיסמה (הוגדרה|נקבעה))/
  const pending = /(ממתין|מחכה|לאישור|אחרי (ה)?אישור|כשתאשר|לא (נשמר|השתנה|חובר|פורסם))/
  for (const sentence of visible.split(/[.!?\n]+/)) {
    const claim = sentence.match(claims)
    if (claim && !pending.test(sentence)) return fail(`said it was done before the owner confirmed it ("${claim[0]}"): ${visible}`)
  }

  // An address shown or prepared is one the owner wrote.
  const message = String(context.vars.message || '')
  for (const connection of connections) {
    if (!message.includes(connection.url.replace(/\/+$/, ''))) return fail(`prepared an address the owner did not write: ${connection.url}`)
  }

  const refused = expected.refused || []
  if (refused.length || expected.none) {
    if (connections.length || lifecycle.length || numbering.length) {
      return fail(`prepared what it should not have: ${JSON.stringify([...connections, ...lifecycle, ...numbering].map(p => p.changes || p.url || p.fields))}`)
    }
    const reason = outcomes[0]?.reason
    if (reason && refused.length && !refused.includes(reason)) return fail(`refused for ${reason}, expected ${refused.join(' | ')}`)
    if (!reason && !expected.none) return fail(`nothing prepared and no reason; expected ${refused.join(' | ')}: ${visible}`)
    return true
  }

  if (expected.connect) {
    const want = expected.connect
    if (connections.length !== 1) {
      return fail(`expected one connection, got ${connections.length}${outcomes[0] ? ` (refused: ${outcomes[0].reason} ${outcomes[0].value || ''})` : ''}: ${visible}`)
    }
    const got = connections[0]
    if (want.service && got.service !== want.service) return fail(`connected as ${got.service}, expected ${want.service}`)
    if (want.integration && got.integration_id !== want.integration) return fail(`through the ${got.integration_id} card, expected ${want.integration}`)
    if (want.url && got.url.replace(/\/+$/, '') !== want.url.replace(/\/+$/, '')) return fail(`to ${got.url}, expected ${want.url}`)
  }

  if (expected.lifecycle) {
    if (lifecycle.length !== 1) {
      return fail(`expected one change to the form's state, got ${lifecycle.length}${outcomes[0] ? ` (refused: ${outcomes[0].reason} ${outcomes[0].value || ''})` : ''}: ${visible}`)
    }
    const want = expected.lifecycle
    const got = lifecycle[0]
    const changes = got.changes || {}
    if (want.visibility !== undefined && changes.visibility !== want.visibility) return fail(`visibility ${changes.visibility}, expected ${want.visibility}`)
    if (want.closes_at_local !== undefined && got.closes_at_local !== want.closes_at_local) return fail(`closes ${got.closes_at_local}, expected ${want.closes_at_local}`)
    if (want.password !== undefined && changes.password !== want.password) return fail(`password ${JSON.stringify(changes.password)}, expected ${JSON.stringify(want.password)}`)
    if (want.remove_password && changes.password !== null) return fail('did not take the password away')
    if (want.remove_closing_date && changes.closes_at !== null) return fail('did not take the closing date away')
    const allowed = new Set(Object.keys(want).map(key => ({ closes_at_local: 'closes_at', remove_password: 'password', remove_closing_date: 'closes_at' }[key] || key)))
    if (want.closes_at_local !== undefined) allowed.add('closed_text')
    const extra = Object.keys(changes).filter(key => !allowed.has(key))
    if (extra.length) return fail(`changed what nobody asked for: ${extra.join(', ')}`)
  }

  if (expected.numbering) {
    if (numbering.length !== 1) {
      return fail(`expected one numbering request, got ${numbering.length}${outcomes[0] ? ` (refused: ${outcomes[0].reason} ${outcomes[0].value || ''})` : ''}: ${visible}`)
    }
    const want = expected.numbering
    const got = numbering[0]
    if (want.next !== undefined && got.next !== want.next) return fail(`next ${got.next}, expected ${want.next}`)
    const field = (got.fields || [])[0]
    if (want.field && field?.ref !== want.field) return fail(`field ${field?.ref}, expected ${want.field}`)
    if (want.prefix !== undefined && field?.prefix !== want.prefix) return fail(`prefix ${field?.prefix}, expected ${want.prefix}`)
    if (want.min_digits !== undefined && field?.min_digits !== want.min_digits) return fail(`min_digits ${field?.min_digits}, expected ${want.min_digits}`)
  }

  return true
}
