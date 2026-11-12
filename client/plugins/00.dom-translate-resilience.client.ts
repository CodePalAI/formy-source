// Google Translate (and some other browser extensions) replace text nodes with
// their own <font>-wrapped translations, re-parenting nodes out from under Vue's
// virtual DOM. When Vue later calls removeChild/insertBefore on a node the
// translator has already moved, the native call throws NotFoundError
// ("The node ... is not a child of this node") and takes down the whole app
// (observed in Sentry as FORMY-PHP-M, from Vue's runtime patch/move).
//
// Making these two operations degrade to a no-op when the parent no longer
// matches keeps translated pages working instead of crashing. This is the
// well-established, framework-agnostic mitigation (the same approach the React
// team recommends). Legitimate code never calls removeChild/insertBefore with a
// mismatched parent — that path already throws — so only the error case changes.
export default defineNuxtPlugin(() => {
  if (typeof Node !== 'function' || !Node.prototype) return

  const originalRemoveChild = Node.prototype.removeChild
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) {
      return child
    }
    return originalRemoveChild.call(this, child) as T
  }

  const originalInsertBefore = Node.prototype.insertBefore
  Node.prototype.insertBefore = function <T extends Node>(this: Node, newNode: T, referenceNode: Node | null): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      return newNode
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T
  }
})
