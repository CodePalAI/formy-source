import { parseJSON } from 'jsonc-eslint-parser'

export function findDuplicateJsonKeys(source) {
  const duplicates = []
  // Use the i18n toolchain's JSON AST: object parsing would already have lost
  // repeated keys, even when both occurrences contain the same translation.
  const ast = parseJSON(source, { jsonSyntax: 'JSON' })

  function visit(node, path) {
    if (node.type === 'JSONObjectExpression') {
      const keys = new Set()
      for (const property of node.properties) {
        const key = property.key.value
        const keyPath = [...path, key]
        if (keys.has(key)) {
          duplicates.push({
            path: keyPath.join('.'),
            line: property.key.loc.start.line,
            column: property.key.loc.start.column + 1,
          })
        }
        keys.add(key)
        visit(property.value, keyPath)
      }
    } else if (node.type === 'JSONArrayExpression') {
      node.elements.forEach((element, index) => visit(element, [...path, index]))
    }
  }

  visit(ast.body[0].expression, [])
  return duplicates
}
