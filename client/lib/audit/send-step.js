import { authoringPath } from './routes.js'

// Mirror SendStepEventPolicy on the API: the share page's "ready to send" card
// and its send buttons report a step and an action from these lists, and
// nothing else. The template the form came from is read by the server.
export const SEND_STEP_CONTRACT = 'send-step-v1'
export const SEND_STEP_EVENT = 'form.send_step'
export const SEND_STEP_PATH = '/forms/[form]/show/share'

export const SEND_STEPS = Object.freeze({
  ready_to_send: Object.freeze(['viewed', 'publish', 'verify', 'edit']),
  share: Object.freeze(['whatsapp', 'email', 'copy_link', 'prefill', 'open_form']),
})

/**
 * The only payload a send-step event may carry, rebuilt from scratch.
 * Returns null unless the page really is a form's share page and the step,
 * the action and the form id are all valid.
 */
export function sendStepPayload(pathname, { formId, step, action } = {}) {
  if (authoringPath(pathname, 'forms-slug-show-share') !== SEND_STEP_PATH) return null
  if (!Object.hasOwn(SEND_STEPS, String(step)) || !SEND_STEPS[step].includes(action)) return null
  if (!Number.isSafeInteger(formId) || formId < 1) return null
  return {
    url: SEND_STEP_PATH,
    path: SEND_STEP_PATH,
    targetId: formId,
    properties: { send_contract: SEND_STEP_CONTRACT, step, action },
  }
}
