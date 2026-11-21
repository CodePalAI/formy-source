<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>
    <div
      v-if="unavailable"
      :id="inputId"
      role="note"
      :style="inputStyle"
      class="w-full rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-700 dark:border-neutral-600 dark:bg-neutral-800/60 dark:text-neutral-200"
      data-upload-unavailable
    >
      <p>{{ unavailable }}</p>
      <UButton
        v-if="unavailableAction"
        type="button"
        color="primary"
        variant="soft"
        size="sm"
        class="mt-2 min-h-11 sm:min-h-0"
        :label="unavailableAction.label"
        @click.stop="unavailableAction.onClick"
      />
    </div>
    <div
      v-else-if="canUseCamera && isInWebcam"
      class="w-full"
      :class="ui.container({ class: props.ui?.slots?.container })"
    >
      <ClientOnly>
      <CameraUpload
        v-if="cameraUpload"
        @upload-image="cameraFileUpload"
        @stop-webcam="isInWebcam=false"
      />
      </ClientOnly>
    </div>
    <div
      v-else
      :style="inputStyle"
      class="cursor-pointer"
      :class="ui.container({ class: props.ui?.slots?.container })"
      :id="inputId"
      :tabindex="disabled ? null : 0"
      :role="disabled ? 'group' : 'button'"
      :aria-label="disabled ? fieldAriaLabel($t('forms.fileInput.attachedFiles')) : fieldAriaLabel(multiple ? $t('forms.fileInput.chooseFilesAria') : $t('forms.fileInput.chooseFileAria'), true)"
      :aria-invalid="ariaInvalid"
      :aria-describedby="ariaDescribedBy"
      @dragover.prevent="uploadDragoverEvent=true"
      @dragleave.prevent="uploadDragoverEvent=false"
      @drop.prevent="onUploadDropEvent"
      @click="openFileUpload"
      @keydown.enter.self="handleEnterPress"
      @keydown.space.self="openFileUpload"
    >
      <div class="flex w-full items-center justify-center">
        <div
          v-if="loading"
          class="text-neutral-600 dark:text-neutral-400"
        >
          <Loader class="mx-auto h-6 w-6" />
          <p
            class="mt-2 text-center text-sm"
            role="status"
          >
            {{ $t(loadingFiles ? 'forms.fileInput.loadingFiles' : 'forms.fileInput.uploadingFile') }}
          </p>
        </div>
        <template v-else>
          <div class="text-center">
            <input
              ref="actual-input"
              class="hidden"
              :multiple="multiple"
              :disabled="disabled"
              type="file"
              :name="name"
              :accept="acceptExtensions"
              @change="manualFileUpload"
            >
            <div
              v-if="files.length"
              class="flex flex-wrap items-center justify-center gap-4"
            >
              <uploaded-file
                v-for="(file, index) in files"
                :key="file.url"
                :file="file"
                :disabled="disabled"
                @remove="clearFile(index)"
              />
            </div>
            <p v-else-if="disabled" class="text-sm text-neutral-500 select-none">
              {{ $t('forms.fileInput.noFiles') }}
            </p>
            <template v-else>
              <div class="text-neutral-500 w-full flex justify-center">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke-width="1.5"
                  stroke="currentColor"
                  class="w-5 h-5"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5"
                  />
                </svg>
              </div>

              <p class="mt-2 text-sm text-neutral-600 dark:text-neutral-400 font-medium select-none">
                {{ $t('forms.fileInput.chooseFiles', { n: multiple ? 1 : 0 }) }}
              </p>
              <p class="mt-1 text-xs text-neutral-600 dark:text-neutral-400 select-none">
                {{ $t('forms.fileInput.sizeLimit', mbLimit) }}
              </p>
            </template>
          </div>
        </template>
      </div>
      <div class="w-full items-center justify-center mt-2  hidden sm:flex">
        <UButton
          v-if="canUseCamera"
          icon="i-heroicons-camera"
          :loading="loading"
          color="neutral"
          variant="outline"
          class="px-2"
          :aria-label="$t('forms.fileInput.useCamera')"
          @click.stop="openWebcam"
        />
      </div>
    </div>
    <div
      v-if="previewError"
      role="alert"
      class="mt-2 flex flex-wrap items-center gap-2 text-sm text-red-600 dark:text-red-400"
    >
      <p>{{ previewError }}</p>
      <UButton
        type="button"
        color="neutral"
        variant="outline"
        size="xs"
        :label="$t('common.retry')"
        @click="handleCompValChange"
      />
    </div>

    <template #help>
      <slot name="help" />
    </template>
    <template #error>
      <slot name="error" />
    </template>
  </input-wrapper>
