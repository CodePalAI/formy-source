<template>
  <section
    id="stamp-maker"
    dir="rtl"
    class="scroll-mt-24 rounded-2xl border border-brand-100 bg-gradient-to-b from-brand-50/60 to-white p-5 shadow-sm sm:p-7"
    aria-labelledby="stamp-maker-heading"
  >
    <div>
      <p class="text-xs font-semibold uppercase tracking-wide text-brand-600">מחולל חותמת חינם</p>
      <h2 id="stamp-maker-heading" class="mt-1 text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
        יצירת חותמת דיגיטלית — עצבו חותמת חברה והורידו PNG שקוף
      </h2>
      <p class="mt-2 max-w-2xl text-sm leading-7 text-ink-600">
        בחרו סוג חותמת, מלאו את שם העסק ואת מספר העוסק או הח.פ, בחרו צבע וצורה — והורידו קובץ PNG עם רקע שקוף, מוכן להטבעה על חשבונית, הצעת מחיר או כל מסמך. הכול רץ בדפדפן שלכם; שום פרט לא נשלח לשרת.
      </p>
    </div>

    <!-- Preset templates -->
    <div class="mt-5">
      <span class="block text-sm font-medium text-ink-700">תבנית מהירה</span>
      <div class="mt-2 flex flex-wrap gap-2" role="group" aria-label="תבניות חותמת">
        <button
          v-for="preset in presets"
          :key="preset.id"
          type="button"
          :aria-pressed="activePreset === preset.id"
          :class="['rounded-lg border px-3 py-2 text-sm t-fast', activePreset === preset.id ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-ink-200 bg-white text-ink-700 hover:border-brand-200']"
          @click="applyPreset(preset.id)"
        >
          {{ preset.label }}
        </button>
      </div>
    </div>

    <!-- Shape tabs -->
    <div class="mt-5 inline-flex rounded-full border border-ink-200 bg-white p-1" role="tablist" aria-label="צורת החותמת">
      <button
        type="button"
        role="tab"
        :aria-selected="shape === 'round'"
        :class="tabClass('round')"
        @click="setShape('round')"
      >
        <span class="iconify i-lucide:circle h-4 w-4" aria-hidden="true" />
        עגולה
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="shape === 'rect'"
        :class="tabClass('rect')"
        @click="setShape('rect')"
      >
        <span class="iconify i-lucide:rectangle-horizontal h-4 w-4" aria-hidden="true" />
        מלבנית
      </button>
    </div>

    <!-- Text fields -->
    <div class="mt-4 grid gap-3">
      <template v-if="shape === 'round'">
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-700">טקסט עליון (שם העסק / החברה)</span>
          <input
            v-model="topText"
            type="text"
            :dir="fieldDir(topText)"
            maxlength="36"
            placeholder="לדוגמה: שם החברה בע״מ"
            class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          >
        </label>
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-700">טקסט מרכזי (מספר עוסק / ח.פ / לוגו טקסטואלי)</span>
          <input
            v-model="centerText"
            type="text"
            :dir="fieldDir(centerText)"
            maxlength="22"
            placeholder="לדוגמה: ח.פ. 515123456"
            class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          >
        </label>
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-700">טקסט תחתון (כתובת / טלפון)</span>
          <input
            v-model="bottomText"
            type="text"
            :dir="fieldDir(bottomText)"
            maxlength="42"
            placeholder="לדוגמה: רחוב הרצל 1, תל אביב"
            class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          >
        </label>
      </template>
      <template v-else>
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-700">שורה 1</span>
          <input
            v-model="line1"
            type="text"
            :dir="fieldDir(line1)"
            maxlength="30"
            placeholder="לדוגמה: שם העסק"
            class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          >
        </label>
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-700">שורה 2</span>
          <input
            v-model="line2"
            type="text"
            :dir="fieldDir(line2)"
            maxlength="30"
            placeholder="לדוגמה: עוסק מורשה 312345678"
            class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          >
        </label>
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-700">שורה 3</span>
          <input
            v-model="line3"
            type="text"
            :dir="fieldDir(line3)"
            maxlength="30"
            placeholder="לדוגמה: רחוב הרצל 1, תל אביב"
            class="w-full rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          >
        </label>
      </template>
    </div>

    <!-- Canvas preview -->
    <div class="mt-5">
      <div
        class="relative overflow-hidden rounded-xl border-2 border-dashed border-ink-200 bg-[length:18px_18px] bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%,#f1f5f9),linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%,#f1f5f9)] bg-[position:0_0,9px_9px] p-3"
      >
        <canvas
          ref="canvasEl"
          class="mx-auto block h-[300px] w-full max-w-[340px]"
          role="img"
          aria-label="תצוגה מקדימה של החותמת"
        />
        <p
          v-if="!hasContent"
          class="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-ink-500"
        >
          מלאו את פרטי החותמת כדי לראות תצוגה מקדימה
        </p>
      </div>
    </div>

    <!-- Color + border controls -->
    <div class="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <div class="flex items-center gap-2">
        <span class="text-sm font-medium text-ink-700">צבע:</span>
        <button
          v-for="swatch in stampColors"
          :key="swatch.value"
          type="button"
          :aria-label="`צבע ${swatch.label}`"
          :aria-pressed="color === swatch.value"
          :class="['h-7 w-7 rounded-full border-2 t-fast', color === swatch.value ? 'border-brand-500 ring-2 ring-brand-100' : 'border-ink-200']"
          :style="{ backgroundColor: swatch.value }"
          @click="color = swatch.value"
        />
      </div>
      <label class="flex cursor-pointer items-center gap-2 text-sm font-medium text-ink-700">
        <input v-model="doubleBorder" type="checkbox" class="h-4 w-4 rounded border-ink-300 accent-brand-500">
        מסגרת כפולה
      </label>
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
        class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-ink-200 bg-white px-5 py-2.5 text-sm font-semibold text-ink-700 t-fast hover:bg-ink-50"
        @click="reset"
      >
        <span class="iconify i-lucide:rotate-ccw h-4 w-4" aria-hidden="true" />
        איפוס
      </button>
    </div>

    <!-- What the image is and isn't, and where to go next -->
    <p class="mt-5 rounded-xl bg-surface-sunken/70 p-4 text-sm leading-7 text-ink-600">
      <span class="iconify i-lucide:info ms-0 me-1 inline-block h-4 w-4 align-text-bottom text-brand-600" aria-hidden="true" />
      ההורדה חינמית ולא דורשת חשבון. תמונת חותמת אינה חותם אלקטרוני, אינה מאמתת זהות או הרשאה לפעול בשם העסק ואינה מבטיחה תוקף משפטי; מה נדרש למסמך מסוים בודקים מול מי שמקבל אותו.
      אם צריך גם לחתום על הקובץ, ראו
      <NuxtLink to="/blog/how-to-sign-a-pdf" class="font-semibold text-brand-600 underline decoration-brand-300 underline-offset-2 hover:text-brand-700">איך חותמים על PDF</NuxtLink>.
    </p>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const STAMP_FONT = '"Rubik", "Heebo", system-ui, sans-serif'

