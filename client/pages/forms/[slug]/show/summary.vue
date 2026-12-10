<template>
  <div class="p-4 sm:p-6 lg:p-8">
    <FormSummary :form="form" />
  </div>
</template>

<script setup>
import FormSummary from "~/components/open/forms/components/FormSummary.vue"

const props = defineProps({
  form: { type: Object, required: true },
})
const { t } = useI18n()

definePageMeta({
  middleware: "auth",
})

useOpnSeoMeta({
  title: () => props.form?.title
    ? t('forms.stats.seo_title_with_form', { title: props.form.title })
    : t('forms.stats.seo_title'),
})
</script>
