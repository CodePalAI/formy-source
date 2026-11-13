<template>
  <section
    id="signature-maker"
    dir="rtl"
    class="ph-no-capture scroll-mt-24 rounded-2xl border border-brand-100 bg-gradient-to-b from-brand-50/60 to-white p-5 shadow-sm sm:p-7"
    data-clarity-mask="true"
    aria-labelledby="signature-maker-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-xs font-semibold uppercase tracking-wide text-brand-600">מחולל חתימה חינם</p>
        <h2 id="signature-maker-heading" class="mt-1 text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
          יצירת חתימה דיגיטלית — צרו עכשיו והורידו כ-PNG שקוף
        </h2>
        <p class="mt-2 max-w-2xl text-sm leading-7 text-ink-600">
          ציירו את החתימה במסך או הקלידו את השם, בחרו צבע ועובי, והורידו קובץ PNG עם רקע שקוף — מוכן להדבקה ב-Word, ב-PDF או בכל מסמך. הכול רץ בדפדפן שלכם; שום חתימה לא נשלחת לשרת.
        </p>
      </div>
    </div>

    <!-- Mode tabs -->
    <div class="mt-5 inline-flex rounded-full border border-ink-200 bg-white p-1" role="tablist" aria-label="שיטת יצירת חתימה">
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'draw'"
        :class="tabClass('draw')"
        @click="setMode('draw')"
      >
        <span class="iconify i-lucide:pen-tool h-4 w-4" aria-hidden="true" />
        ציור
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'type'"
        :class="tabClass('type')"
        @click="setMode('type')"
      >
        <span class="iconify i-lucide:type h-4 w-4" aria-hidden="true" />
        הקלדה
      </button>
    </div>

    <!-- Type controls -->
    <div v-if="mode === 'type'" class="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
      <label class="block">
        <span class="sr-only">הקלידו את שמכם לחתימה</span>
        <input
          v-model="typedText"
          type="text"
          :dir="fieldDir(typedText)"
          inputmode="text"
          maxlength="40"
          placeholder="הקלידו את השם שלכם"
          class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          @input="renderTyped"
        >
      </label>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-for="font in fontStyles"
          :key="font.id"
          type="button"
          :aria-pressed="typedFont === font.id"
          :class="['rounded-lg border px-3 py-2 text-sm t-fast', typedFont === font.id ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-ink-200 bg-white text-ink-700 hover:border-brand-200']"
          :style="{ fontFamily: font.family }"
          @click="selectFont(font.id)"
        >
          {{ font.label }}
        </button>
      </div>
    </div>

    <!-- Canvas -->
    <div class="mt-4">
      <div
        class="relative overflow-hidden rounded-xl border-2 border-dashed border-ink-200 bg-[length:18px_18px] bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%,#f1f5f9),linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%,#f1f5f9)] bg-[position:0_0,9px_9px]"
      >
        <canvas
          ref="canvasEl"
          class="block h-[180px] w-full touch-none sm:h-[220px]"
          :class="mode === 'draw' ? 'cursor-crosshair' : 'cursor-default'"
          role="img"
          aria-label="אזור יצירת החתימה"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
          @lostpointercapture="onPointerUp"
          @pointerleave="onPointerUp"
        />
        <p
          v-if="!hasContent"
          class="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-ink-500"
        >
          {{ mode === 'draw' ? 'ציירו כאן את החתימה — באצבע, בעט או בעכבר' : 'הקלידו את השם למעלה כדי לראות תצוגה מקדימה' }}
        </p>
      </div>
    </div>

    <p v-if="canvasError" role="alert" class="mt-3 text-sm text-red-700">
      {{ canvasError }}
    </p>

    <!-- Color + thickness controls -->
    <div class="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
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
      <div v-if="mode === 'draw'" class="flex items-center gap-2">
        <label for="pen-size" class="text-sm font-medium text-ink-700">עובי:</label>
        <input
          id="pen-size"
          v-model.number="penSize"
          type="range"
          min="1.5"
          max="6"
          step="0.5"
          class="accent-brand-500"
        >
      </div>
    </div>

    <!-- Actions -->
    <div class="mt-5 flex flex-wrap items-center gap-3">
      <button
        type="button"
        :disabled="!hasContent"
        class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-5 py-2.5 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
        @click="download(true)"
      >
        <span class="iconify i-lucide:download h-4 w-4" aria-hidden="true" />
        הורדה כ-PNG שקוף
      </button>
      <button
        type="button"
        :disabled="!hasContent"
        class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-ink-200 bg-white px-5 py-2.5 text-sm font-semibold text-ink-800 t-fast hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-40"
        @click="download(false)"
      >
        <span class="iconify i-lucide:image h-4 w-4" aria-hidden="true" />
        PNG עם רקע לבן
      </button>
      <button
        type="button"
        :disabled="!hasContent"
        class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-ink-200 bg-white px-5 py-2.5 text-sm font-semibold text-ink-700 t-fast hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-40"
        @click="clear"
      >
        <span class="iconify i-lucide:eraser h-4 w-4" aria-hidden="true" />
        ניקוי
      </button>
    </div>

    <!-- Down-funnel note -->
    <slot name="next-step">
      <p class="mt-5 rounded-xl bg-surface-sunken/70 p-4 text-sm leading-7 text-ink-600">
        <span class="iconify i-lucide:info ms-0 me-1 inline-block h-4 w-4 align-text-bottom text-brand-600" aria-hidden="true" />
        צריכים לאסוף חתימות מאנשים אחרים — לקוחות, עובדים או הורים? במקום שכל אחד ייצור קובץ וישלח,
        <NuxtLink to="/features/digital-signature" class="font-semibold text-brand-600 underline decoration-brand-300 underline-offset-2 hover:text-brand-700">הוסיפו שדה חתימה לטופס</NuxtLink>
        — כל חותם חותם בעצמו, ואפשר להפיק PDF מההגשה. תמונת החתימה שלכם אינה אישור של אדם אחר.
      </p>
    </slot>
  </section>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const emit = defineEmits(['export-requested', 'result-ready', 'action-failed'])
