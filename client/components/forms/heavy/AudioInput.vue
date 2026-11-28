<template>
  <InputWrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <div class="inline-block w-full rounded-md shadow-xs">
      <button
        v-if="currentUrl == null"
        type="button"
        aria-haspopup="dialog"
        :aria-expanded="showUploadModal"
        :aria-label="$t('audio_input.upload_audio')"
        class="cursor-pointer relative w-full"
        :class="ui.button({ class: props.ui?.slots?.button })"
        :style="inputStyle"
        :disabled="disabled ? true : null"
        @click.prevent="showUploadModal = true"
      >
        <div class="text-neutral-600 dark:text-neutral-400 flex justify-center">
          <Icon
            name="heroicons:cloud-arrow-up"
            class="h-5 w-5"
          />
          <span class="ms-2">
            {{ $t('audio_input.upload_audio') }}
          </span>
        </div>
      </button>
      <div
        v-else
        class="text-neutral-600 dark:text-neutral-400 flex items-center gap-2"
        :style="inputStyle"
      >
        <div class="grow min-w-0">
          <EmbedMedia
            :src="currentUrl"
            :force-audio="true"
            :theme="resolvedTheme"
            :size="resolvedSize"
            :border-radius="resolvedBorderRadius"
          />
        </div>
        <button
          v-if="!disabled"
          class="text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300 flex items-center shrink-0"
          type="button"
          aria-haspopup="dialog"
          :aria-expanded="showUploadModal"
          :aria-label="$t('audio_input.replace_audio')"
          @click="showUploadModal = true"
        >
          <Icon
            name="heroicons:arrow-path"
            class="h-5 w-5"
          />
        </button>
        <button
          v-if="!disabled"
          class="text-neutral-500 hover:text-red-500 flex items-center shrink-0"
          type="button"
          :aria-label="$t('audio_input.remove_audio')"
          @click="clearUrl"
        >
          <Icon
            name="heroicons:trash"
            class="h-5 w-5"
          />
        </button>
      </div>
    </div>

    <template #help>
      <slot name="help" />
    </template>
    <template #error>
      <slot name="error" />
    </template>

    <!--  Modal  -->
    <UModal
      v-model:open="showUploadModal"
      :title="$t('audio_input.upload_audio')"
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

          <div
            v-if="activeTab === 'upload'"
            class="sm:grid sm:grid-cols-1 sm:gap-4 sm:items-start"
          >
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
                    {{ $t('audio_input.uploading') }}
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
                      accept="audio/mpeg, audio/wav, audio/x-wav, audio/ogg, audio/mp4, audio/aac, audio/webm, .mp3, .wav, .ogg, .m4a, .aac, .webm"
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
                        {{ $t('audio_input.upload_audio') }},
                      </button>
                      {{ $t('audio_input.drop_hint') }}
                    </p>
                    <p class="mt-1 text-xs text-neutral-500">
                      {{ $t('audio_input.file_types', { size: maxFileSizeMb }) }}
                    </p>
                  </div>
                </template>
              </div>
            </div>
          </div>

          <div
            v-else-if="activeTab === 'url'"
            class="p-4"
          >
            <TextInput
              v-model="urlInput"
              name="audio_url"
              :label="$t('audio_input.url_label')"
              :placeholder="$t('audio_input.url_placeholder')"
              dir="ltr"
            />
            <div class="mt-4 flex justify-end gap-2">
              <UButton
                color="primary"
                :disabled="!urlInput"
                @click="insertUrl"
              >
                {{ $t('audio_input.add') }}
              </UButton>
            </div>
          </div>
        </div>
      </template>
    </UModal>
  </InputWrapper>
</template>

<script>
import { inputProps, useFormInput } from "../useFormInput.js"
import { storeFile } from "~/lib/file-uploads.js"
import { formsApi } from '~/api/forms'
import { imageInputTheme } from '~/lib/forms/themes/image-input.theme.js'
import { readableServerMessage } from '~/lib/server-message.js'

// `UploadAssetRequest::FORM_ASSET_MAX_SIZE` caps every form asset at 5 MB
// regardless of workspace tier, so the hint must not promise a plan limit the
// backend will then reject.
const ASSET_MAX_SIZE_MB = 5