// Israeli-specific stamp templates — the differentiator versus generic foreign makers.
// Declared before the refs so the default preset can seed the initial state: this
// component is rendered without <ClientOnly>, so the first render has to be both
// deterministic AND already carry the real Hebrew stamp copy a crawler should see.
const presets = [
  {
    id: 'company',
    label: 'חברה בע״מ',
    shape: 'round',
    color: '#1d4ed8',
    doubleBorder: true,
    top: 'שם החברה בע״מ',
    center: 'ח.פ. 515123456',
    bottom: 'רחוב הרצל 1, תל אביב',
  },
  {
    id: 'osek-morshe',
    label: 'עוסק מורשה',
    shape: 'round',
    color: '#1d4ed8',
    doubleBorder: true,
    top: 'שם העסק',
    center: 'עוסק מורשה 312345678',
    bottom: 'טלפון 03-1234567',
  },
  {
    id: 'osek-patur',
    label: 'עוסק פטור',
    shape: 'rect',
    color: '#111827',
    doubleBorder: false,
    l1: 'שם העסק',
    l2: 'עוסק פטור',
    l3: 'ת.ז. 012345678',
  },
  {
    id: 'professional',
    label: 'רו״ח / עו״ד',
    shape: 'round',
    color: '#1d4ed8',
    doubleBorder: true,
    top: 'רו״ח שם מלא',
    center: 'רישיון 12345',
    bottom: 'משרד רואי חשבון',
  },
  {
    id: 'true-copy',
    label: 'נאמן למקור',
    shape: 'round',
    color: '#b91c1c',
    doubleBorder: true,
    top: 'נאמן למקור',
    center: 'שם החותם',
    bottom: 'תאריך __/__/____',
  },
  {
    id: 'received',
    label: 'התקבל / שולם',
    shape: 'rect',
    color: '#b91c1c',
    doubleBorder: true,
    l1: 'שולם',
    l2: 'תאריך __/__/____',
    l3: 'שם העסק',
  },
  {
    id: 'vaad',
    label: 'ועד בית',
    shape: 'round',
    color: '#047857',
    doubleBorder: true,
    top: 'ועד בית',
    center: 'רחוב הרצל 1',
    bottom: 'תל אביב',
  },
]

const DEFAULT_PRESET = presets[0]