const canvasEl = ref(null)
const mode = ref('draw')
const penColor = ref('#1f2937')
const penSize = ref(3)
const typedText = ref('')
const typedFont = ref('cursive')
const hasContent = ref(false)
const canvasError = ref('')

let ctx = null
let dpr = 1
let drawing = false
let lastX = 0
let lastY = 0
let savedDrawing = null

const penColors = [
  { label: 'שחור', value: '#1f2937' },
  { label: 'כחול', value: '#1d4ed8' },
  { label: 'אדום', value: '#b91c1c' },
]

const fontStyles = [
  { id: 'cursive', label: 'רהוט', family: '"Segoe Script", "Bradley Hand", cursive' },
  { id: 'classic', label: 'קלאסי', family: 'Georgia, "Times New Roman", serif' },
  { id: 'bold', label: 'נמרץ', family: '"Rubik", system-ui, sans-serif' },
]

const tabClass = (value) => [
  'inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold t-fast',
  mode.value === value ? 'bg-brand-gradient-strong text-white shadow-sm' : 'text-ink-600 hover:text-ink-900',
]

function setupCanvas() {
  const canvas = canvasEl.value
  if (!canvas) return null
  canvasError.value = ''
  const rect = canvas.getBoundingClientRect()
  const nextDpr = Math.min(window.devicePixelRatio || 1, 3)
  const width = Math.round(rect.width * nextDpr)
  const height = Math.round(rect.height * nextDpr)
  // Even assigning the same dimensions erases a canvas. Mobile viewport-height
  // changes must not destroy a drawing when the pad itself has not changed.
  if (ctx && canvas.width === width && canvas.height === height && dpr === nextDpr) return false

  // Resizing resets context state, not the context object. Acquire it before
  // changing dimensions, and keep a valid existing reference.
  const nextCtx = ctx || canvas.getContext('2d')
  if (!nextCtx) {
    canvasError.value = 'הדפדפן לא הצליח להכין את אזור החתימה. נסו שוב לצייר או להקליד.'
    drawing = false
    return null
  }
  if (ctx && mode.value === 'draw' && hasContent.value && !savedDrawing) {
    const snapshot = document.createElement('canvas')
    const snapshotCtx = snapshot.getContext('2d')
    if (!snapshotCtx) {
      canvasError.value = 'לא ניתן להתאים את אזור החתימה כרגע. החתימה הקיימת לא נמחקה. נסו לצייר שוב, או להוריד אותה לפני רענון הדף.'
      drawing = false
      return null
    }
    snapshot.width = canvas.width
    snapshot.height = canvas.height
    snapshotCtx.drawImage(canvas, 0, 0)
    savedDrawing = snapshot
  }
  drawing = false
  dpr = nextDpr
  canvas.width = width
  canvas.height = height
  ctx = nextCtx
  if (savedDrawing && mode.value === 'draw') {
    // Reuse the original snapshot until the next edit, avoiding cumulative
    // resampling on repeated rotations. Fit both axes without cropping.
    const scale = Math.min(width / savedDrawing.width, height / savedDrawing.height)
    const drawWidth = savedDrawing.width * scale
    const drawHeight = savedDrawing.height * scale
    ctx.drawImage(savedDrawing, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight)
  }
  ctx.scale(dpr, dpr)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  return true
}

