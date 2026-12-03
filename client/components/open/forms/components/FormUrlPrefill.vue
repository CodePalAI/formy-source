<template>
  <CopyContent
    :content="preFillUrl"
    label="העתקת כתובת"
    tracking-event="url_form_prefill_copy"
    :tracking-properties="{
      form_id: form.id,
      form_slug: form.slug,
    }"
  />
</template>

<script setup>
import { computed } from "vue"
import CopyContent from "~/components/open/forms/components/CopyContent.vue"
import { buildPrefillUrl } from "~/lib/forms/prefill-link.js"

const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
  formData: {
    type: Object,
    required: true,
  },
  extraQueryParam: {
    type: String,
    default: "",
  },
})

const preFillUrl = computed(() => buildPrefillUrl(props.form, props.formData, props.extraQueryParam))
</script>
