/**
 * Decides when an AI chat turn has to ask before it acts.
 *
 * The assistant applies its work immediately, which is right for the edits it
 * spends most of its time on: adding a field, rewording a label, reordering a
 * page. Those are visible the moment they land and undoable from the transcript.
 *
 * Two things it can do are not like that, and both destroy data rather than
 * change it:
 *
 *   - Removing a block from a form that already has submissions. Every answer
 *     ever given is stored under its block's uuid, so the block leaving takes
 *     the answers with it. The transcript's undo lives in the modal's memory
 *     and dies when the modal closes, which makes the loss permanent in
 *     practice a few seconds later.
 *   - Switching the filling experience. The two modes do not accept the same
 *     block types, so the switch prunes whatever the target mode cannot hold —
 *     blocks nobody named in the request.
 *
 * The rule this module encodes is therefore not "confirm form-level things" but
 * **confirm when something would be destroyed**. A turn that only adds and
 * edits never stops to ask; a style switch that prunes nothing applies at once,
 * exactly as the manual switch in the editor settings does. Asking for a
 * confirmation the owner cannot meaningfully refuse is how confirmations stop
 * being read.
 */

import { computeBlocksToRemove } from '~/lib/forms/presentation-style'

export const CONFIRM_REASON_DATA_LOSS = 'data_loss'
export const CONFIRM_REASON_STYLE_PRUNE = 'style_prune'

/**
 * Blocks present in `current` that `next` no longer holds, matched on the uuid
 * answers are keyed by. Name changes and reordering are invisible here on
 * purpose: only a block that has actually gone can take answers with it.
 *
 * @param {Array} current the block list the editor holds now
 * @param {Array} next    the block list the turn produced
 * @returns {Array} the removed blocks, as they were before removal
 */
export function removedBlocks(current, next) {
  if (!Array.isArray(current) || !Array.isArray(next)) return []

  const survivingIds = new Set(
    next.map(block => block?.id).filter(Boolean)
  )

  return current.filter(block => block?.id && !survivingIds.has(block.id))
}

/** The shape the confirmation card renders one impact row from. */
function toImpactRow(block) {
  return {
    id: block?.id ?? null,
    type: block?.type ?? null,
    name: block?.name ?? '',
  }
}

/**
 * Work out whether a turn's result has to be confirmed, and what it would cost.
 *
 * Returns `null` when the turn can simply be applied, which is the common case.
 *
 * @param {object}  options
 * @param {object}  options.form           the working form, as the editor holds it
 * @param {?Array}  options.properties     the block list the turn produced, or null
 * @param {Array}   options.changes        the turn's change summary
 * @param {Array}   options.proposals      form-level actions the turn asked for
 * @param {boolean} options.hasSubmissions whether answers already exist
 * @returns {?object} a confirmation, or null when nothing needs asking
 */
export function buildConfirmation({
  form,
  properties = null,
  changes = [],
  proposals = [],
  hasSubmissions = false,
} = {}) {
  const currentProperties = Array.isArray(form?.properties) ? form.properties : []

  const styleProposal = (Array.isArray(proposals) ? proposals : []).find(
    proposal => proposal?.action === 'set_presentation_style'
  )
  const style = styleProposal?.style ?? null

  // What the block edits themselves would remove — only a reason to stop when
  // there are answers to lose.
  const removedByEdit = Array.isArray(properties)
    ? removedBlocks(currentProperties, properties)
    : []
  const editDestroys = hasSubmissions && removedByEdit.length > 0

  // The mode switch is applied *after* this turn's block edits, whether those
  // land now or on confirm, so the prune is computed against the list the form
  // will actually hold by then — not the one it holds this instant.
  //
  // Matched back by type because that is the only thing the prune actually
  // tests: names are author-supplied, may repeat, and may be empty.
  const postEditProperties = Array.isArray(properties) ? properties : currentProperties
  const prunedTypes = style
    ? new Set(computeBlocksToRemove({ properties: postEditProperties }, style).map(entry => entry.type))
    : new Set()
  const removedByStyle = style
    ? postEditProperties.filter(block => prunedTypes.has(block?.type))
    : []
  const styleDestroys = removedByStyle.length > 0

  if (!editDestroys && !styleDestroys) return null

  // A style switch that prunes nothing rides along with a withheld edit rather
  // than applying on its own: the owner is already being asked, and splitting
  // one request across an immediate change and a pending one is harder to
  // follow than holding both.
  const reasons = []
  if (editDestroys) reasons.push(CONFIRM_REASON_DATA_LOSS)
  if (styleDestroys) reasons.push(CONFIRM_REASON_STYLE_PRUNE)

  // Deduplicated because a block can be lost to both at once, and it must be
  // listed — and counted — once. Removals the edit makes are listed only when
  // the edit is being held back; when it has already been applied they are not
  // something the owner is still being asked about.
  const removes = []
  const seen = new Set()
  for (const block of [...(editDestroys ? removedByEdit : []), ...removedByStyle]) {
    const key = block?.id ?? block?.name
    if (!key || seen.has(key)) continue
    seen.add(key)
    removes.push(toImpactRow(block))
  }

  return {
    reasons,
    // Held back only when the *edit* is the destructive part. When the block
    // edits are harmless and only the mode switch destroys anything, they are
    // applied at once and this stays null — otherwise declining the switch
    // would silently throw away the field the same sentence asked for.
    properties: editDestroys ? properties : null,
    changes: editDestroys && Array.isArray(changes) ? changes : [],
    style,
    removes,
    hasSubmissions: Boolean(hasSubmissions),
    status: 'pending',
  }
}
