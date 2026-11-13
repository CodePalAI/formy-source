/**
 * A request another studio page hands to the library's request bar, to be
 * asked there: its text and the forms it is about (a request's scope, null
 * for the whole library), in the workspace it belongs to. Held in memory, not
 * in the address: a scope can name hundreds of forms.
 */
export function useStudioPendingAsk() {
  return useState('studio-pending-ask', () => null)
}