const canvasEl = ref(null)
const shape = ref(DEFAULT_PRESET.shape)
const topText = ref(DEFAULT_PRESET.top)
const centerText = ref(DEFAULT_PRESET.center)
const bottomText = ref(DEFAULT_PRESET.bottom)
const line1 = ref('')
const line2 = ref('')
const line3 = ref('')
const color = ref(DEFAULT_PRESET.color)
const doubleBorder = ref(DEFAULT_PRESET.doubleBorder)
const activePreset = ref(DEFAULT_PRESET.id)

let ctx = null
let dpr = 1

const stampColors = [
  { label: 'כחול', value: '#1d4ed8' },
  { label: 'שחור', value: '#111827' },
  { label: 'אדום', value: '#b91c1c' },
  { label: 'ירוק', value: '#047857' },
]

const hasContent = computed(() => {
  if (shape.value === 'round') {
    return !!(topText.value.trim() || centerText.value.trim() || bottomText.value.trim())
  }
  return !!(line1.value.trim() || line2.value.trim() || line3.value.trim())
})

const tabClass = (value) => [
  'inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold t-fast',
  shape.value === value ? 'bg-brand-gradient-strong text-white shadow-sm' : 'text-ink-600 hover:text-ink-900',
]

function applyPreset(id) {
  const preset = presets.find((item) => item.id === id)
  if (!preset) return
  activePreset.value = id
  shape.value = preset.shape
  color.value = preset.color
  doubleBorder.value = preset.doubleBorder
  if (preset.shape === 'round') {
    topText.value = preset.top || ''
    centerText.value = preset.center || ''
    bottomText.value = preset.bottom || ''
  } else {
    line1.value = preset.l1 || ''
    line2.value = preset.l2 || ''
    line3.value = preset.l3 || ''
  }
}

function setShape(next) {
  if (shape.value === next) return
  shape.value = next
}

function reset() {
  applyPreset(activePreset.value)
}

function setupCanvas() {
  const canvas = canvasEl.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  dpr = Math.min(window.devicePixelRatio || 1, 3)
  canvas.width = Math.round(rect.width * dpr)
  canvas.height = Math.round(rect.height * dpr)
  // Null when the browser blocks canvas (privacy modes, hardened builds). This
  // component is not inside <ClientOnly>, so an unguarded throw here would land in
  // the hydration flush and take the whole page's Vue app down with it.
  ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.scale(dpr, dpr)
}

// Fit a font size so the text stays within maxWidth.
function fitFontSize(text, maxWidth, startPx, minPx) {
  let size = startPx
  do {
    ctx.font = `700 ${size}px ${STAMP_FONT}`
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 1
  } while (size > minPx)
  return Math.max(size, minPx)
}

// Draw Hebrew text along a circular arc (RTL: first character sits on the right).
function drawArcText(text, cx, cy, radius, { position, fontPx }) {
  const chars = Array.from(text)
  if (!chars.length) return
  ctx.save()
  ctx.font = `700 ${fontPx}px ${STAMP_FONT}`
  ctx.fillStyle = color.value
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const letterSpacing = fontPx * 0.08
  const widths = chars.map((char) => (ctx.measureText(char).width || fontPx * 0.5) + letterSpacing)
  const arcLength = widths.reduce((sum, width) => sum + width, 0) - letterSpacing
  const totalAngle = arcLength / radius
  if (position === 'top') {
    let angle = -Math.PI / 2 + totalAngle / 2
    for (let i = 0; i < chars.length; i += 1) {
      const advance = widths[i] / radius
      const glyphAngle = angle - advance / 2
      ctx.save()
      ctx.translate(cx + radius * Math.cos(glyphAngle), cy + radius * Math.sin(glyphAngle))
      ctx.rotate(glyphAngle + Math.PI / 2)
      ctx.fillText(chars[i], 0, 0)
      ctx.restore()
      angle -= advance
    }
  } else {
    let angle = Math.PI / 2 - totalAngle / 2
    for (let i = 0; i < chars.length; i += 1) {
      const advance = widths[i] / radius
      const glyphAngle = angle + advance / 2
      ctx.save()
      ctx.translate(cx + radius * Math.cos(glyphAngle), cy + radius * Math.sin(glyphAngle))
      ctx.rotate(glyphAngle - Math.PI / 2)
      ctx.fillText(chars[i], 0, 0)
      ctx.restore()
      angle += advance
    }
  }
  ctx.restore()
}

function drawCenterText(text, cx, cy, maxWidth, startPx) {
  const size = fitFontSize(text, maxWidth, startPx, 11)
  ctx.save()
  ctx.font = `700 ${size}px ${STAMP_FONT}`
  ctx.fillStyle = color.value
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, cx, cy)
  ctx.restore()
}

