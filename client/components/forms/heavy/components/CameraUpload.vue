<template>
  <div
    class="relative overflow-hidden"
    :class="variantSlots.container()"
  >
    <video
      ref="webcamRef"
      autoplay
      playsinline
      muted
      :class="[
        { hidden: !isCapturing, 'absolute inset-0': cameraPermissionStatus !== 'allowed' },
        'w-full h-full object-cover bg-neutral-500'
      ]"
      webkit-playsinline
    />
    <canvas
      ref="canvasRef"
      :class="[
        { hidden: !capturedImage },
        'w-full h-full object-cover'
      ]"
    />
    
    <!-- Barcode scanning overlay -->
    <div 
      v-if="isCapturing && isBarcodeMode && cameraPermissionStatus === 'allowed'"
      class="absolute inset-0 pointer-events-none"
    >
      <!-- Scanning area (transparent window) -->
      <div
        class="absolute inset-0 flex items-strech justify-center px-8 py-12"
      >
        <div class="flex-grow w-full relative">
          <!-- Corner indicators -->
          <div class="absolute top-0 start-0 w-8 h-8 border-t-2 border-s-2 rounded-ss-md border-white" />
          <div class="absolute top-0 end-0 w-8 h-8 border-t-2 border-e-2 rounded-se-md border-white" />
          <div class="absolute bottom-0 start-0 w-8 h-8 border-b-2 border-s-2 rounded-es-md border-white" />
          <div class="absolute bottom-0 end-0 w-8 h-8 border-b-2 border-e-2 rounded-ee-md border-white" />
        </div>
      </div>
    </div>
    
    <div
      v-if="cameraPermissionStatus === 'allowed'"
      class="absolute inset-x-0 grid place-content-center bottom-2"
    >
      <div
        v-if="isCapturing"
        class="p-2 px-4 flex items-center justify-center text-xs gap-3"
      >
        <!--
          These were `<span @click>`: not focusable, not activated by Enter or
          Space, and announced as nothing. A keyboard-only respondent who
          opened the camera could not take the photo, could not switch camera,
          and -- worse -- had no way to close it again.
        -->
        <button
          v-if="!isBarcodeMode"
          type="button"
          :aria-label="$t('forms.cameraUpload.takePhoto')"
          class="cursor-pointer rounded-full w-12 h-12 border-2 grid place-content-center bg-white/20 backdrop-blur-xs shadow-sm"
          @click="processCapturedImage"
        >
          <span
            aria-hidden="true"
            class="bg-white rounded-full w-8 h-8 grid place-content-center"
          />
        </button>
        <button
          type="button"
          :aria-label="$t('forms.cameraUpload.closeCamera')"
          class="text-white cursor-pointer bg-black/40 rounded-full backdrop-blur-xs shadow-sm w-12 h-12 grid place-content-center"
          @click="cancelCamera"
        >
          <Icon
            name="heroicons:x-mark"
            class="w-6 h-6"
            aria-hidden="true"
          />
        </button>
        <button
          v-if="isMobileDevice"
          type="button"
          :aria-label="$t('forms.cameraUpload.switchCamera')"
          class="text-white cursor-pointer bg-black/40 rounded-full backdrop-blur-xs shadow-sm w-12 h-12 grid place-content-center"
          @click="switchCamera"
        >
          <Icon
            name="heroicons:arrow-path"
            class="w-6 h-6"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
    <div
      v-else-if="cameraPermissionStatus === 'blocked'"
      class="relative p-5 flex flex-col items-center justify-center space-y-4 text-center border border-neutral-400/30"
      :class="feedbackClasses"
    >
      <Icon
        aria-hidden="true"
        :name="isBarcodeMode ? 'i-material-symbols-barcode-scanner-rounded' : 'i-heroicons-camera'"
        class="w-6 h-6 shrink-0"
      />
      <p class="text-center font-bold">
        {{ $t('forms.cameraUpload.allowCameraPermission') }}
      </p>
      <p class="text-xs">
        {{ $t('forms.cameraUpload.allowCameraPermissionDescription') }}
      </p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        <UButton
          color="neutral"
          variant="solid"
          class="min-h-11"
          @click.stop="openCameraUpload"
        >
          {{ $t('forms.cameraUpload.tryAgain') }}
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11"
          @click.stop="cancelCamera"
        >
          {{ $t('forms.cameraUpload.gotIt') }}
        </UButton>
      </div>
    </div>

    <div
      v-else-if="cameraPermissionStatus === 'loading'"
      class="relative p-5 flex flex-col items-center justify-center space-y-4 text-center border border-neutral-400/30"
      :class="feedbackClasses"
    >
      <div class="w-6 h-6 shrink-0">
        <Loader />
      </div>
      <UButton
        color="neutral"
        variant="outline"
        class="min-h-11"
        @click.stop="cancelCamera"
      >
        {{ $t('forms.cameraUpload.closeCamera') }}
      </UButton>
    </div>
    <div
      v-else
      class="relative p-5 flex flex-col items-center justify-center space-y-4 text-center border border-neutral-400/30"
      :class="feedbackClasses"
    >
      <Icon
        aria-hidden="true"
        :name="isBarcodeMode ? 'i-material-symbols-barcode-scanner-rounded' : 'heroicons:video-camera-slash'"
        class="w-6 h-6 shrink-0"
      />
      <p class="text-center font-bold">
        {{ $t('forms.cameraUpload.cameraDeviceError') }}
      </p>
      <p class="text-xs">
        {{ $t('forms.cameraUpload.cameraDeviceErrorDescription') }}
      </p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        <UButton
          color="neutral"
          variant="solid"
          class="min-h-11"
          @click.stop="openCameraUpload"
        >
          {{ $t('forms.cameraUpload.tryAgain') }}
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11"
          @click.stop="cancelCamera"
        >
          {{ $t('forms.cameraUpload.goBack') }}
        </UButton>
      </div>
    </div>
  </div>
