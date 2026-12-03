import { computed, hasInjectionContext, inject, provide, unref } from 'vue'
import { useAppDirection } from '~/composables/useAppDirection'

export const FORM_DIRECTION_KEY = 'formy:formDirection'

/**
 * Publishes a form's own direction to every field rendered inside it.
 *
 * The dashboard is Hebrew, but a form may be written in English. Inside the
 * editor preview, a template gallery or a submission being edited, the app
 * locale stays Hebrew, so a field that read the app direction rendered an
 * English form's inputs right to left inside a left-to-right form.
 *
 * @param {import('vue').MaybeRef<'rtl' | 'ltr'>} direction
 */
export function provideFormDirection(direction) {
  provide(FORM_DIRECTION_KEY, direction)
}

/**
 * The direction a text-entry control should fall back to: the enclosing form's
 * when there is one, otherwise the app's.
 */
export function useFormDirection() {
  const { direction: appDirection } = useAppDirection()
  const formDirection = hasInjectionContext() ? inject(FORM_DIRECTION_KEY, null) : null
  const direction = computed(() => unref(formDirection) || appDirection.value)
  const isRtl = computed(() => direction.value === 'rtl')
  return { direction, isRtl }
}
