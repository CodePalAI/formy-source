import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, unref } from 'vue'
import { formsApi } from '~/api/forms'

/**
 * What the form is offering respondents on the author's behalf.
 *
 * These answers are derived from submissions rather than stored on the form, so
 * they never appear in the editor's own copy of the options — an author looking
 * at their option list would otherwise have no way to see what respondents are
 * actually shown, let alone take one away. This is the window onto that, and
 * the only writes it makes are refusals.
 */
export function usePastAnswerSuggestions(formId) {
  const queryClient = useQueryClient()

  const queryKey = computed(() => ['forms', unref(formId), 'past-answer-suggestions'])

  const query = useQuery({
    queryKey,
    queryFn: () => formsApi.pastAnswerSuggestions.list(unref(formId)),
    enabled: computed(() => Boolean(unref(formId))),
    // The whole state, not just the suggestions: a refusal is not stored on the
    // form, so without the counts the editor cannot know one was ever made and
    // the way back vanishes on reload.
    select: (response) => ({
      suggestions: response?.suggestions ?? {},
      dismissedCounts: response?.dismissed_counts ?? {},
      participatingFields: response?.participating_fields ?? [],
    }),
    // Answers arrive from respondents while the author is looking at the panel,
    // so a short window keeps the list honest without refetching on every
    // keystroke elsewhere in the editor.
    staleTime: 30_000,
  })

  // Both writes answer with the fresh list, so it is seeded straight from the
  // response rather than refetched — the author clicked "remove" and should
  // watch the row go, not watch a spinner.
  const seed = (response) => queryClient.setQueryData(queryKey.value, response)

  const dismiss = useMutation({
    mutationFn: ({ fieldId, value }) =>
      formsApi.pastAnswerSuggestions.dismiss(unref(formId), { field_id: fieldId, value }),
    onSuccess: seed,
  })

  const restore = useMutation({
    mutationFn: ({ fieldId, value = null }) =>
      formsApi.pastAnswerSuggestions.restore(unref(formId), { field_id: fieldId, value }),
    onSuccess: seed,
  })

  const forField = (fieldId) => computed(() => query.data?.value?.suggestions?.[unref(fieldId)] ?? [])
  const dismissedCount = (fieldId) => computed(() => query.data?.value?.dismissedCounts?.[unref(fieldId)] ?? 0)

  /**
   * Whether the *saved* form collects suggestions on this field. Read from the
   * server rather than from the field being edited, because the list is derived
   * from what is stored — so between switching it on and saving there is
   * nothing for it to be derived from, and saying "nobody has answered" there
   * is how a working feature reads as broken.
   */
  const isParticipating = (fieldId) => computed(() =>
    (query.data?.value?.participatingFields ?? []).includes(unref(fieldId)))

  return { query, forField, dismissedCount, isParticipating, dismiss, restore }
}
