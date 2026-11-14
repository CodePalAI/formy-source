<template>
  <section
    id="pdf-signer"
    dir="rtl"
    class="scroll-mt-24 rounded-2xl border border-brand-100 bg-gradient-to-b from-brand-50/60 to-white p-5 shadow-sm sm:p-7"
    aria-labelledby="pdf-signer-heading"
  >
    <p class="text-xs font-semibold uppercase tracking-wide text-brand-600">חתימה על PDF — חינם ובלי העלאה לשרת</p>
    <h2 id="pdf-signer-heading" class="mt-1 text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
      חתמו על מסמך PDF כאן בעמוד — בחרו קובץ, ציירו חתימה, הורידו PDF חתום
    </h2>
    <p class="mt-2 max-w-2xl text-sm leading-7 text-ink-600">
      הכלי רץ במלואו בדפדפן שלכם: הקובץ נפתח מהמכשיר, החתימה מוטמעת בו מקומית וההורדה חוזרת אליכם.
      שום עותק של המסמך לא נשלח לשרת של Formy ולא לשרת של אף צד שלישי — מה שחשוב במיוחד בחוזה,
      בתלוש או בכל מסמך עם פרטים אישיים.
    </p>

    <ol class="mt-5 grid gap-3 sm:grid-cols-2">
      <li
        v-for="(step, index) in steps"
        :key="step.title"
        class="flex gap-3 rounded-xl border border-ink-100 bg-white/70 p-4"
      >
        <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">{{ index + 1 }}</span>
        <span class="text-sm leading-7 text-ink-700"><strong class="font-semibold text-ink-900">{{ step.title }}</strong> — {{ step.text }}</span>
      </li>
    </ol>

    <!-- Step 1 — choose the file -->
    <div class="mt-6">
      <label for="pdf-signer-file" class="block text-sm font-semibold text-ink-900">1. בחרו את קובץ ה-PDF</label>
      <input
        id="pdf-signer-file"
        ref="fileInputEl"
        type="file"
        accept="application/pdf,.pdf"
        class="mt-2 block w-full cursor-pointer rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm text-ink-700 file:me-3 file:rounded-full file:border-0 file:bg-brand-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-brand-700 hover:file:bg-brand-100"
        @change="onFileChange"
      >
      <p v-if="fileName" class="mt-2 text-sm text-ink-600">
        <UIcon name="i-lucide-file-text" class="ms-0 me-1 inline-block h-4 w-4 align-text-bottom text-brand-600" aria-hidden="true" />
        {{ fileName }}<template v-if="fileSizeLabel"> · {{ fileSizeLabel }}</template><template v-if="pageCount"> · {{ pageCount }} עמודים</template>
      </p>
      <p v-if="status" class="mt-2 text-sm font-medium" :class="statusIsError ? 'text-red-700' : 'text-ink-600'" role="status">{{ status }}</p>
    </div>

    <!-- Step 2 — build the signature -->
    <div class="mt-6">
      <p class="text-sm font-semibold text-ink-900">2. ציירו או הקלידו את החתימה</p>
      <div class="mt-2 inline-flex rounded-full border border-ink-200 bg-white p-1" role="tablist" aria-label="שיטת יצירת החתימה">
        <button
          type="button"
          role="tab"
          :aria-selected="mode === 'draw'"
          :class="tabClass('draw')"
          @click="setMode('draw')"
        >
          <UIcon name="i-lucide-pen-tool" class="h-4 w-4" aria-hidden="true" />
          ציור
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="mode === 'type'"
          :class="tabClass('type')"
          @click="setMode('type')"
        >
          <UIcon name="i-lucide-type" class="h-4 w-4" aria-hidden="true" />
          הקלדה
        </button>
      </div>

      <label v-if="mode === 'type'" class="mt-3 block">
        <span class="sr-only">הקלידו את שמכם לחתימה</span>
        <input
          v-model="typedText"
          type="text"
          :dir="fieldDir(typedText)"
          maxlength="40"
          placeholder="הקלידו את השם שלכם"
          class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          @input="renderTyped"
        >
      </label>

      <div class="mt-3 overflow-hidden rounded-xl border-2 border-dashed border-ink-200 bg-white">
        <div class="relative">
          <canvas
            ref="signatureCanvasEl"
            class="block h-[150px] w-full touch-none sm:h-[170px]"
            :class="mode === 'draw' ? 'cursor-crosshair' : 'cursor-default'"
            role="img"
            aria-label="אזור ציור החתימה"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointerleave="onPointerUp"
          />
          <p
            v-if="!hasSignature"
            class="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-ink-500"
          >
            {{ mode === 'draw' ? 'ציירו כאן את החתימה — באצבע, בעט או בעכבר' : 'הקלידו את השם למעלה כדי לראות תצוגה מקדימה' }}
          </p>
        </div>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div class="flex items-center gap-2">
          <span class="text-sm font-medium text-ink-700">צבע:</span>
          <button
            v-for="color in penColors"
            :key="color.value"
            type="button"
            :aria-label="`צבע ${color.label}`"
            :aria-pressed="penColor === color.value"
            :class="['h-7 w-7 rounded-full border-2 t-fast', penColor === color.value ? 'border-brand-500 ring-2 ring-brand-100' : 'border-ink-200']"
            :style="{ backgroundColor: color.value }"
            @click="selectColor(color.value)"
          />
        </div>
        <button
          type="button"
          class="inline-flex min-h-11 items-center gap-2 rounded-full border border-ink-200 bg-white px-4 py-2 text-sm font-semibold text-ink-700 t-fast hover:bg-ink-50"
          @click="clearSignature"
        >
          <UIcon name="i-lucide-eraser" class="h-4 w-4" aria-hidden="true" />
          ניקוי החתימה
        </button>
      </div>
    </div>

    <!-- Step 3 — place it on the page -->
    <div class="mt-6">
      <p class="text-sm font-semibold text-ink-900">3. הקישו על המסמך במקום שבו החתימה צריכה להופיע</p>
      <div v-if="pageCount > 1" class="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-ink-200 bg-white px-4 py-2 text-sm font-semibold text-ink-700 t-fast hover:bg-ink-50 disabled:opacity-40"
          :disabled="pageNumber <= 1 || busy"
          @click="goToPage(pageNumber - 1)"
        >
          <UIcon name="i-lucide-chevron-right" class="h-4 w-4" aria-hidden="true" />
          הקודם
        </button>
        <span class="text-sm text-ink-700">עמוד {{ pageNumber }} מתוך {{ pageCount }}</span>
        <button
          type="button"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-ink-200 bg-white px-4 py-2 text-sm font-semibold text-ink-700 t-fast hover:bg-ink-50 disabled:opacity-40"
          :disabled="pageNumber >= pageCount || busy"
          @click="goToPage(pageNumber + 1)"
        >
          הבא
          <UIcon name="i-lucide-chevron-left" class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div class="mt-3 rounded-xl border border-ink-200 bg-surface-sunken/50 p-3">
        <div v-if="!documentReady" class="flex min-h-[140px] items-center justify-center px-4 text-center text-sm text-ink-500">
          תצוגת המסמך תופיע כאן אחרי שתבחרו קובץ PDF. הקובץ נפתח מהמכשיר שלכם ולא נשלח לשום מקום.
        </div>
        <div v-show="documentReady" class="relative mx-auto w-full">
          <canvas
            ref="pageCanvasEl"
            class="block w-full cursor-crosshair touch-manipulation rounded-lg bg-white shadow-sm"
            aria-label="תצוגה מקדימה של עמוד המסמך — הקישו כדי למקם את החתימה"
            @click="onPagePick"
          />
          <img
            v-if="placement && signatureDataUrl"
            :src="signatureDataUrl"
            alt="תצוגה מקדימה של מיקום החתימה"
            class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 select-none"
            :style="overlayStyle"
          >
        </div>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <label for="pdf-signer-size" class="text-sm font-medium text-ink-700">גודל החתימה:</label>
        <input
          id="pdf-signer-size"
          v-model.number="sizePercent"
          type="range"
          min="10"
          max="60"
          step="1"
          class="accent-brand-500"
        >
        <span class="text-sm text-ink-600">{{ sizePercent }}% מרוחב העמוד</span>
      </div>
    </div>

    <!-- Step 4 — download -->
    <div class="mt-6 flex flex-wrap items-center gap-3">
      <button
        type="button"
        :disabled="!canSign || busy"
        class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-5 py-2.5 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
        @click="downloadSigned"
      >
        <UIcon name="i-lucide-download" class="h-4 w-4" aria-hidden="true" />
        4. הורדת PDF חתום
      </button>
      <button
        type="button"
        class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-ink-200 bg-white px-5 py-2.5 text-sm font-semibold text-ink-700 t-fast hover:bg-ink-50"
        @click="reset"
      >
        <UIcon name="i-lucide-rotate-ccw" class="h-4 w-4" aria-hidden="true" />
        התחלה מחדש
      </button>
    </div>

    <p class="mt-5 rounded-xl bg-surface-sunken/70 p-4 text-sm leading-7 text-ink-600">
      <UIcon name="i-lucide-info" class="ms-0 me-1 inline-block h-4 w-4 align-text-bottom text-brand-600" aria-hidden="true" />
      החתימה כאן היא חתימה אלקטרונית פשוטה — היא מוטמעת בקובץ כתמונה, בלי תעודה של גורם מאשר.
      צריכים שאנשים <em>אחרים</em> יחתמו, שוב ושוב, בלי לשלוח קבצים הלוך ושוב?
      <NuxtLink to="/features/digital-signature" class="font-semibold text-brand-600 underline decoration-brand-300 underline-offset-2 hover:text-brand-700">הוסיפו שדה חתימה לטופס</NuxtLink>
      — כל חותם חותם ישירות על המסך וכל תגובה חוזרת אליכם כ-PDF חתום.
    </p>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

