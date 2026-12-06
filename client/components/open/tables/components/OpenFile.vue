<template>
  <p class="text-xs">
    <span
      v-for="(file, index) in parsedFiles"
      :key="file.file_name"
      class="whitespace-nowrap rounded-md transition-colors hover:decoration-none"
      :class="{
        'open-file text-neutral-700 dark:text-neutral-300 truncate': !file.is_image,
        'open-file-img': file.is_image,
      }"
    >
      <button
        type="button"
        class="text-neutral-700 dark:text-neutral-300 cursor-pointer align-middle"
        :title="file.file_name"
        @click="openPreview(index)"
      >
        <!-- A signature is ink on a transparent sheet, and a stamped one is
             wide: it sits whole on a white plate, legible in dark mode. -->
        <span
          v-if="file.is_image"
          class="block h-8 rounded border border-neutral-200 overflow-hidden"
          :class="isSignature ? 'w-16 bg-white' : 'w-8'"
        >
          <img
            class="h-full w-full"
            :class="isSignature ? 'object-contain' : 'object-cover'"
            :src="thumbnailUrl(file)"
            :alt="file.file_name"
            @error="onThumbnailError(file)"
          >
        </span>
        <UBadge
          v-else
          size="sm"
          color="neutral"
          variant="ghost"
          :icon="file.is_pdf ? 'i-heroicons-document-text' : undefined"
        >
          {{ file.displayed_file_name }}
        </UBadge>
      </button>
    </span>

    <SubmissionFileModal
      v-if="previewIndex !== null"
      :show="previewIndex !== null"
      :form="form"
      :property="property"
      :files="parsedFiles"
      :submission="submission"
      :initial-index="previewIndex"
      @close="previewIndex = null"
    />
  </p>
</template>

<script setup>
import SubmissionFileModal from "~/components/open/components/SubmissionFileModal.vue"
import { formsApi } from "~/api/forms"

const props = defineProps({
  value: {
    type: Array,
    required: false,
  },
  property: {
    type: Object,
    default: null,
  },
  form: {
    type: Object,
    default: null,
  },
  submission: {
    type: Object,
    default: null,
  },
})

const failedImages = ref([])
const previewIndex = ref(null)
const isSignature = computed(() => props.property?.type === 'signature')
// Signed file URLs expire a few minutes after the listing was fetched, so a
// thumbnail that fails to load gets one silent re-mint before we fall back to
// the filename badge.
const refreshedUrls = ref({})
const refreshing = ref([])

const parsedFiles = computed(() => {
  return props.value && Array.isArray(props.value)
    ? props.value.map((file) => {
        return {
          file_name: file.file_name,
          file_url: file.file_url,
          displayed_file_name: displayedFileName(file.file_name),
          is_image:
            !failedImages.value.includes(file.file_name) &&
            isImage(file.file_name),
          is_pdf: isPdf(file.file_name),
        }
      })
    : []
})

const thumbnailUrl = (file) => refreshedUrls.value[file.file_name] ?? file.file_url

const onThumbnailError = (file) => {
  if (
    !props.form?.id ||
    refreshing.value.includes(file.file_name) ||
    refreshedUrls.value[file.file_name]
  ) {
    failedImages.value.push(file.file_name)
    return
  }

  refreshing.value.push(file.file_name)
  formsApi.submissions
    .fileLink(props.form.id, file.file_name)
    .then((response) => {
      if (response?.url) {
        refreshedUrls.value = { ...refreshedUrls.value, [file.file_name]: response.url }
      } else {
        failedImages.value.push(file.file_name)
      }
    })
    .catch(() => {
      failedImages.value.push(file.file_name)
    })
}

const openPreview = (index) => {
  previewIndex.value = index
}

const isPdf = (fileName) =>
  Boolean(fileName) && fileName.toLowerCase().endsWith(".pdf")

const isImage = (fileName) => {
  return ["png", "gif", "jpg", "jpeg", "webp", "tif"].some((suffix) => {
    return fileName && fileName.toLowerCase().endsWith(suffix)
  })
}

const displayedFileName = (fileName) => {
  const extension = fileName.substr(fileName.lastIndexOf(".") + 1)
  const filename = fileName.substr(0, fileName.lastIndexOf("."))

  if (filename.length > 10) {
    return filename.substr(0, 10) + "[...]." + extension
  }
  return filename + "." + extension
}
</script>

<style lang="scss">
.open-file {
  max-width: 120px;
  background-color: #e3e2e0;
}

.dark {
  .open-file {
    background-color: #5a5a5a;
  }
}
</style>
