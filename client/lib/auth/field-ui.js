/**
 * Shared look for the fields on the sign-in surfaces (register, login, the
 * quick modal and the phone step). Passed to TextInput's `ui.slots.input` and
 * reused verbatim by AuthPhoneField, so every field on these screens has the
 * same height, edge, radius and focus ring.
 *
 * The resting edge is ink-500, 5.4:1 on white, so the field's boundary clears
 * the 3:1 non-text contrast floor on its own (ink-400 measures only 2.7:1) and
 * carries the same weight as the provider buttons' #747775 stroke above it.
 * Focus turns the edge action blue and adds a soft halo.
 */
export const AUTH_INPUT_CLASS = [
  'min-h-12 rounded-xl !border-ink-500 bg-white px-4 text-ink-950 !shadow-none',
  'placeholder:text-ink-500 hover:!border-ink-600 focus:!border-brand-500',
  // TextInput draws its error as a 2px red ring and its focus as a ring too;
  // here the edge carries the error and css/auth-form.css draws one focus
  // halo as an outline, so an invalid field that has focus shows one ring,
  // not a red ring inside a blue one.
  '!ring-0 focus:!ring-0 aria-invalid:!border-red-600',
  'transition-[border-color,outline-color] duration-150',
].join(' ')

export const AUTH_INPUT_UI = Object.freeze({
  slots: Object.freeze({ input: AUTH_INPUT_CLASS }),
})

/**
 * The quick modal's denser variant: still 44px tall for touch. The type stays
 * on `text-base`, which the global coarse-pointer rule lifts to 16px on
 * phones so iOS never zooms into the field.
 */
export const AUTH_INPUT_COMPACT_UI = Object.freeze({
  slots: Object.freeze({
    input: `${AUTH_INPUT_CLASS} min-h-11`,
  }),
})