// Deterministic defaults so SSR and client render identically. Every browser API
// below sits inside an event handler; nothing runs during the first render, and
// there is no new Date() / Intl formatting anywhere in this component.
// See test/nuxt/blog-tool-ssr-contract.spec.ts for the contract this must keep.
const steps = [
  { title: 'בחרו קובץ', text: 'ה-PDF נפתח מהמכשיר שלכם ונשאר בדפדפן.' },
  { title: 'צרו חתימה', text: 'ציירו באצבע או בעכבר, או הקלידו את השם.' },
  { title: 'מקמו אותה', text: 'הקישו על העמוד במקום שבו החתימה צריכה להופיע.' },
  { title: 'הורידו PDF חתום', text: 'הקובץ החתום נשמר אצלכם, מוכן לשליחה.' },
]

const penColors = [
  { label: 'שחור', value: '#1f2937' },
  { label: 'כחול', value: '#1d4ed8' },
  { label: 'אדום', value: '#b91c1c' },
]

const MAX_BYTES = 25 * 1024 * 1024

const fileInputEl = ref(null)
const signatureCanvasEl = ref(null)
const pageCanvasEl = ref(null)

const mode = ref('draw')
const penColor = ref('#1f2937')
const typedText = ref('')
const hasSignature = ref(false)
const signatureDataUrl = ref('')
const fileName = ref('')
const fileBytes = ref(0)
const pageCount = ref(0)
const pageNumber = ref(1)
const placement = ref(null)
const sizePercent = ref(28)
const status = ref('')
const statusIsError = ref(false)
const busy = ref(false)
const documentReady = ref(false)

