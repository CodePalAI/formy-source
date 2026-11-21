import shallowClone from 'shallow-clone'
import typeOf from 'kind-of'
import isPlainObject from 'is-plain-object'

/**
 * `clone-deep` with a cycle guard.
 *
 * The published `clone-deep@4` walks a value through two mutually recursive
 * functions and keeps no record of what it has already visited, so any value
 * that can reach itself — a node that points at its parent, two answers that
 * reference each other, a reactive object exposing its own raw target — puts
 * the pair into an unbounded ping-pong and takes the tab down with
 * "Maximum call stack size exceeded". The respondent loses whatever they had
 * typed, and the stack that reaches us is two minified names alternating
 * forever, which names no field and no form.
 *
 * The fix is the standard one: remember each object the moment its copy
 * exists, before descending into it, and hand back that same copy the next
 * time the walk arrives at it. A self-referencing input therefore produces a
 * self-referencing clone, which is what the caller meant, instead of an
 * exception.
 *
 * Everything else is deliberately identical to the upstream implementation,
 * down to sharing its three primitives, because the cloner sits on the form
 * submit path and the difference between "copied" and "passed by reference"
 * decides whether an upload still arrives. In particular a `File`, a `Blob`
 * and any other non-plain object are returned by reference exactly as before:
 * copying them would strip the very payload being submitted.
 */
function cloneValue(val, instanceClone, seen) {
  switch (typeOf(val)) {
    case 'object':
      return cloneObjectDeep(val, instanceClone, seen)
    case 'array':
      return cloneArrayDeep(val, instanceClone, seen)
    default:
      return shallowClone(val)
  }
}

function cloneObjectDeep(val, instanceClone, seen) {
  if (typeof instanceClone === 'function') {
    return instanceClone(val)
  }

  if (instanceClone || isPlainObject(val)) {
    if (seen.has(val)) return seen.get(val)

    const res = new val.constructor()

    seen.set(val, res)
    for (const key in val) {
      res[key] = cloneValue(val[key], instanceClone, seen)
    }
    return res
  }

  return val
}

function cloneArrayDeep(val, instanceClone, seen) {
  if (seen.has(val)) return seen.get(val)

  const res = new val.constructor(val.length)
  seen.set(val, res)
  for (let i = 0; i < val.length; i++) {
    res[i] = cloneValue(val[i], instanceClone, seen)
  }
  return res
}

export default function cloneDeep(val, instanceClone) {
  return cloneValue(val, instanceClone, new WeakMap())
}
