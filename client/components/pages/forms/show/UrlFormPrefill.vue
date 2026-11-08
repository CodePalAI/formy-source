<template>
  <div class="flex">
    <TrackClick
      name="url_form_prefill_click"
      :properties="{
        form_id: form.id,
        form_slug: form.slug,
      }"
    >
      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-link"
        @click="showUrlFormPrefillModal = true"
        :label="t('forms.share.url_prefill.cta')"
      />
    </TrackClick>

    <UModal
      v-model:open="isModalOpen"
      :ui="{ content: 'sm:max-w-2xl' }"
    >
      <template #header>
        <div class="flex items-center w-full gap-4 px-2">
          <h2 class="font-semibold">
            {{ t('forms.share.url_prefill.title') }}
          </h2>
        </div>
        <UButton
          v-if="crisp.isEnabled"
          color="neutral"
          variant="outline"
          icon="i-heroicons-question-mark-circle"
          size="sm"
          @click="crisp.openHelpdeskArticle('how-to-use-url-form-pre-fill-1juyi21')"
        >
          עזרה
        </UButton>
      </template>

      <template #body>
        <div ref="content">
          <p>
            {{ t('forms.share.url_prefill.description') }}
          </p>

          <h3 class="mt-6 border-t text-xl font-semibold mb-4 pt-6">
            {{ t('forms.share.url_prefill.how_title') }}
          </h3>

          <p>
            {{ t('forms.share.url_prefill.how_body') }}
          </p>

          <div class="rounded-lg p-5 bg-neutral-100 dark:bg-neutral-900 mt-4">
            <OpenForm
              v-if="formManager"
              :form-manager="formManager"
              @submit="generateUrl"
            >
              <template #submit-btn="{loading}">
                <UButton
                  class="mt-4"
                  :loading="loading"
                  @click="generateUrl"
                  :label="t('forms.share.url_prefill.generate')"
                />
              </template>
            </OpenForm>
          </div>

          <h3 class="mt-6 text-xl font-semibold mb-4 pt-6">
            {{ t('forms.share.url_prefill.result_title') }}
          </h3>
          <FormUrlPrefill
            :form="form"
            :form-data="prefillFormData || {}"
            :extra-query-param="extraQueryParam"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import FormUrlPrefill from "~/components/open/forms/components/FormUrlPrefill.vue"
import OpenForm from "~/components/open/forms/OpenForm.vue"
import { FormMode } from "~/lib/forms/FormModeStrategy.js"
import { useFormManager } from '~/lib/forms/composables/useFormManager'
import TrackClick from "~/components/global/TrackClick.vue"

const { t } = useI18n()

const props = defineProps({
  form: { type: Object, required: true },
  extraQueryParam: { type: String, default: "" },
})

const crisp = useCrisp()

// State variables
const prefillFormData = ref(null)
const showUrlFormPrefillModal = ref(false)
const content = ref(null)

// The share page's "personal link for each team member" tip opens this
// same tool rather than a copy of it.
defineExpose({
  open: () => { showUrlFormPrefillModal.value = true },
})

// Modal state
const isModalOpen = computed({
  get() {
    return showUrlFormPrefillModal.value
  },
  set(value) {
    showUrlFormPrefillModal.value = value
  }
})

// Composables must run during setup. Re-creating the manager inside the watcher
// below called useI18n() outside a setup context and threw in production.
const formManager = props.form
  ? useFormManager(props.form, FormMode.PREFILL, { darkMode: false })
  : null

formManager?.initialize()

// Watch for form changes to reinitialize form manager
watch(() => props.form, (newForm) => {
  if (newForm) {
    formManager?.updateConfig(newForm)
  }
}, { deep: true })

// Method to generate URL
const generateUrl = () => {
  if (!formManager) return
  
  const formData = formManager.data.value
  
  prefillFormData.value = formData
  
  nextTick().then(() => {
    if (content.value) {
      content.value.parentElement.parentElement.parentElement.scrollTop =
        content.value.offsetHeight
    }
  })
}
</script>
