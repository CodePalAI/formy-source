<template>
  <InputWrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <span class="inline-block w-full rounded-md shadow-xs" :class="{ 'h-full': compact }">
      <button
        type="button"
        aria-haspopup="dialog"
        :aria-expanded="showUploadModal"
        :aria-label="$t('image_input.upload_image')"
        class="cursor-pointer relative w-full"
        :class="[ui.button({ class: props.ui?.slots?.button }), { '!p-0 overflow-hidden h-full': compact }]"
        :style="inputStyle"
        :disabled="disabled ? true : null"
        @click.prevent="showUploadModal = true"
      >
        <div
          v-if="compact && currentUrl == null"
          class="flex items-center justify-center h-full w-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-neutral-400"
        >
          <Icon name="heroicons:photo" class="h-4 w-4" />
        </div>
        <div
          v-else-if="currentUrl == null"
          class="text-neutral-600 dark:text-neutral-400 flex justify-center"
        >
          <Icon
            name="heroicons:cloud-arrow-up"
            class="h-5 w-5"
          />
          <span class="ms-2">
            {{ $t('image_input.upload_image') }}
          </span>

        </div>
        <div
          v-else-if="compact"
          class="relative h-full w-full group"
        >
          <img
            :src="currentUrl"
            class="h-full w-full object-cover"
          >
          <div
            class="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
            @click.stop.prevent="clearUrl"
          >
            <Icon name="heroicons:trash" class="h-4 w-4 text-white" />
          </div>
        </div>
        <div
          v-else
          class=" text-neutral-600 dark:text-neutral-400 flex"
        >
          <div class="flex-grow">
            <img
              :src="currentUrl"
              class="h-5 rounded-sm shadow-sm border"
            >
          </div>
          <slot name="left-action" />
          <a
            v-if="!disabled"
            href="#"
            class="text-neutral-500 hover:text-red-500 flex items-center"
            @click.stop.prevent="clearUrl"
          >
            <Icon
              name="heroicons:trash"
              class="h-5 w-5"
            />
          </a>
        </div>
      </button>
    </span>

    <template #help>
      <slot name="help" />
    </template>
    <template #error>
      <slot name="error" />
    </template>

    <!--  Modal  -->
    <UModal
      v-model:open="showUploadModal"
      :title="$t('image_input.upload_image')"
      :ui="{ content: 'sm:max-w-xl', body: 'pt-2!' }"
    >
      <template #body>
        <div class="max-w-3xl mx-auto lg:max-w-none">
          <UTabs
            v-model="activeTab"
            :items="tabItems"
            :content="false"
            variant="link"
            class="mb-2"
          />

          <div v-if="activeTab === 'upload'" class="sm:grid sm:grid-cols-1 sm:gap-4 sm:items-start">
            <div class="sm:col-span-2 mb-5 mt-2">
              <div
                v-cloak
                class="w-full flex justify-center items-center px-6 pt-5 pb-6 border-2 border-neutral-300 border-dashed rounded-md h-54"
                @dragover.prevent="onUploadDragoverEvent($event)"
                @drop.prevent="onUploadDropEvent($event)"
              >
                <div
                  v-if="loading"
                  class="text-neutral-600 dark:text-neutral-400"
                >
                  <loader class="h-5 w-5 mx-auto m-10" />
                  <p class="text-center mt-6">
                    {{ $t('image_input.uploading') }}
                  </p>
                </div>
                <template v-else>
                  <div
                    class="absolute rounded-full bg-neutral-100 h-20 w-20 z-10 transition-opacity duration-500 ease-in-out"
                    :class="{
                      'opacity-100': uploadDragoverTracking,
                      'opacity-0': !uploadDragoverTracking,
                    }"
                  />
                  <div class="relative z-20 text-center">
                    <input
                      ref="actual-input"
                      class="hidden"
                      type="file"
                      :name="name"
                      accept="image/png, image/gif, image/jpeg, image/bmp, image/svg+xml"
                      @change="manualFileUpload"
                    >
                    <Icon
                      name="heroicons:cloud-arrow-up"
                      class="x-auto h-24 w-24 text-neutral-200"
                    />
                    <p class="mt-5 text-sm text-neutral-600">
                      <button
                        type="button"
                        class="font-semibold text-brand-600 hover:text-brand-700 focus:outline-hidden focus:underline transition duration-150 ease-in-out"
                        @click="openFileUpload"
                      >
                        {{ $t('image_input.upload_image') }},
                      </button>
                      {{ $t('image_input.drop_hint') }}
                    </p>
                    <p class="mt-1 text-xs text-neutral-500">
                      {{ $t('image_input.file_types', { size: workspaceMaxFileSizeMb }) }}
                    </p>
                  </div>
                </template>
              </div>
            </div>
          </div>

          <div v-else-if="activeTab === 'unsplash'">
            <UnsplashImages @selectImage="selectUnsplashImage" />
          </div>

          <div v-else-if="activeTab === 'url'" class="p-4">
            <TextInput
              v-model="urlInput"
              name="image_url"
              :label="$t('image_input.url_label')"
              :placeholder="$t('image_input.url_placeholder')"
              dir="ltr"
            />
            <div class="mt-4 flex justify-end gap-2">
              <UButton color="primary" :disabled="!urlInput" @click="insertUrl">
                {{ $t('image_input.add') }}
              </UButton>
            </div>
          </div>
        </div>
      </template>
    </UModal>
  </InputWrapper>