</template>

<script>
import { computed } from 'vue'
import {inputProps, useFormInput} from '../useFormInput.js'
import UploadedFile from './components/UploadedFile.vue'
import CameraUpload from './components/CameraUpload.vue'
import {storeFile} from "~/lib/file-uploads.js"
import { fileRejectionReason } from '~/lib/forms/file-rejection.js'
import { storageRefusalMessage } from '~/lib/forms/upload-refusal.js'
import { getFormUploadState } from '~/lib/forms/file-upload-state.js'
import { formsApi } from '~/api/forms'
import { fileInputTheme } from '~/lib/forms/themes/file-input.theme.js'

export default {
  name: 'FileInput',
  components: {UploadedFile, CameraUpload},
  mixins: [],
  props: {
    ...inputProps,
    multiple: {type: Boolean, default: true},
    cameraUpload: {type: Boolean, default: false},
    mbLimit: {type: Number, default: 5},
    accept: {type: String, default: ''},
    moveToFormAssets: {type: Boolean, default: false},
    uploadContext: {type: Object, default: null},
    preventEnter: {type: Boolean, default: true},
    // Shown instead of the drop zone when no upload could be accepted here.
    unavailable: {type: String, default: null},
    unavailableAction: {type: Object, default: null},
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: fileInputTheme
    })
    const unboundForm = {}
    return {
      ...formInput,
      uploadState: computed(() => getFormUploadState(formInput.resolvedForm.value || unboundForm)),
      props
    }
  },

  data: () => ({
    files: [],
    uploadDragoverEvent: false,
    loadingFiles: false,
    preparingPreviews: false,
    previewVersion: 0,
    previewError: null,
    activeUploads: new Set(),
    uploadError: null,
    isInWebcam: false
  }),

  computed: {
    canUseCamera() {
      return this.cameraUpload && !this.disabled
    },
    loading() {
      return this.loadingFiles || [...this.activeUploads].some(upload => upload.isCurrent())
    },
    currentUrl() {
      return this.form[this.name]
    },
    acceptExtensions() {
      if (!this.accept) {
        return null
      }
      return this.accept
        .split(',')
        .map((i) => {
          if (!i) return null
          return '.' + i.trim()
        })
        .join(',')
    }
  },

  watch: {
    canUseCamera(enabled) {
      if (!enabled) this.isInWebcam = false
    },
    'compVal': {
      deep: true,
      handler() {
        if (this.matchesLoadedFiles(this.compVal) && !this.preparingPreviews) return
        this.cancelUploads()
        this.uploadError = null
        this.handleCompValChange()
      }
    },
    resolvedForm() {
      this.cancelUploads()
      this.uploadError = null
      this.handleCompValChange()
    },
    name() {
      this.cancelUploads()
      this.uploadError = null
      this.handleCompValChange()
    }
  },

  mounted() {
    this.handleCompValChange()
  },

  beforeUnmount() {
    this.previewVersion++
    this.cancelUploads()
    this.revokeFileSources(this.files)
  },

  methods: {
    cancelUploads() {
      this.activeUploads.forEach(upload => upload.finish())
      this.activeUploads.clear()
    },
    /**
     * True when the bound value already describes exactly the files we hold —
     * local file updates need no additional preview request.
     */
    matchesLoadedFiles(value) {
      const incoming = value === null || value === undefined || value === ''
        ? []
        : (Array.isArray(value) ? value : [value])
      const incomingUrls = incoming.map(item => (
        item && typeof item === 'object' ? item.file_url : item
      ))
      const currentUrls = this.files.map(file => file.url)

      return incomingUrls.length === currentUrls.length
        && incomingUrls.every((url, index) => url === currentUrls[index])
        && incoming.every((file, index) => (
          typeof file?.file_name !== 'string' || file.file_name === this.files[index].file.name
        ))
    },
    handleCompValChange() {
      const version = ++this.previewVersion
      const value = this.compVal
      const values = value === null || value === undefined || value === ''
        ? []
        : (Array.isArray(value) ? value : [value]).map(file => (
            file instanceof String ? String(file) : file && typeof file === 'object' ? { ...file } : file
          ))
      this.previewError = null
      this.preparingPreviews = values.length > 0
      if (values.length === 0) {
        this.loadingFiles = false
        this.replaceFiles([], false)
        return Promise.resolve()
      }
      this.loadingFiles = true

      // Coalesce value, field-name, and form-context watchers. Keep references
      // visible and serializable even when their preview bytes cannot be read.
      return this.$nextTick().then(() => {
        if (version !== this.previewVersion) return
        const files = values.map(file => this.makeFilePreview(file))
        this.replaceFiles(files, false)
        this.preparingPreviews = false
        const pending = files.filter(file => file.isPlaceholder)
        return Promise.allSettled(pending.map(file => this.getFileFromUrl({
          file_url: file.url,
          file_name: file.file.name,
        }))).then(results => {
          if (version !== this.previewVersion) return
          const loaded = new Map()
          const failed = new Set()
          results.forEach((result, index) => {
            if (result.status === 'fulfilled') loaded.set(pending[index].url, result.value)
            else failed.add(pending[index].url)
          })
          const currentFiles = this.files.map(file => {
            const loadedFile = loaded.get(file.url)
            return loadedFile && file.isPlaceholder
              ? { file: loadedFile, url: file.url, src: this.getFileSrc(loadedFile) }
              : file
          })
          this.previewError = currentFiles.some(file => file.isPlaceholder && failed.has(file.url))
            ? this.$t('forms.fileInput.previewFailed')
            : null
          this.loadingFiles = false
          this.replaceFiles(currentFiles)
        })
      }).catch(error => {
        if (version !== this.previewVersion) return
        console.error('Unable to prepare attachment previews:', error)
        this.previewError = this.$t('forms.fileInput.previewFailed')
        this.replaceFiles([], false)
      }).finally(() => {
        if (version === this.previewVersion) {
          this.loadingFiles = false
          this.preparingPreviews = false
        }
      })
    },
    makeFilePreview(value) {
      const url = value && typeof value === 'object' ? value.file_url : value
      if (typeof url !== 'string' || !url) {
        throw new TypeError('An attachment preview requires a file URL.')
      }
      const existing = this.files.find(file => file.url === url)
      const storedName = typeof value?.file_name === 'string' ? value.file_name : null
      const name = storedName || existing?.file.name || this.getFileNameFromUrl(value)
      if (existing && existing.file.name === name) return existing
      return { file: new File([], name), url, src: null, isPlaceholder: true }
    },
    revokeFileSources(files) {
      files.forEach(file => {
        if (file?.src) URL.revokeObjectURL(file.src)
      })
    },
    replaceFiles(files, syncValue = true) {
      const retainedSources = new Set(files.map(file => file.src).filter(Boolean))
      this.revokeFileSources(this.files.filter(file => !retainedSources.has(file.src)))
      this.files = files
      if (!syncValue) return
      const urls = files.map(file => file.url)
      const value = this.compVal
      const isEmpty = value === null || value === undefined || value === ''
      if (!(isEmpty && urls.length === 0) && (
        !Array.isArray(value) || value.length !== urls.length || value.some((url, index) => url !== urls[index])
      )) {
        this.compVal = urls
      }
      if (this.uploadError) this.resolvedForm?.errors?.set?.(this.name, this.uploadError)
      if (!files.some(file => file.isPlaceholder)) {
        this.previewError = null
        if (this.loadingFiles) {
          this.previewVersion++
          this.loadingFiles = false
          this.preparingPreviews = false
        }
      }
    },
    clearAll() {
      this.replaceFiles([])
    },
    clearFile(index) {
      this.clearUploadProblem()
      this.replaceFiles(this.files.filter((_, fileIndex) => fileIndex !== index))
    },
    onUploadDropEvent(e) {
      this.uploadDragoverEvent = false
      this.droppedFiles(e.dataTransfer.files)
    },
    droppedFiles(droppedFiles) {
      if (!droppedFiles?.length || this.disabled) return

      this.clearUploadProblem()
      for (let i = 0; i < droppedFiles.length; i++) {
        this.uploadFileToServer(droppedFiles.item(i))
      }
    },
    handleEnterPress(event) {
      if (this.preventEnter && !this.disabled) {
        event.preventDefault()
        this.openFileUpload()
      }
    },
    openFileUpload(event) {
      if (this.disabled) return
      if (event?.type === 'keydown') event.preventDefault()
      this.$refs['actual-input']?.click()
    },
    manualFileUpload(e) {
      this.droppedFiles(e.target.files)
    },
    openWebcam() {
      if (!this.canUseCamera) {
        return
      }
      this.isInWebcam = true
    },
    cameraFileUpload(file) {
      this.isInWebcam = false
      this.isUploading = false
      this.clearUploadProblem()
      this.uploadFileToServer(file)
    },
    uploadFileToServer(file) {
      if (this.disabled) return

      const rejection = this.rejectionReasonFor(file)
      if (rejection) {
        this.reportUploadProblem(rejection)

        return
      }

      const upload = this.uploadState.beginUpload()
      this.activeUploads.add(upload)
      return storeFile(file, { context: this.moveToFormAssets ? null : this.uploadContext })
        .then((response) => {
          if (!upload.isCurrent()) return
          const url = file.name.split('.').slice(0, -1).join('.') + '_' + response.uuid + '.' + response.extension
          if (this.moveToFormAssets) {
            return formsApi.assets.upload({ type: 'files', url })
              .then(result => result.url)
          }
          return url
        })
        .then((url) => {
          if (!upload.isCurrent()) return
          const files = this.multiple ? this.files : []
          this.replaceFiles([...files, { file, url, src: this.getFileSrc(file) }])
        })
        .catch((error) => {
          if (!upload.isCurrent()) return
          // A full workspace refuses every file the same way, so "try again"
          // would only send the respondent round in a circle.
          this.reportUploadProblem(
            storageRefusalMessage(error, { t: this.$t, locale: this.$i18n?.locale })
            ?? this.$t('forms.fileInput.uploadFailed', { name: file.name }),
          )
        })
        .finally(() => {
          upload.finish()
          this.activeUploads.delete(upload)
        })
    },

    /**
     * Why a file cannot be uploaded, or null if it can.
     *
     * The size limit was already being *displayed* ("up to 5MB per file") and
     * enforced nowhere, so the respondent was told the rule, allowed to break
     * it, and then given no indication that anything had gone wrong. The type
     * list has a second hole: `accept` filters the file picker, but dragging a
     * file onto the drop zone bypasses it entirely.
     */
    rejectionReasonFor(file) {
      return fileRejectionReason({
        file,
        mbLimit: this.mbLimit,
        accept: this.accept,
        t: this.$t,
      })
    },

    /**
     * Keep batch warnings beside the field. File updates restore them
     * after compVal clears validation errors; another file succeeding in the
     * same selection must not conceal a rejection or failed upload.
     */
    reportUploadProblem(message) {
      this.uploadError = message
      this.resolvedForm?.errors?.set?.(this.name, message)
    },

    clearUploadProblem() {
      this.uploadError = null
      this.resolvedForm?.errors?.clear?.(this.name)
    },
    getFileNameFromUrl(value) {
      if (typeof value?.file_name === 'string' && value.file_name) return value.file_name
      const url = value && typeof value === 'object' ? value.file_url : value
      return url.split(/[?#]/)[0].replace(/^.*(\\|\/|:)/, '')
    },
    async getFileFromUrl(url, defaultType = 'image/jpeg') {
      const name = this.getFileNameFromUrl(url)
      if (typeof url === 'object') {
        url = url?.file_url
      }
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Attachment preview request failed (${response.status}).`)
      const data = await response.blob()
      return new File([data], name, {
        type: data.type || defaultType
      })
    },
    getFileSrc(file) {
      if (file.type && file.type.split('/')[0] === 'image') {
        return URL.createObjectURL(file)
      }
      return null
    }
  }
}
</script>
