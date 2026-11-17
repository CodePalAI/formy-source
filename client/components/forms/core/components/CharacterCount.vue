<template>
  <small :class="helpClasses">
    <span
      aria-hidden="true"
      dir="ltr"
      class="tabular-nums"
    >{{ used }}/{{ limit }}</span>
    <span class="sr-only">{{ $t('forms.character_count', { used, limit }) }}</span>
  </small>
</template>

<script setup>
/**
 * The character counter under a text field that has a length limit.
 *
 * It reads "47/200" on screen, which is only meaningful to someone who can see
 * it sitting under a text box. Announced on its own it is "47 slash 200" — a
 * pair of numbers with no subject. So the figure is hidden from assistive
 * technology and a full sentence is carried beside it. This is the surface
 * every respondent uses, not an owner-only screen, so the accessible name has
 * to stand on its own.
 *
 * `dir="ltr"` on the figure is deliberate. Numerals separated by a slash form a
 * single left-to-right run under the bidi algorithm even inside Hebrew, so this
 * is belt-and-braces rather than a fix — but the counter renders next to
 * author-written help text of unknown direction, and pinning it removes any
 * chance of the pair being reordered by a neighbouring strong character.
 *
 * The sentence deliberately mirrors the figure — "47 of 200 characters" — and
 * does not say how many are left. A sighted owner reading over a respondent's
 * shoulder should hear the same numbers they can see; two different framings of
 * the same limit is how support calls start.
 *
 * Four components rendered this markup identically before this one existed
 * (TextInput, TextAreaInput, MaskInput, RichTextAreaInput). It is shared
 * because an accessible name that lives in four copies is an accessible name
 * that will exist in three of them a year from now.
 */
defineProps({
  used: { type: Number, required: true },
  limit: { type: Number, required: true },
  helpClasses: { type: String, default: null },
})
</script>