</template>

<script>
import { computed } from "vue"
import { inputProps, useFormInput } from "../useFormInput.js"
import { storeFile } from "~/lib/file-uploads.js"
import { formsApi } from '~/api/forms'
import { imageInputTheme } from '~/lib/forms/themes/image-input.theme.js'
import { useFeatureFlag } from '~/composables/useFeatureFlag.js'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace.js'
import { usePlanMatrix } from '~/composables/usePlanMatrix.js'
import { useAlert } from '~/composables/useAlert.js'
import { readableServerMessage } from '~/lib/server-message.js'

export default {
  components: {  },
  mixins: [],
  props: {
    ...inputProps,
    compact: { type: Boolean, default: false },
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: imageInputTheme
    })
    // Display the actual upload cap the backend will enforce for the
    // current workspace tier instead of a hardcoded "5MB" placeholder so
    // Pro/Enterprise admins see the correct limit. Falls back to the Free
    // tier value from the plan matrix when the workspace context is not
    // yet hydrated (e.g. during SSR).
    const { current: currentWorkspace } = useCurrentWorkspace()
    const { free } = usePlanMatrix()
    const workspaceMaxFileSizeMb = computed(() => {
      // Form assets are capped separately from submission uploads by
      // UploadAssetRequest::FORM_ASSET_MAX_SIZE (5 MB), regardless of tier.
      // Showing the plan's submission cap here promised Pro admins 50 MB and
      // then failed the upload server-side, so clamp to what is enforced.
      const assetCapMb = 5
      // WorkspaceResource already divides the model's byte value by 1e6, so
      // what arrives here is megabytes (5 / 50 / 100). Dividing again rounded
      // every tier down to 0 and rendered "עד 0MB".
      const workspaceMb = Number(currentWorkspace.value?.max_file_size)
      if (Number.isFinite(workspaceMb) && workspaceMb > 0) {
        return Math.min(Math.round(workspaceMb), assetCapMb)
      }
      return Math.min(free.value.uploadMb, assetCapMb)
    })
    return {
      ...formInput,
      props,
      workspaceMaxFileSizeMb,
    }
  },

  data: () => ({
    showUploadModal: false,
    activeTab: 'upload',
    urlInput: '',

    file: null,
    uploadController: null,
    isDisposed: false,
    uploadDragoverTracking: false,
    uploadDragoverEvent: false,
    loading: false,
  }),

  computed: {
    currentUrl() {
      return this.compVal
    },
    tabItems() {
      const baseTabs = [
        { label: this.$t('image_input.tab_upload'), value: 'upload' },
        { label: this.$t('image_input.tab_url'), value: 'url' },
      ]
      if (useFeatureFlag('services.unsplash')) {
        baseTabs.splice(1, 0, { label: 'Unsplash', value: 'unsplash' })
      }
      return baseTabs
    },
  },

  watch: {
    showUploadModal: {
      handler() {
        if (import.meta.server) return
        document.removeEventListener("paste", this.onUploadPasteEvent)
        if (this.showUploadModal && !this.disabled && !this.isDisposed) {
          document.addEventListener("paste", this.onUploadPasteEvent)
        } else {
          this.cancelUpload()
        }
      },
    },
    disabled(value) {
      if (!value) return
      this.showUploadModal = false
      this.cancelUpload()
    },
  },

  beforeUnmount() {
    this.isDisposed = true
    if (!import.meta.server) document.removeEventListener("paste", this.onUploadPasteEvent)
    this.cancelUpload()
  },

  methods: {
    clearUrl() {
      if (this.disabled || this.isDisposed) return
      this.compVal = null
    },
    onUploadDragoverEvent() {
      this.uploadDragoverEvent = true
      this.uploadDragoverTracking = true
    },
    onUploadDropEvent(e) {
      this.uploadDragoverEvent = false
      this.uploadDragoverTracking = false
      this.droppedFiles(e.dataTransfer.files)
    },
    onUploadPasteEvent(e) {
      if (this.isDisposed || this.disabled || !this.showUploadModal || this.activeTab !== 'upload') return
      this.uploadDragoverEvent = false
      this.uploadDragoverTracking = false
      this.droppedFiles(e.clipboardData.files)
    },
    selectUnsplashImage(imageUrl) {
      if (this.disabled || this.isDisposed) return
      this.compVal = imageUrl
      this.showUploadModal = false
    },
    insertUrl() {
      if (this.disabled || this.isDisposed) return
      if (!this.urlInput || !/^https?:\/\/[^\s$.?#].[^\s]*$/i.test(this.urlInput)) return
      this.compVal = this.urlInput
      this.urlInput = ''
      this.showUploadModal = false
    },
    droppedFiles(droppedFiles) {
      if (this.disabled || this.isDisposed || !this.showUploadModal) return
      if (!droppedFiles) return

      this.file = droppedFiles[0]
      this.uploadFileToServer()
    },
    openFileUpload() {
      if (this.disabled || this.isDisposed || !this.showUploadModal) return
      this.$refs["actual-input"].click()
    },
    manualFileUpload(e) {
      if (this.disabled || this.isDisposed || !this.showUploadModal) return
      this.file = e.target.files[0]
      this.uploadFileToServer()
    },
    cancelUpload() {
      const controller = this.uploadController
      this.uploadController = null
      controller?.abort()
      this.loading = false
    },
    uploadFileToServer() {
      if (this.disabled || this.isDisposed || !this.showUploadModal || !this.file) return
      this.cancelUpload()
      const file = this.file
      const controller = new AbortController()
      this.uploadController = controller
      const isCurrent = () => this.uploadController === controller && !controller.signal.aborted
        && !this.isDisposed && !this.disabled && this.showUploadModal
      this.loading = true
      return storeFile(file, { options: { signal: controller.signal } })
        .then((response) => {
          if (!isCurrent()) return
          return formsApi.assets.upload({
            url: `${file.name.split(".").slice(0, -1).join(".")}_${response.uuid}.${response.extension}`,
          }, { signal: controller.signal })
        })
        .then((response) => {
          if (!isCurrent()) return
          this.compVal = response.url
          this.showUploadModal = false
        })
        .catch((error) => {
          if (!isCurrent()) return
          useAlert().error(readableServerMessage(error) || this.$t('image_input.upload_failed'))
        })
        .finally(() => {
          if (this.uploadController !== controller) return
          this.uploadController = null
          this.loading = false
        })
    },
  },
}
</script>
