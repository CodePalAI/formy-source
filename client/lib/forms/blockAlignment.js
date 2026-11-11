/**
 * Text alignment for the blocks BlockRenderer draws itself.
 *
 * `align` is authored through exactly one control (BlockOptions), and that
 * control is only rendered for `nf-text`, `nf-image` and `nf-video`. Every
 * other block that reaches this helper — the computed read-out, and `nf-audio`,
 * whose full-width flex player cannot respond to `text-align` — has no way to
 * set it, so an `align` found there is a leftover editor default rather than an
 * author decision and must not win over the form's own direction. Honouring it
 * is what rendered Hebrew computed values flush-left inside RTL forms.
 */
export const ALIGNABLE_BLOCK_TYPES = Object.freeze(['nf-text', 'nf-image', 'nf-video'])

const ALIGN_CLASSES = Object.freeze({
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
  justify: 'text-justify',
})

export function resolveBlockAlignClass(field, formDirection) {
  const authored = ALIGN_CLASSES[resolveBlockAlign(field)]
  if (authored) return authored

  return formDirection === 'rtl' ? 'text-right' : 'text-left'
}

/**
 * The author's alignment, or `null` when there is none to honour.
 *
 * Same gate as `resolveBlockAlignClass` but returning the raw value, because
 * the PDF pipeline needs it as a class *modifier* rather than a Tailwind class,
 * and because "the author set nothing" has to stay distinguishable there: a PDF
 * block with no authored alignment emits no rule at all and inherits the
 * document's own direction, which is what keeps every existing document
 * byte-identical.
 */
export function resolveBlockAlign(field) {
  if (!ALIGNABLE_BLOCK_TYPES.includes(field?.type)) return null

  return Object.hasOwn(ALIGN_CLASSES, field?.align) ? field.align : null
}