function clearCanvas() {
  const canvas = canvasEl.value
  if (!canvas || !ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
}

function pointerPos(event) {
  const rect = canvasEl.value.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function onPointerDown(event) {
  if (mode.value !== 'draw') return
  event.preventDefault()
  // A new stroke may arrive before the debounced resize callback.
  if (setupCanvas() === null) return
  savedDrawing = null
  drawing = true
  const { x, y } = pointerPos(event)
  lastX = x
  lastY = y
  // dot for a tap
  ctx.beginPath()
  ctx.fillStyle = penColor.value
  ctx.arc(x, y, penSize.value / 2, 0, Math.PI * 2)
  ctx.fill()
  hasContent.value = true
  try {
    canvasEl.value.setPointerCapture(event.pointerId)
  } catch {
    /* ignore */
  }
}

function onPointerMove(event) {
  if (!drawing || mode.value !== 'draw' || !ctx) return
  event.preventDefault()
  const { x, y } = pointerPos(event)
  ctx.beginPath()
  ctx.strokeStyle = penColor.value
  ctx.lineWidth = penSize.value
  ctx.moveTo(lastX, lastY)
  ctx.lineTo(x, y)
  ctx.stroke()
  lastX = x
  lastY = y
}

function onPointerUp() {
  drawing = false
}

function renderTyped() {
  if (mode.value !== 'type') return
  if (!ctx && setupCanvas() === null) return
  const canvas = canvasEl.value
  const width = canvas.width / dpr
  const height = canvas.height / dpr
  clearCanvas()
  const text = typedText.value.trim()
  hasContent.value = text.length > 0
  if (!text) return
  const family = fontStyles.find((f) => f.id === typedFont.value)?.family || 'cursive'
  // shrink font until it fits the canvas width
  let size = 64
  ctx.fillStyle = penColor.value
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  do {
    ctx.font = `${typedFont.value === 'bold' ? '600 ' : ''}${size}px ${family}`
    size -= 2
  } while (ctx.measureText(text).width > width - 32 && size > 14)
  ctx.fillText(text, width / 2, height / 2)
}

function setMode(next) {
  if (mode.value === next) return
  mode.value = next
  clear()
}

function selectFont(id) {
  typedFont.value = id
  renderTyped()
}

function selectColor(value) {
  penColor.value = value
  if (mode.value === 'type') renderTyped()
}

function clear() {
  drawing = false
  savedDrawing = null
  clearCanvas()
  hasContent.value = false
}

// Crop to the signature's bounding box so the exported PNG has no wasted margins.
function cropExport(whiteBackground) {
  const canvas = canvasEl.value
  const { width, height } = canvas
  const image = ctx.getImageData(0, 0, width, height)
  const data = image.data
  let minX = width
  let minY = height
  let maxX = 0
  let maxY = 0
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
  const pad = Math.round(10 * dpr)
  minX = Math.max(0, minX - pad)
  minY = Math.max(0, minY - pad)
  maxX = Math.min(width, maxX + pad)
  maxY = Math.min(height, maxY + pad)
  const cropW = maxX - minX
  const cropH = maxY - minY
  const out = document.createElement('canvas')
  out.width = cropW
  out.height = cropH
  const outCtx = out.getContext('2d')
  if (!outCtx) {
    canvasError.value = 'הדפדפן לא הצליח ליצור קובץ להורדה. החתימה לא נמחקה. נסו להוריד שוב.'
    return null
  }
  if (whiteBackground) {
    outCtx.fillStyle = '#ffffff'
    outCtx.fillRect(0, 0, cropW, cropH)
  }
  outCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH)
  return out
}

function download(transparent) {
  if (!hasContent.value || !ctx) return
  canvasError.value = ''
  const link = document.createElement('a')
  link.download = transparent ? 'signature-transparent.png' : 'signature-white.png'
  // Keep private image URLs out of document-level click recorders; masks alone
  // do not exclude anchor hrefs from every recorder's click payload.
  link.className = 'ph-no-capture'
  link.setAttribute('data-clarity-mask', 'true')
  try {
    const out = cropExport(!transparent)
    if (!out) {
      if (!canvasError.value) canvasError.value = 'לא נמצא ציור להורדה. נסו לצייר או להקליד שוב.'
      emit('action-failed', 'result_unavailable')
      return
    }
    link.href = out.toDataURL('image/png')
    emit('result-ready')
    link.click()
  } catch {
    canvasError.value = 'הדפדפן לא הצליח להתחיל את ההורדה. החתימה לא נמחקה. נסו להוריד שוב.'
    emit('action-failed', 'download_unavailable')
    return
  } finally {
    link.removeAttribute('href')
  }
  emit('export-requested')
}

let resizeTimer = null
function onResize() {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    if (setupCanvas() && mode.value === 'type' && hasContent.value) renderTyped()
  }, 200)
}

onMounted(() => {
  setupCanvas()
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  clearTimeout(resizeTimer)
  savedDrawing = null
})
</script>