let sourceBytes = null
let pdfDoc = null
let sigCtx = null
let sigDpr = 1
let drawing = false
let lastX = 0
let lastY = 0

const canSign = computed(() => documentReady.value && hasSignature.value && Boolean(placement.value))

// Hand-rolled so the label never depends on Intl/locale data, which can differ
// between the server render and the browser.
const fileSizeLabel = computed(() => {
  const bytes = fileBytes.value
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} בייט`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  const mb = kb / 1024
  return `${Math.round(mb * 10) / 10} MB`
})

const overlayStyle = computed(() => {
  const spot = placement.value
  if (!spot) return {}
  return {
    left: `${spot.u * 100}%`,
    top: `${spot.v * 100}%`,
    width: `${sizePercent.value}%`,
    opacity: '0.9',
  }
})

const tabClass = (value) => [
  'inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold t-fast',
  mode.value === value ? 'bg-brand-gradient-strong text-white shadow-sm' : 'text-ink-600 hover:text-ink-900',
]

function setStatus(message, isError = false) {
  status.value = message
  statusIsError.value = isError
}

/* ---------- signature pad ---------- */

function setupSignatureCanvas() {
  const canvas = signatureCanvasEl.value
  if (!canvas) return false
  const rect = canvas.getBoundingClientRect()
  if (!rect.width || !rect.height) return false
  sigDpr = Math.min(window.devicePixelRatio || 1, 3)
  canvas.width = Math.round(rect.width * sigDpr)
  canvas.height = Math.round(rect.height * sigDpr)
  // Null in hardened / anti-fingerprinting browsers. This component renders
  // outside <ClientOnly>, so an unguarded throw here lands in the hydration
  // flush and takes the whole post's Vue app down.
  const context = canvas.getContext('2d')
  if (!context) return false
  context.scale(sigDpr, sigDpr)
  context.lineCap = 'round'
  context.lineJoin = 'round'
  sigCtx = context
  return true
}

function ensureSignatureCanvas() {
  if (sigCtx) return true
  return setupSignatureCanvas()
}

function signaturePoint(event) {
  const rect = signatureCanvasEl.value.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function onPointerDown(event) {
  if (mode.value !== 'draw' || !ensureSignatureCanvas()) return
  event.preventDefault()
  drawing = true
  const { x, y } = signaturePoint(event)
  lastX = x
  lastY = y
  sigCtx.beginPath()
  sigCtx.fillStyle = penColor.value
  sigCtx.arc(x, y, 1.6, 0, Math.PI * 2)
  sigCtx.fill()
  hasSignature.value = true
  try {
    signatureCanvasEl.value.setPointerCapture(event.pointerId)
  } catch {
    /* pointer capture is best-effort */
  }
}

function onPointerMove(event) {
  if (!drawing || mode.value !== 'draw' || !sigCtx) return
  event.preventDefault()
  const { x, y } = signaturePoint(event)
  sigCtx.beginPath()
  sigCtx.strokeStyle = penColor.value
  sigCtx.lineWidth = 3.2
  sigCtx.moveTo(lastX, lastY)
  sigCtx.lineTo(x, y)
  sigCtx.stroke()
  lastX = x
  lastY = y
}

function onPointerUp() {
  if (!drawing) return
  drawing = false
  refreshSignaturePreview()
}

function renderTyped() {
  if (mode.value !== 'type' || !ensureSignatureCanvas()) return
  const canvas = signatureCanvasEl.value
  const width = canvas.width / sigDpr
  const height = canvas.height / sigDpr
  sigCtx.clearRect(0, 0, canvas.width, canvas.height)
  const text = typedText.value.trim()
  hasSignature.value = text.length > 0
  if (!text) {
    signatureDataUrl.value = ''
    return
  }
  let size = 60
  sigCtx.fillStyle = penColor.value
  sigCtx.textAlign = 'center'
  sigCtx.textBaseline = 'middle'
  do {
    sigCtx.font = `${size}px "Segoe Script", "Bradley Hand", cursive`
    size -= 2
  } while (sigCtx.measureText(text).width > width - 32 && size > 14)
  sigCtx.fillText(text, width / 2, height / 2)
  refreshSignaturePreview()
}

function setMode(next) {
  if (mode.value === next) return
  mode.value = next
  clearSignature()
}

function selectColor(value) {
  penColor.value = value
  if (mode.value === 'type') renderTyped()
}

function clearSignature() {
  const canvas = signatureCanvasEl.value
  if (canvas && sigCtx) sigCtx.clearRect(0, 0, canvas.width, canvas.height)
  hasSignature.value = false
  signatureDataUrl.value = ''
}

// Crop to the ink's bounding box so the stamped signature has no dead margin.
function croppedSignatureCanvas() {
  const canvas = signatureCanvasEl.value
  if (!canvas || !sigCtx) return null
  const { width, height } = canvas
  if (!width || !height) return null
  let image
  try {
    image = sigCtx.getImageData(0, 0, width, height)
  } catch {
    return null
  }
  const data = image.data
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) return null
  const pad = Math.round(6 * sigDpr)
  minX = Math.max(0, minX - pad)
  minY = Math.max(0, minY - pad)
  maxX = Math.min(width, maxX + pad)
  maxY = Math.min(height, maxY + pad)
  const out = document.createElement('canvas')
  out.width = Math.max(1, maxX - minX)
  out.height = Math.max(1, maxY - minY)
  const outCtx = out.getContext('2d')
  if (!outCtx) return null
  outCtx.drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height)
  return out
}

function refreshSignaturePreview() {
  const cropped = croppedSignatureCanvas()
  signatureDataUrl.value = cropped ? cropped.toDataURL('image/png') : ''
}

/* ---------- document ---------- */

async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist/build/pdf.mjs')
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    const worker = await import('pdfjs-dist/build/pdf.worker.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  }
  return pdfjs
}

async function onFileChange(event) {
  const file = event.target?.files?.[0]
  if (!file) return
  resetDocument()
  if (file.size > MAX_BYTES) {
    setStatus('הקובץ גדול מ-25MB. נסו קובץ קטן יותר, או חתמו דרך טופס עם שדה חתימה.', true)
    return
  }
  fileName.value = file.name
  fileBytes.value = file.size
  busy.value = true
  setStatus('פותח את המסמך…')
  try {
    const buffer = await file.arrayBuffer()
    sourceBytes = new Uint8Array(buffer)
    const pdfjs = await loadPdfJs()
    // pdf.js transfers ownership of the buffer it is given, so hand it a copy
    // and keep our pristine bytes for the pdf-lib write pass.
    pdfDoc = await pdfjs.getDocument({ data: sourceBytes.slice() }).promise
    pageCount.value = pdfDoc.numPages
    pageNumber.value = 1
    documentReady.value = true
    await renderPage(1)
    setStatus('המסמך נפתח. הקישו על העמוד כדי למקם את החתימה.')
  } catch {
    resetDocument()
    setStatus('לא הצלחנו לפתוח את הקובץ. ודאו שזה PDF תקין ושאינו מוגן בסיסמה.', true)
  } finally {
    busy.value = false
  }
}

async function renderPage(number) {
  if (!pdfDoc) return
  const canvas = pageCanvasEl.value
  if (!canvas) return
  const context = canvas.getContext('2d')
  if (!context) return
  const page = await pdfDoc.getPage(number)
  const base = page.getViewport({ scale: 1 })
  const targetWidth = Math.min(1100, Math.max(560, Math.round(canvas.clientWidth || 720)))
  const viewport = page.getViewport({ scale: targetWidth / base.width })
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvasContext: context, viewport }).promise
}

async function goToPage(next) {
  if (!pdfDoc || next < 1 || next > pageCount.value) return
  busy.value = true
  pageNumber.value = next
  placement.value = null
  try {
    await renderPage(next)
  } finally {
    busy.value = false
  }
}

function onPagePick(event) {
  if (!documentReady.value) return
  const rect = event.currentTarget.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  placement.value = {
    page: pageNumber.value,
    u: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
    v: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
  }
  if (!hasSignature.value) setStatus('המיקום נשמר. עכשיו ציירו או הקלידו את החתימה.')
  else setStatus('הכול מוכן — אפשר להוריד PDF חתום.')
}

/* ---------- write ---------- */

// The displayed page already has /Rotate applied, so a tap has to be mapped back
// into the page's unrotated user space (origin bottom-left) before pdf-lib draws
// into it, and the stamp itself pre-rotated so it reads upright after the viewer
// applies the page rotation.
function toUnrotatedPoint(u, v, width, height, angle) {
  if (angle === 90) return { x: v * width, y: u * height }
  if (angle === 180) return { x: (1 - u) * width, y: v * height }
  if (angle === 270) return { x: (1 - v) * width, y: (1 - u) * height }
  return { x: u * width, y: (1 - v) * height }
}

// pdf-lib rotates a drawn image around its bottom-left anchor, so solve for the
// anchor that puts the image's centre on the tapped point.
function anchorForCentre(centre, drawWidth, drawHeight, angle) {
  const radians = (angle * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const halfW = drawWidth / 2
  const halfH = drawHeight / 2
  return {
    x: centre.x - halfW * cos + halfH * sin,
    y: centre.y - halfW * sin - halfH * cos,
  }
}

async function downloadSigned() {
  if (!canSign.value || !sourceBytes) return
  const cropped = croppedSignatureCanvas()
  if (!cropped) {
    setStatus('לא זיהינו חתימה. ציירו או הקלידו אותה ונסו שוב.', true)
    return
  }
  busy.value = true
  setStatus('מטמיע את החתימה בקובץ…')
  try {
    const { PDFDocument, degrees } = await import('pdf-lib')
    const doc = await PDFDocument.load(sourceBytes, { ignoreEncryption: false })
    const page = doc.getPage(placement.value.page - 1)
    const { width, height } = page.getSize()
    const angle = ((page.getRotation().angle % 360) + 360) % 360
    const displayWidth = angle === 90 || angle === 270 ? height : width

    const pngBytes = dataUrlToBytes(cropped.toDataURL('image/png'))
    const png = await doc.embedPng(pngBytes)
    const drawWidth = (sizePercent.value / 100) * displayWidth
    const drawHeight = (drawWidth * cropped.height) / cropped.width
    const centre = toUnrotatedPoint(placement.value.u, placement.value.v, width, height, angle)
    const anchor = anchorForCentre(centre, drawWidth, drawHeight, angle)

    page.drawImage(png, {
      x: anchor.x,
      y: anchor.y,
      width: drawWidth,
      height: drawHeight,
      rotate: degrees(angle),
    })

    const signed = await doc.save()
    triggerDownload(signed, signedFileName(fileName.value))
    setStatus('הקובץ החתום הורד למכשיר שלכם.')
  } catch {
    setStatus('לא הצלחנו לחתום על הקובץ. קבצים מוגנים בסיסמה צריכים להיפתח קודם.', true)
  } finally {
    busy.value = false
  }
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function signedFileName(name) {
  const trimmed = String(name || 'document.pdf').replace(/\.pdf$/i, '')
  return `${trimmed}-signed.pdf`
}

function triggerDownload(bytes, name) {
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/* ---------- reset ---------- */

function resetDocument() {
  if (pdfDoc) {
    pdfDoc.destroy?.()
    pdfDoc = null
  }
  sourceBytes = null
  documentReady.value = false
  pageCount.value = 0
  pageNumber.value = 1
  placement.value = null
  fileName.value = ''
  fileBytes.value = 0
  setStatus('')
}

function reset() {
  resetDocument()
  clearSignature()
  typedText.value = ''
  if (fileInputEl.value) fileInputEl.value.value = ''
}

onBeforeUnmount(() => {
  if (pdfDoc) {
    pdfDoc.destroy?.()
    pdfDoc = null
  }
})
</script>
