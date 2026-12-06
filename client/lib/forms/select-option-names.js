/**
 * The answers as rules read them: a select answered with an option's id reads
 * as the option's name, which is what a condition compares against.
 *
 * Mirrors `FormLogicPropertyResolver::withSelectOptionNames` on the server.
 */
export function withSelectOptionNames(properties, values) {
  const named = { ...values }
  for (const field of properties || []) {
    const type = field?.type
    if ((type !== 'select' && type !== 'multi_select') || field.id == null) continue
    const value = named[field.id]
    if (value === undefined || value === null) continue

    const options = Array.isArray(field[type]?.options) ? field[type].options : []
    const name = (candidate) => {
      const option = options.find((op) => op?.id != null && op?.name != null
        && (op.id === candidate || op.name === candidate))
      return option ? option.name : candidate
    }
    named[field.id] = Array.isArray(value) ? value.map(name) : name(value)
  }
  return named
}
