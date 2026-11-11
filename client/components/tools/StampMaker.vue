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

    <!-- The same kind of stamp, signed over inside a form -->
    <div
      class="mt-3 flex flex-col gap-3 rounded-xl border border-brand-100 bg-brand-50/60 p-4 sm:flex-row sm:items-center sm:justify-between"
      data-testid="stamp-maker-signing-cta"
    >
      <p class="text-sm leading-7 text-ink-700">
        <span class="font-semibold text-ink-900">צריכים שמישהו יחתום מעל החותמת שלו?</span>
        בטופס של Formy השדה "חתימה וחותמת" מבקש מהחותם להוסיף את חותמת החברה ולחתום מעליה, ממסלול Lite.
      </p>
      <NuxtLink
        to="/features/digital-signature#signature-and-stamp"
        class="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-brand-200 bg-white px-5 py-2.5 text-sm font-semibold text-brand-700 t-fast hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        חתימה וחותמת בטופס
      </NuxtLink>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import { STAMP_INKS, cropCanvas, drawStamp, inkBounds, loadStampFont } from '~/lib/stamps/stampDrawing.js'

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

const INK_LABELS = { blue: 'כחול', purple: 'סגול', black: 'שחור', red: 'אדום', green: 'ירוק' }
const stampColors = STAMP_INKS.map((ink) => ({ label: INK_LABELS[ink.id] || ink.id, value: ink.value }))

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

// The same drawing the signature field's "create a stamp" step uses, so a
// stamp made here looks exactly like one made inside a form.
const stampSpec = computed(() => (shape.value === 'round'
  ? {
      shape: 'round',
      color: color.value,
      doubleBorder: doubleBorder.value,
      top: topText.value.trim(),
      center: centerText.value.trim(),
      bottom: bottomText.value.trim(),
    }
  : {
      shape: 'rect',
      color: color.value,
      doubleBorder: doubleBorder.value,
      lines: [line1.value, line2.value, line3.value].map((value) => value.trim()).filter(Boolean),
    }))

function paint() {
  const canvas = canvasEl.value
  if (!ctx || !canvas) return
  ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr)
  drawStamp(ctx, stampSpec.value, canvas.width / dpr, canvas.height / dpr)
}

// Crop the export to the stamp's bounding box so the PNG has no wasted margin.
function cropExport(whiteBackground) {
  const canvas = canvasEl.value
  const bounds = inkBounds(canvas, { pad: Math.round(12 * dpr) })
  return bounds ? cropCanvas(canvas, bounds, { white: whiteBackground }) : null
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
    paint()
  }, 200)
}

watch(stampSpec, () => {
  paint()
})

onMounted(() => {
  setupCanvas()
  paint()
  // Draw again once the stamp's face has loaded, so the first preview is not
  // left set in a fallback font.
  loadStampFont().then(() => paint())
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  clearTimeout(resizeTimer)
})
</script>