</template>

<script>
import Webcam from "webcam-easy"
import { BrowserMultiFormatReader, DecodeHintType, BarcodeFormat } from '@zxing/library'
import { captureException } from '@sentry/core'
import { tv } from 'tailwind-variants'
import { fileInputTheme } from '~/lib/forms/themes/file-input.theme.js'

export default {
  name: "CameraUpload",
  props: {
    isBarcodeMode: {
      type: Boolean,
      default: false
    },
    decoders: {
      type: Array,
      default: () => []
    }
  },
  emits: ['stopWebcam', 'uploadImage', 'barcodeDetected'],
  data: () => ({
    webcam: null,
    isCapturing: false,
    capturedImage: null,
    cameraPermissionStatus: "loading",
    zxingReader: null,
    currentFacingMode: 'user',
    mediaStream: null,
    cameraGeneration: 0,
    cameraStartTimer: null,
    cancelMetadataWait: null,
    disposed: false
  }),
  setup() {
    const themeName = inject('formTheme', null)
    const size = inject('formSize', null)
    const borderRadius = inject('formBorderRadius', null)
    const resolvedTheme = computed(() => themeName?.value || 'default')
    const resolvedSize = computed(() => size?.value || 'md')
    const resolvedBorderRadius = computed(() => borderRadius?.value || 'small')
    const variants = computed(() => tv(fileInputTheme, {}))
    const variantSlots = computed(() => variants.value({
      theme: resolvedTheme.value,
      size: resolvedSize.value,
      borderRadius: resolvedBorderRadius.value
    }))
    const feedbackClasses = computed(() => variantSlots.value.container({
      class: 'bg-white text-neutral-700 hover:bg-white dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-900'
    }))
    return { variantSlots, feedbackClasses }
  },
  computed: {
    videoDisplay() {
      return this.isCapturing ? "" : "hidden"
    },
    canvasDisplay() {
      return !this.isCapturing && this.capturedImage ? "" : "hidden"
    },
    isMobileDevice() {
      return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
    }
  },
  mounted() {
    if (this.isBarcodeMode && this.isMobileDevice) {
      this.currentFacingMode = 'environment'
    }
    this.openCameraUpload()
  },

  beforeUnmount() {
    this.disposed = true
    this.cleanupCurrentStream()
  },

  methods: {
    isCurrentCamera(generation) {
      return !this.disposed && this.isCapturing && generation === this.cameraGeneration
    },
    cleanupCurrentStream() {
      this.cameraGeneration++
      clearTimeout(this.cameraStartTimer)
      this.cameraStartTimer = null
      this.cancelMetadataWait?.()
      this.cancelMetadataWait = null

      const video = this.$refs.webcamRef
      const tracks = new Set([
        ...(this.mediaStream?.getTracks() || []),
        ...(video?.srcObject?.getTracks() || [])
      ])
      if (video) video.onloadedmetadata = null

      if (this.zxingReader) {
        this.zxingReader.reset()
        this.zxingReader = null
      }

      if (this.webcam) {
        this.webcam.stop()
        this.webcam = null
      }

      tracks.forEach(track => track.stop())
      this.mediaStream = null
      if (video) video.srcObject = null
    },

    switchCamera() {
      if (!this.isMobileDevice) return

      this.currentFacingMode = this.currentFacingMode === 'user' ? 'environment' : 'user'
      return this.openCameraUpload()
    },

    async openCameraUpload() {
      if (this.disposed) return

      this.cleanupCurrentStream()
      const generation = this.cameraGeneration
      const video = this.$refs.webcamRef
      this.isCapturing = true
      this.capturedImage = null
      this.cameraPermissionStatus = "loading"

      try {
        if (this.isBarcodeMode) {
          // Keep loading until the scanner attaches, not just until it starts.
          this.cameraStartTimer = setTimeout(() => {
            this.cameraStartTimer = null
            if (this.isCurrentCamera(generation)) this.initZxingDirect(generation)
          }, 500)
          return
        }

        // Regular camera mode - use existing logic
        // Determine the facing mode to use
        const facingMode = this.currentFacingMode

        // Create constraints based on device capabilities
        const constraints = {
          audio: false,
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 }
          }
        }

        // Use exact constraints for mobile devices to ensure proper camera selection
        if (this.isMobileDevice) {
          constraints.video.facingMode = { exact: facingMode }
        } else {
          constraints.video.facingMode = facingMode
        }

        // Try to get the stream with the specified constraints
        let stream
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints)
        } catch (err) {
          if (!this.isCurrentCamera(generation)) return

          // If exact constraint fails, fall back to preference
          if (this.isMobileDevice && err.name === 'OverconstrainedError') {
            constraints.video.facingMode = facingMode
            stream = await navigator.mediaDevices.getUserMedia(constraints)
          } else {
            throw err
          }
        }

        // Permission cannot be cancelled, so release any grant owned by an old view.
        if (!this.isCurrentCamera(generation)) {
          stream.getTracks().forEach(track => track.stop())
          return
        }

        this.mediaStream = stream
        video.srcObject = stream
        
        this.webcam = new Webcam(
          video,
          facingMode,
          this.$refs.canvasRef
        )
        
        await new Promise((resolve, reject) => {
          this.cancelMetadataWait = resolve
          video.onloadedmetadata = () => {
            if (!this.isCurrentCamera(generation)) {
              resolve()
              return
            }
            video.play().then(resolve).catch(reject)
          }
        })

        if (!this.isCurrentCamera(generation)) return

        this.cancelMetadataWait = null
        video.onloadedmetadata = null
        this.cameraPermissionStatus = "allowed"
      } catch (err) {
        if (!this.isCurrentCamera(generation)) return

        this.cleanupCurrentStream()
        console.error('Camera error:', err)
        if (err.name === 'NotAllowedError' || err.toString().includes('Permission denied')) {
          this.cameraPermissionStatus = "blocked"
        } else {
          this.cameraPermissionStatus = "unknown"
        }
      }
    },
    async initZxingDirect(generation = this.cameraGeneration) {
      if (!this.isCurrentCamera(generation)) return

      if (this.zxingReader) {
        this.zxingReader.reset()
        this.zxingReader = null
      }

      const hints = new Map()
      const formats = (this.decoders || []).map(decoder => {
        // Map decoder strings to BarcodeFormat enum values
        // Remove _reader suffix for mapping
        const cleanDecoder = decoder.replace('_reader', '').toLowerCase()
        
        switch(cleanDecoder) {
          case 'ean_8': return BarcodeFormat.EAN_8
          case 'ean': 
          case 'ean_13': return BarcodeFormat.EAN_13
          case 'upc':
          case 'upc_a': return BarcodeFormat.UPC_A
          case 'upc_e': return BarcodeFormat.UPC_E
          case 'code_39': return BarcodeFormat.CODE_39
          case 'code_93': return BarcodeFormat.CODE_93
          case 'code_128': return BarcodeFormat.CODE_128
          case 'codabar': return BarcodeFormat.CODABAR
          case 'itf': return BarcodeFormat.ITF
          case 'qr':
          case 'qr_code': return BarcodeFormat.QR_CODE
          case 'data_matrix': return BarcodeFormat.DATA_MATRIX
          case 'aztec': return BarcodeFormat.AZTEC
          case 'pdf_417': return BarcodeFormat.PDF_417
          default: 
            console.warn('Unsupported barcode format:', decoder)
            return null
        }
      }).filter(format => format !== null)

      if (formats.length > 0) {
        hints.set(DecodeHintType.POSSIBLE_FORMATS, formats)
      }

      this.zxingReader = new BrowserMultiFormatReader(hints)
      const reader = this.zxingReader
      const video = this.$refs.webcamRef
      const isCurrentReader = () => this.isCurrentCamera(generation) && this.zxingReader === reader

      // Camera APIs are only exposed in a secure context (HTTPS or localhost).
      // Bail out with a clear device error rather than throwing a confusing
      // TypeError when the form is served over plain HTTP.
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        console.error('Camera error in ZXing Direct: mediaDevices API unavailable (insecure context?)')
        this.cameraPermissionStatus = "unknown"
        return
      }

      const decodeCallback = (result, error) => {
        if (!isCurrentReader()) return

        if (result) {
          this.$emit('barcodeDetected', result.text)
        }
        // NotFoundException is emitted continuously while no barcode is in
        // frame - it's expected, so only surface genuine decoding errors.
        else if (error && error.name && !error.name.includes('NotFoundException') && !error.message?.includes('No MultiFormat Readers')) {
          console.error('ZXing decoding error:', error.name, error.message)
        }
      }

      const preferredConstraints = {
        audio: false,
        video: {
          facingMode: this.currentFacingMode,
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      }
      // Minimal fallback for cameras that don't advertise a facingMode or the
      // requested resolution (common on desktop/virtual webcams). Without this
      // the preferred request fails with NotFoundError/OverconstrainedError and
      // the scanner never starts even though a working camera is present.
      const fallbackConstraints = { audio: false, video: true }
      const startReader = constraints => navigator.mediaDevices.getUserMedia(constraints).then(stream => {
        // ZXing would attach a late grant before its startup promise settles.
        if (!isCurrentReader()) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        this.mediaStream = stream
        return reader.decodeFromStream(stream, video, decodeCallback)
      })

      try {
        await startReader(preferredConstraints)
        if (!isCurrentReader()) {
          reader.reset()
          return
        }

        this.cameraPermissionStatus = "allowed"
      } catch (err) {
        if (!isCurrentReader()) {
          reader.reset()
          return
        }

        const isPermissionError = err.name === 'NotAllowedError' || err.toString().includes('Permission denied')
        const isConstraintError = err.name === 'NotFoundError' || err.name === 'OverconstrainedError'

        let finalErr = err
        // Retry once with a minimal request when the preferred stream can't be
        // satisfied, but never retry an explicit permission denial.
        if (isConstraintError && !isPermissionError) {
          try {
            await startReader(fallbackConstraints)
            if (!isCurrentReader()) {
              reader.reset()
              return
            }

            this.cameraPermissionStatus = "allowed"
            return
          } catch (fallbackErr) {
            if (!isCurrentReader()) {
              reader.reset()
              return
            }
            finalErr = fallbackErr
          }
        }

        this.cleanupCurrentStream()
        console.error('Camera error in ZXing Direct:', finalErr)
        if (finalErr.name === 'NotAllowedError' || finalErr.toString().includes('Permission denied')) {
          this.cameraPermissionStatus = "blocked"
        } else {
          this.cameraPermissionStatus = "unknown"
        }

        // These camera errors are expected on real user hardware (no webcam,
        // permission denied, device busy, insecure context) and would be pure
        // noise in Sentry. `beforeSend`/global handlers never see this error
        // anyway because it's caught here, so explicitly report only a genuinely
        // UNEXPECTED failure (e.g. an internal ZXing/SDK bug) that means the
        // scanner is broken for everyone rather than for one environment.
        const expectedCameraErrors = [
          'NotAllowedError',
          'NotFoundError',
          'NotReadableError',
          'OverconstrainedError',
          'SecurityError',
          'AbortError'
        ]
        if (!expectedCameraErrors.includes(finalErr?.name)) {
          captureException(finalErr, { tags: { feature: 'barcode-scanner' } })
        }
      }
    },
    cancelCamera() {
      this.isCapturing = false
      this.capturedImage = null
      this.cleanupCurrentStream()  // Use the cleanup method
      this.$emit("stopWebcam")
    },
    processCapturedImage() {
      if (!this.webcam) {
        return
      }
      
      this.capturedImage = this.webcam.snap()
      this.isCapturing = false
      this.cleanupCurrentStream()
      const byteCharacters = atob(this.capturedImage.split(",")[1])
      const byteArrays = []
      for (let offset = 0; offset < byteCharacters.length; offset += 512) {
        const slice = byteCharacters.slice(offset, offset + 512)

        const byteNumbers = new Array(slice.length)
        for (let i = 0; i < slice.length; i++) {
          byteNumbers[i] = slice.charCodeAt(i)
        }

        const byteArray = new Uint8Array(byteNumbers)
        byteArrays.push(byteArray)
      }

      const blob = new Blob(byteArrays, { type: "image/png" })
      const filename = Date.now()
      const file = new File([blob], `${filename}.png`, { type: "image/png" })
      this.$emit("uploadImage", file)
    },
  },
}
</script>
