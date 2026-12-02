import { repeaterRootDefaults, resolveLiveRepeaterEntries } from './repeater-computed.js'

/**
 * Pin hidden scalar defaults and persist only applicable answers without replacing
 * the live draft or adding client-calculated values the server will recalculate.
 */
export function pruneInactiveRepeaterAnswers(formConfig, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return answers
  // Dynamic defaults such as today must match across groups and the saved snapshot.
  const defaults = repeaterRootDefaults(formConfig, answers)
  const rootedAnswers = Object.keys(defaults).length ? { ...answers, ...defaults } : answers
  let result = rootedAnswers

  for (const field of formConfig?.properties || []) {
    if (field?.type !== 'repeater' || !Array.isArray(rootedAnswers[field.id])) continue
    const conditionalIds = (field.repeater?.fields || []).filter(child => child.show_when).map(child => child.id)
    if (!conditionalIds.length) continue

    const entries = rootedAnswers[field.id]
    const effective = resolveLiveRepeaterEntries(field, entries, formConfig.properties, rootedAnswers)
    let changed = false
    const applicable = entries.map((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
      const inactive = conditionalIds.filter(id => Object.hasOwn(entry, id) && !Object.hasOwn(effective[index], id))
      if (!inactive.length) return entry
      changed = true
      return Object.fromEntries(Object.entries(entry).filter(([id]) => !inactive.includes(id)))
    })
    if (changed) result = { ...result, [field.id]: applicable }
  }

  return result
}

export function repeaterSubmissionOverrides(formConfig, answers) {
  const applicable = pruneInactiveRepeaterAnswers(formConfig, answers)
  if (applicable === answers) return {}
  return Object.fromEntries(
    Object.entries(applicable)
      .filter(([id, value]) => !Object.hasOwn(answers, id) || !Object.is(value, answers[id])),
  )
}
