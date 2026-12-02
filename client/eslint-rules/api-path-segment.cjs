/**
 * Every value in an API request's path goes through a segment helper.
 *
 * A request carries the visitor's session, and a value used as written can
 * leave its segment: "../x" or "x?y" chooses another API route under that
 * session. Route params arrive decoded ("..%2Fx" is "../x"), and form data
 * such as a field id is written by other people, so the rule does not try to
 * tell a safe value from an unsafe one: every value is wrapped.
 *
 * It checks the first argument of a request call (apiService.*, opnFetch,
 * useOpnApi, $fetch, fetch, useFetch, useLazyFetch, studio's postWithin, and
 * the get/post/put/patch/delete/request methods of anything named api, ...Api
 * or apiService). When that argument is a name, it reads the const of that
 * name in scope if the const is a template literal or a concatenation:
 *   - in a template literal, every value before the query string must be a
 *     call to an allowed helper. A leading value before any text (a base URL)
 *     is the origin, not a segment, and is left alone;
 *   - after the query string starts, a value that follows "key=" must be
 *     encoded (encodeURIComponent or a helper) or a number or boolean literal.
 *     A whole query string ("?${params}") is left alone;
 *   - a "+" concatenation that starts with a path is refused outright.
 *
 * It cannot see a URL held in a let, reassigned, passed in as a parameter or
 * built by a function; a value routed through a helper call it does not know;
 * or a request function under another name. Those need a reviewer.
 */
const HELPERS = new Set(['pathSegment', 'formPathSegment', 'participantTokenSegment', 'linkTokenSegment'])
// postWithin is api/studio.js's own wrapper of apiService.post with a deadline.
const FETCHERS = new Set(['opnFetch', 'useOpnApi', '$fetch', 'fetch', 'useFetch', 'useLazyFetch', 'postWithin'])
const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'request'])
const API_OBJECT = /^(api|apiService|\w+Api)$/

function nameOf(node) {
  if (!node) return null
  if (node.type === 'Identifier') return node.name
  if (node.type === 'MemberExpression' && !node.computed) return node.property.name
  return null
}

function isRequestCall(callee) {
  if (callee.type === 'Identifier') return FETCHERS.has(callee.name)
  if (callee.type !== 'MemberExpression' || callee.computed) return false
  if (nameOf(callee.object) === 'apiService') return true
  if (nameOf(callee.object) === '$fetch') return true
  return METHODS.has(callee.property.name) && API_OBJECT.test(nameOf(callee.object) || '')
}

function startsWithPath(node) {
  if (node.type === 'Literal') return typeof node.value === 'string' && node.value.startsWith('/')
  if (node.type === 'TemplateLiteral') return node.quasis[0].value.cooked.startsWith('/')
  if (node.type === 'BinaryExpression' && node.operator === '+') return startsWithPath(node.left)
  return false
}

function isHelperCall(node) {
  return node.type === 'CallExpression' && node.callee.type === 'Identifier' && HELPERS.has(node.callee.name)
}

// A query value is encoded, or is a number or a boolean written in place.
function isEncodedQueryValue(node) {
  if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
    return node.callee.name === 'encodeURIComponent' || HELPERS.has(node.callee.name)
  }
  return node.type === 'Literal' && (typeof node.value === 'number' || typeof node.value === 'boolean')
}

// The URL a request is sent to, when it is a const in scope written as a
// template literal or a concatenation: `const url = `/x/${id}`; get(url)`.
function resolvedUrl(identifier, scope) {
  for (let current = scope; current; current = current.upper) {
    const variable = current.set.get(identifier.name)
    if (!variable) continue
    if (variable.defs.length !== 1) return null
    const [def] = variable.defs
    if (def.type !== 'Variable' || def.parent.kind !== 'const' || !def.node.init) return null
    const { init } = def.node
    return init.type === 'TemplateLiteral' || (init.type === 'BinaryExpression' && init.operator === '+') ? init : null
  }
  return null
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Every value in an API request path goes through a segment helper.' },
    schema: [],
    messages: {
      query: 'Encode the query value "{{value}}" with encodeURIComponent(): a raw value can add or replace query parameters.',
      raw: 'Pass "{{value}}" through pathSegment() (or a narrower segment helper): a raw value can leave its API path segment.',
      concat: 'Build an API path as a template literal with every value through pathSegment(), not with "+".',
    },
  },
  create(context) {
    const source = context.sourceCode ?? context.getSourceCode()
    return {
      CallExpression(node) {
        if (!isRequestCall(node.callee)) return
        let [target] = node.arguments
        if (!target) return
        if (target.type === 'Identifier') {
          target = resolvedUrl(target, source.getScope(node))
          if (!target) return
        }
        if (target.type === 'BinaryExpression' && target.operator === '+' && startsWithPath(target)) {
          context.report({ node: target, messageId: 'concat' })
          return
        }
        if (target.type !== 'TemplateLiteral') return
        const { quasis, expressions } = target
        let inQuery = false
        for (let i = 0; i < expressions.length; i++) {
          const before = quasis[i].value.cooked
          inQuery = inQuery || /[?#]/.test(before)
          const value = expressions[i]
          if (inQuery) {
            // A whole query string ("?${params}", "&${more}") is left alone;
            // a value after "key=" is checked.
            if (/=$/.test(before) && !isEncodedQueryValue(value)) {
              context.report({ node: value, messageId: 'query', data: { value: source.getText(value) } })
            }
            continue
          }
          if (i === 0 && before === '') continue
          if (!isHelperCall(value)) {
            context.report({ node: value, messageId: 'raw', data: { value: source.getText(value) } })
          }
        }
      },
    }
  },
}