function roundRectPath(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function drawRectLines(lines, cx, cy, maxWidth, maxHeight) {
  if (!lines.length) return
  const rowHeight = maxHeight / lines.length
  let fontSize = rowHeight * 0.66
  for (const line of lines) {
    fontSize = Math.min(fontSize, fitFontSize(line, maxWidth, rowHeight * 0.66, 11))
  }
  ctx.save()
  ctx.font = `700 ${fontSize}px ${STAMP_FONT}`
  ctx.fillStyle = color.value
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const startY = cy - ((lines.length - 1) * rowHeight) / 2
  lines.forEach((line, index) => {
    ctx.fillText(line, cx, startY + index * rowHeight)
  })
  ctx.restore()
}

function drawStamp() {
  const canvas = canvasEl.value
  if (!ctx || !canvas) return
  const width = canvas.width / dpr
  const height = canvas.height / dpr
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.save()
  ctx.strokeStyle = color.value
  ctx.fillStyle = color.value
  const cx = width / 2
  const cy = height / 2

  if (shape.value === 'round') {
    const outer = Math.min(width, height) / 2 - 10
    ctx.lineWidth = Math.max(2.5, outer * 0.045)
    ctx.beginPath()
    ctx.arc(cx, cy, outer, 0, Math.PI * 2)
    ctx.stroke()
    if (doubleBorder.value) {
      ctx.lineWidth = Math.max(1.5, outer * 0.022)
      ctx.beginPath()
      ctx.arc(cx, cy, outer * 0.84, 0, Math.PI * 2)
      ctx.stroke()
    }
    const textRadius = outer * (doubleBorder.value ? 0.92 : 0.85)
    const top = topText.value.trim()
    const bottom = bottomText.value.trim()
    const center = centerText.value.trim()
    if (top) drawArcText(top, cx, cy, textRadius, { position: 'top', fontPx: outer * 0.14 })
    if (bottom) drawArcText(bottom, cx, cy, textRadius, { position: 'bottom', fontPx: outer * 0.12 })
    if (top && bottom) {
      for (const sepAngle of [0, Math.PI]) {
        ctx.beginPath()
        ctx.arc(cx + textRadius * Math.cos(sepAngle), cy + textRadius * Math.sin(sepAngle), Math.max(2, outer * 0.035), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    if (center) drawCenterText(center, cx, cy, outer * 1.3, outer * 0.22)
  } else {
    const rectWidth = Math.min(width - 24, 300)
    const rectHeight = rectWidth * 0.6
    const x = cx - rectWidth / 2
    const y = cy - rectHeight / 2
    ctx.lineWidth = Math.max(2.5, rectWidth * 0.02)
    roundRectPath(x, y, rectWidth, rectHeight, 12)
    ctx.stroke()
    if (doubleBorder.value) {
      const inset = rectWidth * 0.045
      ctx.lineWidth = Math.max(1.5, rectWidth * 0.012)
      roundRectPath(x + inset, y + inset, rectWidth - inset * 2, rectHeight - inset * 2, 9)
      ctx.stroke()
    }
    const lines = [line1.value, line2.value, line3.value].map((value) => value.trim()).filter(Boolean)
    drawRectLines(lines, cx, cy, rectWidth * 0.8, rectHeight * 0.66)
  }
  ctx.restore()
}

// Crop the export to the stamp's bounding box so the PNG has no wasted margin.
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
  const pad = Math.round(12 * dpr)
  minX = Math.max(0, minX - pad)
  minY = Math.max(0, minY - pad)
  maxX = Math.min(width, maxX + pad)
  maxY = Math.min(height, maxY + pad)
  const cropWidth = maxX - minX
  const cropHeight = maxY - minY
  const out = document.createElement('canvas')
  out.width = cropWidth
  out.height = cropHeight
  const outCtx = out.getContext('2d')
  if (whiteBackground) {
    outCtx.fillStyle = '#ffffff'
    outCtx.fillRect(0, 0, cropWidth, cropHeight)
  }
  outCtx.drawImage(canvas, minX, minY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight)
  return out
}

function download(transparent) {
  if (!hasContent.value || !ctx) return
  const out = cropExport(!transparent)
  if (!out) return
  const link = document.createElement('a')
  link.download = transparent ? 'stamp-transparent.png' : 'stamp-white.png'
  link.href = out.toDataURL('image/png')
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

let resizeTimer = null
function onResize() {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    setupCanvas()
    drawStamp()
  }, 200)
}

watch([shape, topText, centerText, bottomText, line1, line2, line3, color, doubleBorder], () => {
  drawStamp()
})

onMounted(() => {
  setupCanvas()
  drawStamp()
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  clearTimeout(resizeTimer)
})
</script>
