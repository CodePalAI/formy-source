<template>
  <div>
    <TrackClick
      name="regenerate_form_link_click"
      :properties="{form_id: form.id, form_slug: form.slug}"
    >
      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-arrow-path"
        @click="showGenerateFormLinkModal = true"
        label="חידוש הקישור"
      />
    </TrackClick>

    <!--  Regenerate form link modal  -->
    <UModal
      v-model:open="isModalOpen"
      :ui="{ content: 'sm:max-w-2xl' }"
    >
      <template #header>
        <div class="flex items-center w-full gap-4 px-2">
          <h2 class="font-semibold">
            יצירת קישור חדש לטופס
          </h2>
        </div>
        <UButton
          v-if="crisp.isEnabled"
          color="neutral"
          variant="outline"
          icon="i-heroicons-question-mark-circle"
          size="sm"
          @click="crisp.openHelpdeskArticle('how-to-change-my-form-url-171rjw7')"
        >
          עזרה
        </UButton>
    </template>

      <template #body>
        <p>
          ניתן לבחור בין שני פורמטים שונים של כתובת לטופס.
          <span class="font-semibold">שימו לב — שינוי כתובת הטופס הוא פעולה בלתי הפיכה</span>. ודאו לעדכן את כתובת הטופס בכל המקומות שבהם היא בשימוש.
        </p>
        <div class="border-t py-4 mt-4">
          <h3 class="text-xl text-neutral-700 font-semibold">
            כתובת קריאה לבני אדם
          </h3>
          <p>
            אם המשתמשים שלכם הולכים לראות את הכתובת, מומלץ שתהיה ברורה ונעימה לעין. דוגמה:
          </p>
          <p class="text-neutral-600 border p-4 bg-neutral-50 rounded-md mt-4">
            https://formy.co.il/forms/contact-form-e68des
          </p>
          <div class="text-center mt-4">
            <TrackClick
              name="regenerate_form_link_readable_click"
              :properties="{form_id: form.id, form_slug: form.slug, type: 'slug'}"
            >
              <UButton
                :loading="regenerateLinkMutationInstance.isPending.value"
                variant="outline"
                color="primary"
                @click="regenerateLink('slug')"
              >
                צרו כתובת קריאה לבני אדם
              </UButton>
            </TrackClick>
          </div>
        </div>
        <div class="border-t pt-4 mt-4">
          <h3 class="text-xl text-neutral-700 font-semibold">
            כתובת עם מזהה אקראי
          </h3>
          <p>
            אם המשתמשים אינם הולכים לראות את כתובת הטופס (למשל כשהוא מוטמע), ואם אתם מעדיפים כתובת אקראית שלא ניתן לנחש. דוגמה:
          </p>
          <p class="text-neutral-600 p-4 border bg-neutral-50 rounded-md mt-4">
            https://formy.co.il/forms/b4417f9c-34ae-4421-8006-832ee47786e7
          </p>
          <div class="text-center mt-4">
            <TrackClick
              name="regenerate_form_link_random_click"
              :properties="{form_id: form.id, form_slug: form.slug, type: 'uuid'}"
            >
              <UButton
                :loading="regenerateLinkMutationInstance.isPending.value"
                variant="outline"
                color="primary"
                @click="regenerateLink('uuid')"
              >
                צרו כתובת עם מזהה אקראי
              </UButton>
            </TrackClick>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import TrackClick from "~/components/global/TrackClick.vue"
import { readableServerMessage } from '~/lib/server-message.js'
import { savedFormFromResponse, snapshotFormDefinition } from '~/lib/forms/definition-revision'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'

const props = defineProps({
  form: { type: Object, required: true },
})

const crisp = useCrisp()
const router = useRouter()
const { t } = useI18n()
const showGenerateFormLinkModal = ref(false)
const reviewedForm = ref(null)
const submitting = ref(false)
watch(showGenerateFormLinkModal, (shown) => {
  reviewedForm.value = shown ? snapshotFormDefinition(props.form, ['workspace_id', 'slug']) : null
}, { flush: 'sync' })
watch(() => props.form.id, () => { showGenerateFormLinkModal.value = false }, { flush: 'sync' })
onBeforeUnmount(() => { reviewedForm.value = null })
const isCurrent = (target) => showGenerateFormLinkModal.value && reviewedForm.value === target && props.form.id === target.id

// Modal state
const isModalOpen = computed({
  get() {
    return showGenerateFormLinkModal.value
  },
  set(value) {
    showGenerateFormLinkModal.value = value
  }
})

const { regenerateLink: regenerateLinkMutation } = useForms()
const regenerateLinkMutationInstance = regenerateLinkMutation()

const regenerateLink = (option) => {
  const target = reviewedForm.value
  if (submitting.value || !target || !isCurrent(target)) return
  submitting.value = true
  regenerateLinkMutationInstance.mutateAsync({
    id: target.id,
    expectedRevision: target.definition_revision,
    option
  }).then((data) => {
    if (!isCurrent(target)) return
    const regenerated = savedFormFromResponse(data, target.id, target.definition_revision)
    router.push({
      name: "forms-slug-show-share",
      params: { slug: regenerated.slug },
    })
    useAlert().success(data.message)
    showGenerateFormLinkModal.value = false
  }).catch((error) => {
    if (!isCurrent(target)) return
    useAlert().error(isFormRevisionFailure(error) ? t('editor.save_errors.failure_conflict') : (readableServerMessage(error) || "משהו השתבש."))
  }).finally(() => {
    submitting.value = false
  })
}
</script>