export default {
  props: {
    ...inputProps,
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: imageInputTheme
    })

    // The preview player inherits the form's look, exactly like the published
    // block does, so the editor preview is not a different-looking control.
    const injectedTheme = inject('formTheme', null)
    const injectedSize = inject('formSize', null)
    const injectedBorderRadius = inject('formBorderRadius', null)

    return {
      ...formInput,
      props,
      maxFileSizeMb: ASSET_MAX_SIZE_MB,
      resolvedTheme: computed(() => injectedTheme?.value || 'default'),
      resolvedSize: computed(() => injectedSize?.value || 'md'),
      resolvedBorderRadius: computed(() => injectedBorderRadius?.value || 'small'),
    }
  },

  data: () => ({
    showUploadModal: false,
    activeTab: 'upload',
    urlInput: '',

    file: [],
    uploadDragoverTracking: false,
    uploadDragoverEvent: false,
    loading: false,
  }),

  computed: {
    currentUrl() {
      return this.compVal
    },
    tabItems() {
      return [
        { label: this.$t('audio_input.tab_upload'), value: 'upload' },
        { label: this.$t('audio_input.tab_url'), value: 'url' },
      ]
    },
  },

  watch: {
    showUploadModal: {
      handler() {
        if (import.meta.server) return
        document.removeEventListener("paste", this.onUploadPasteEvent)
        if (this.showUploadModal) {
          document.addEventListener("paste", this.onUploadPasteEvent)
        }
      },
    },
  },

  beforeUnmount() {
    if (import.meta.server) return
    document.removeEventListener("paste", this.onUploadPasteEvent)
  },

  methods: {
    clearUrl() {
      if (this.disabled) return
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
      if (!this.showUploadModal || this.activeTab !== 'upload') return
      this.uploadDragoverEvent = false
      this.uploadDragoverTracking = false
      this.droppedFiles(e.clipboardData.files)
    },
    insertUrl() {
      if (this.disabled) return
      if (!this.urlInput || !/^https?:\/\/[^\s$.?#].[^\s]*$/i.test(this.urlInput)) {
        useAlert().error(this.$t('audio_input.invalid_url'))
        return
      }
      this.compVal = this.urlInput
      this.urlInput = ''
      this.showUploadModal = false
    },
    droppedFiles(droppedFiles) {
      if (this.disabled) return
      if (!droppedFiles || !droppedFiles.length) return

      this.file = droppedFiles[0]
      this.uploadFileToServer()
    },
    openFileUpload() {
      if (this.disabled) return
      this.$refs["actual-input"].click()
    },
    manualFileUpload(e) {
      if (this.disabled) return
      this.file = e.target.files[0]
      this.uploadFileToServer()
    },
    uploadFileToServer() {
      this.loading = true
      // A failed upload must leave any existing clip alone. Blanking `compVal`
      // here would destroy the author's working audio the moment a *replace*
      // failed — the error path is reachable from a filled block, not just from
      // the empty state.
      storeFile(this.file)
        .then((response) => {
          // Move file to permanent storage for form assets
          return formsApi.assets.upload({
            url:
              this.file.name.split(".").slice(0, -1).join(".") +
              "_" +
              response.uuid +
              "." +
              response.extension,
          })
            .then((moveFileResponseData) => {
              this.compVal = moveFileResponseData.url
              this.showUploadModal = false
            })
        })
        .catch((error) => {
          this.showUploadError(error)
        })
        .finally(() => {
          this.file = null
          if (this.$refs["actual-input"]) {
            // Let the author retry the same file after a failure; a file input
            // fires no `change` event when re-picking an identical path.
            this.$refs["actual-input"].value = ""
          }
          this.loading = false
        })
    },
    showUploadError(error) {
      const data = error?.data || error?.response?._data
      // The field-level validation message is product copy and always shown.
      // The bare `message` is not: a 500 during an upload put Laravel's
      // "Server Error" in front of a respondent, in English, on a public form.
      useAlert().error(
        data?.errors?.url?.[0]
        ?? readableServerMessage(error, { locale: this.$i18n?.locale ?? 'he' })
        ?? this.$t('audio_input.upload_failed')
      )
    },
  },
}
</script>
