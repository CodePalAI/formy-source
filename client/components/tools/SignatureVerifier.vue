<template>
  <div
    dir="rtl"
    class="text-ink-800 ph-no-capture sentry-block"
    data-clarity-mask="true"
    :aria-busy="!isReady || isReading"
  >
    <!-- Keep file-derived text inside this recorder boundary, not in DOM attributes. -->
    <!-- Drop / pick zone -->
    <div
      v-if="!result"
      class="rounded-2xl border-2 border-dashed bg-white p-6 transition-colors sm:p-8"
      :class="isDragging ? 'border-brand-400 bg-brand-50/60' : 'border-brand-200'"
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="onDrop"
    >
      <div class="flex flex-col items-center text-center">
        <div class="flex h-14 w-14 items-center justify-center rounded-full bg-brand-100 text-brand-700" aria-hidden="true">
          <UIcon name="i-lucide-file-search" class="h-7 w-7" aria-hidden="true" />
        </div>
        <p class="mt-4 text-lg font-bold text-ink-950">גררו לכאן קובץ חתום לבדיקה</p>
        <p class="mt-1 max-w-md text-sm leading-6 text-ink-500">
          מחפש סימנים אפשריים לחתימה ב-PDF, בקובצי <span dir="ltr">.signed / .sgn / .p7s / .p7m</span> וב-XML, ומפנה מסמכי Office לבדיקה בתוכנה המתאימה. אין כאן אימות תקינות או זהות. הקריאה מקומית בדפדפן — שום קובץ לא נשלח לשרת.
        </p>

        <label
          class="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast focus-within:ring-2 focus-within:ring-brand-400"
          :class="isReady ? 'cursor-pointer hover:brightness-105' : 'cursor-not-allowed opacity-60'"
        >
          <UIcon name="i-lucide-upload" class="h-5 w-5" aria-hidden="true" />
          בחירת קובץ לבדיקה
          <input
            ref="fileInput"
            type="file"
            class="sr-only"
            accept=".pdf,.signed,.sgn,.p7s,.p7m,.p7b,.cms,.der,.pkcs7,.xml,.docx,.xlsx,.pptx,application/pdf"
            :disabled="!isReady"
            @change="onPick"
          >
        </label>

        <p v-if="!isReady" class="mt-3 text-sm leading-6 text-ink-600" role="status">
          טוענים את כלי הבדיקה… בחירת קובץ וגרירה יהיו זמינות בסיום הטעינה.
        </p>

        <ul class="mt-6 flex flex-wrap justify-center gap-2" aria-label="עקרונות הכלי">
          <li
            v-for="proof in trustProof"
            :key="proof"
            class="rounded-full border border-ink-100 bg-surface-sunken/60 px-3 py-1.5 text-xs font-medium text-ink-600"
          >
            {{ proof }}
          </li>
        </ul>
      </div>
    </div>

    <!-- Result card -->
    <div v-else class="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm sm:p-7" role="status" aria-live="polite">
      <!-- Verdict header -->
      <div
        class="flex items-start gap-4 rounded-xl border p-4 sm:p-5"
        :class="verdict.boxClass"
      >
        <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" :class="verdict.iconWrapClass" aria-hidden="true">
          <UIcon :name="verdict.icon" class="h-6 w-6" aria-hidden="true" />
        </span>
        <div class="min-w-0">
          <p class="text-lg font-bold" :class="verdict.titleClass">{{ verdict.title }}</p>
          <p class="mt-1 text-sm leading-6 text-ink-600">{{ verdict.subtitle }}</p>
        </div>
      </div>

      <!-- File summary -->
      <dl class="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <div class="flex items-center justify-between gap-3 border-b border-ink-50 pb-3 sm:border-0 sm:pb-0">
          <dt class="text-sm text-ink-500">קובץ</dt>
          <dd class="min-w-0 break-all text-sm font-semibold text-ink-900">{{ result.fileName }}</dd>
        </div>
        <div class="flex items-center justify-between gap-3 border-b border-ink-50 pb-3 sm:border-0 sm:pb-0">
          <dt class="text-sm text-ink-500">סוג הקובץ</dt>
          <dd class="text-sm font-semibold text-ink-900">{{ result.format.label }}</dd>
        </div>
        <div class="flex items-center justify-between gap-3 border-b border-ink-50 pb-3 sm:border-0 sm:pb-0">
          <dt class="text-sm text-ink-500">גודל</dt>
          <dd class="text-sm font-semibold text-ink-900">{{ result.fileSizeLabel }}</dd>
        </div>
        <div class="flex items-center justify-between gap-3">
          <dt class="text-sm text-ink-500">מה נצפה בסריקה</dt>
          <dd class="text-sm font-semibold text-ink-900">{{ result.signatureKindLabel }}</dd>
        </div>
      </dl>

      <!-- Extracted details -->
      <div v-if="result.details.length" class="mt-5">
        <h3 class="text-sm font-bold text-ink-700">פרטים שנמצאו בקובץ — לא אומתו</h3>
        <ul class="mt-3 divide-y divide-ink-50 rounded-lg border border-ink-100">
          <li
            v-for="detail in result.details"
            :key="detail.label"
            class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
          >
            <span class="text-ink-500">{{ detail.label }}</span>
            <span class="break-all font-medium text-ink-900" :dir="detail.dir || 'rtl'">{{ detail.value }}</span>
          </li>
        </ul>
      </div>

      <!-- Honest boundary -->
      <p class="mt-5 flex items-start gap-2 rounded-lg bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-900 ring-1 ring-amber-100">
        <UIcon name="i-lucide-info" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>אלה סימנים מתוך הקובץ או סיומתו, לא תוצאת אימות. הכלי <strong>אינו</strong> בודק שלמות מסמך, זהות חותם, אמון בתעודה או ביטולה, או חותמת זמן מהימנה. גם קובץ ששונה או אינו חתום יכול להכיל סימנים כאלה. היעדר סימן אינו מוכיח שאין חתימה.</span>
      </p>
      <p v-if="result.scanNote" class="mt-3 text-xs leading-6 text-ink-600">{{ result.scanNote }}</p>

      <!-- Next steps -->
      <div class="mt-5 rounded-xl bg-surface-sunken/60 p-4 sm:p-5">
        <h3 class="text-base font-bold text-ink-950">{{ result.guidance.title }}</h3>
        <ol class="mt-3 space-y-2">
          <li
            v-for="(step, index) in result.guidance.steps"
            :key="index"
            class="flex items-start gap-3 text-sm leading-6 text-ink-700"
          >
            <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-bold text-brand-700">{{ index + 1 }}</span>
            <span>{{ step }}</span>
          </li>
        </ol>
        <a
          v-if="result.guidance.viewer"
          :href="result.guidance.viewer.url"
          target="_blank"
          rel="noopener noreferrer nofollow"
          class="mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-brand-200 bg-white px-4 py-2 text-sm font-bold text-brand-700 t-fast hover:bg-brand-50 hover:no-underline"
        >
          <UIcon name="i-lucide-external-link" class="h-4 w-4" aria-hidden="true" />
          {{ result.guidance.viewer.label }}
        </a>
      </div>

      <div class="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-5 py-2.5 text-sm font-bold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70"
          @click="reset"
        >
          <UIcon name="i-lucide-rotate-ccw" class="h-4 w-4" aria-hidden="true" />
          בדיקת קובץ נוסף
        </button>
      </div>
    </div>

    <div v-if="isReading" class="mt-4 flex items-center gap-3 text-sm text-ink-600">
      <p role="status">קוראים את הקובץ בדפדפן…</p>
      <button
        type="button"
        data-testid="cancel-file-read"
        class="min-h-11 rounded-lg border border-ink-200 px-4 py-2 font-semibold"
        @click="reset"
      >
        ביטול הקריאה
      </button>
    </div>

    <!-- Error -->
    <p v-if="errorMessage" class="mt-4 flex items-center gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-100" role="alert">
      <UIcon name="i-lucide-triangle-alert" class="h-4 w-4 shrink-0" aria-hidden="true" />
      {{ errorMessage }}
    </p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'

const fileInput = ref(null)
const isReady = ref(false)
const isDragging = ref(false)
const result = ref(null)
const errorMessage = ref('')
const isReading = ref(false)
let readId = 0
let activeReader = null

const trustProof = [
  'רץ בדפדפן — בלי העלאה',
  'בלי הרשמה',
  'PDF · ‎.signed‎ · ‎.p7s‎ · XML',
  'סימנים בלבד — לא אימות',
]

const MAX_SCAN_BYTES = 20 * 1024 * 1024 // full-scan cap; larger files scanned head+tail
const SCAN_EDGE_BYTES = 5 * 1024 * 1024
const SIGNED_DATA_OID = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02] // 1.2.840.113549.1.7.2
// The gov.il page whose attachments include the Sign&Verify manual (read 2026-11-05).
const SIGN_VERIFY_GUIDE = { label: 'מדריך החתימה והאימות בתוכנת Sign&Verify — אתר gov.il', url: 'https://www.gov.il/he/pages/solving_install_problems' }

function onPick(event) {
  const file = event.target?.files?.[0]
  // Clear the native selection so choosing the same file can fire change again.
  event.target.value = ''
  if (file) handleFile(file)
}

function onDrop(event) {
  isDragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) handleFile(file)
}

function cancelRead() {
  readId++
  activeReader?.abort()
  activeReader = null
}

function readBytes(blob) {
  const reader = new FileReader()
  activeReader = reader
  return new Promise((resolve, reject) => {
    reader.onerror = () => reject(reader.error || new Error('File read failed'))
    reader.onabort = () => reject(new DOMException('File read cancelled', 'AbortError'))
    reader.onload = () => {
      if (!(reader.result instanceof ArrayBuffer) || reader.result.byteLength === 0) {
        reject(new DOMException('Empty or unreadable file', 'DataError'))
      } else {
        resolve(new Uint8Array(reader.result))
      }
    }
    reader.readAsArrayBuffer(blob)
  }).finally(() => {
    if (activeReader === reader) activeReader = null
    reader.onload = null
    reader.onerror = null
    reader.onabort = null
  })
}

function handleFile(file) {
  cancelRead()
  const currentRead = readId
  errorMessage.value = ''
  result.value = null
  isReading.value = true
  const partial = file.size > MAX_SCAN_BYTES
  let failureMessage = 'לא הצלחנו לקרוא את הקובץ. נסו שוב או בחרו קובץ אחר.'

  readBytes(file.slice(0, partial ? SCAN_EDGE_BYTES : file.size))
    .then((head) => {
      if (currentRead !== readId) return null
      if (partial && asciiSlice(head, 0, 8).startsWith('%PDF')) {
        return readBytes(file.slice(file.size - SCAN_EDGE_BYTES, file.size))
          .then(tail => [head, tail])
      }
      return [head]
    })
    .then((ranges) => {
      if (currentRead !== readId) return
      failureMessage = 'לא הצלחנו להשלים את קריאת מבנה הקובץ. לא התקבלה תוצאת בדיקה.'
      result.value = inspect(ranges, file)
    })
    .catch((error) => {
      if (currentRead !== readId) return
      errorMessage.value = error.name === 'DataError'
        ? 'הקובץ ריק או שלא ניתן לקרוא את תוכנו. לא בוצעה בדיקה.'
        : failureMessage
    })
    .finally(() => {
      if (currentRead === readId) isReading.value = false
    })
}

function reset() {
  cancelRead()
  result.value = null
  errorMessage.value = ''
  isReading.value = false
  if (fileInput.value) fileInput.value.value = ''
}

onMounted(() => { isReady.value = true })
onBeforeUnmount(cancelRead)

// ---- Byte helpers -------------------------------------------------------
function asciiSlice(bytes, start, len) {
  let out = ''
  const end = Math.min(start + len, bytes.length)
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i])
  return out
}

// Convert each contiguous range separately; never join across unread bytes.
function latin1(bytes) {
  let out = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))
  }
  return out
}

function findBytes(bytes, needle, limit) {
  const end = Math.min(limit ?? bytes.length, bytes.length) - needle.length
  for (let i = 0; i <= end; i++) {
    let ok = true
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) { ok = false; break }
    }
    if (ok) return true
  }
  return false
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} בייט`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// A PDF literal string may write any byte as an escape (\ddd, \n, \( and so on);
// some signing libraries escape every byte of a Hebrew name or the colon in a date.
function decodePdfLiteral(raw) {
  return raw.replace(/\\(?:([0-7]{1,3})|(\r\n|\r|\n)|([\s\S]))/g, (_, octal, newline, char) => {
    if (octal) return String.fromCharCode(parseInt(octal, 8) & 0xff)
    if (newline) return ''
    return { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[char] ?? char
  })
}

function cleanString(raw) {
  if (!raw) return ''
  raw = decodePdfLiteral(raw)
  // UTF-16BE (PDF text strings with BOM) — common for Hebrew signer names.
  if (raw.charCodeAt(0) === 0xfe && raw.charCodeAt(1) === 0xff) {
    let out = ''
    for (let i = 2; i + 1 < raw.length; i += 2) {
      out += String.fromCharCode((raw.charCodeAt(i) << 8) | raw.charCodeAt(i + 1))
    }
    raw = out
  }
  // Keep printable + Hebrew; drop control/garbled bytes.
  const filtered = raw.replace(/[^\x20-\x7E\u0590-\u05FF.,'"@()/\-_ ]/g, '').trim()
  return filtered.length >= 2 ? filtered.slice(0, 80) : ''
}

// ---- Inspectors ---------------------------------------------------------
function inspect(ranges, file) {
  const bytes = ranges[0]
  const ext = (file.name.split('.').pop() || '').toLowerCase()
  const base = {
    fileName: file.name,
    fileSizeLabel: formatSize(file.size),
    details: [],
    scanNote: file.size > MAX_SCAN_BYTES
      ? 'קריאה חלקית: בקובץ מעל 20 MiB נקראים רק 5 MiB מתחילתו לזיהוי ראשוני של הפורמט. התוכן שלא נקרא לא נבדק.'
      : null,
  }
  const head = asciiSlice(bytes, 0, 8)
  const textHead = asciiSlice(bytes, 0, 64)

  if (head.startsWith('%PDF')) return { ...base, ...inspectPdf(ranges, file.size > MAX_SCAN_BYTES) }

  if (textHead.includes('-----BEGIN PKCS7') || textHead.includes('-----BEGIN CMS')) {
    return { ...base, ...pkcs7Result('PEM') }
  }

  if (bytes[0] === 0x30 && (bytes[1] & 0x80) && findBytes(bytes, SIGNED_DATA_OID, 200)) {
    return { ...base, ...pkcs7Result('DER') }
  }

  const xmlHead = latin1(bytes.subarray(0, Math.min(bytes.length, 8192)))
  if (xmlHead.includes('http://www.w3.org/2000/09/xmldsig#')) {
    const xades = /XAdES|etsi\.org\/01903/i.test(xmlHead)
    return { ...base, ...xmlResult(xades, ext) }
  }

  // Office Open XML (docx/xlsx/pptx) is a ZIP container.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && ['docx', 'xlsx', 'pptx'].includes(ext)) {
    return { ...base, ...officeResult(ext) }
  }

  if (['signed', 'sgn', 'p7s', 'p7m', 'p7b', 'cms', 'pkcs7', 'der'].includes(ext)) {
    return { ...base, ...pkcs7Result('extension', ext) }
  }

  return { ...base, ...unknownResult(ext) }
}

function inspectPdf(ranges, partial) {
  const texts = ranges.map(latin1)
  const firstMatch = (pattern) => {
    for (const text of texts) {
      const match = text.match(pattern)
      if (match) return match
    }
    return null
  }
  const hasByteRange = texts.some(text => /\/ByteRange\s*\[/.test(text))
  const sigTypeCount = texts.reduce((count, text) => count + (text.match(/\/Type\s*\/Sig\b/g) || []).length, 0)
  const hasMarkers = hasByteRange || sigTypeCount > 0

  const details = []
  if (hasMarkers) {
    const byteRangeCount = texts.reduce((count, text) => count + (text.match(/\/ByteRange\s*\[/g) || []).length, 0)
    const fieldCount = Math.max(sigTypeCount, byteRangeCount, 1)
    details.push({ label: 'סמני חתימה שנמצאו (לא מספר חותמים)', value: String(fieldCount) })

    const nameMatch = firstMatch(/\/Name\s*\(((?:\\\)|[^)]){0,160})\)/)
    const signer = nameMatch ? cleanString(nameMatch[1]) : ''
    if (signer) details.push({ label: 'שם שנמצא בקובץ (לא אומת)', value: signer })

    const rawDate = (firstMatch(/\/M\s*\(((?:\\\)|[^)]){0,64})\)/) || [])[1]
    const dateMatch = rawDate ? decodePdfLiteral(rawDate).match(/^D:(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?/) : null
    if (dateMatch) {
      const [, y, mo, d, hh, mm] = dateMatch
      const time = hh ? ` ${hh}:${mm || '00'}` : ''
      details.push({ label: 'מועד שנמצא בקובץ (לא אומת)', value: `${d}/${mo}/${y}${time}`, dir: 'ltr' })
    }

    const reason = (firstMatch(/\/Reason\s*\(((?:\\\)|[^)]){0,200})\)/) || [])[1]
    const cleanReason = reason ? cleanString(reason) : ''
    if (cleanReason) details.push({ label: 'סיבה שנרשמה בקובץ', value: cleanReason })

    const location = (firstMatch(/\/Location\s*\(((?:\\\)|[^)]){0,120})\)/) || [])[1]
    const cleanLocation = location ? cleanString(location) : ''
    if (cleanLocation) details.push({ label: 'מיקום שנרשם בקובץ', value: cleanLocation })

    const subfilters = texts.flatMap(text => [...text.matchAll(/\/SubFilter\s*\/([A-Za-z0-9._]+)/g)].map(m => m[1]))
    if (subfilters.length) details.push({ label: 'סמני SubFilter (לא אישור לתקן)', value: [...new Set(subfilters)].slice(0, 8).map(value => value.slice(0, 80)).join(', '), dir: 'ltr' })
    if (subfilters.some((s) => /RFC3161/i.test(s))) details.push({ label: 'סמן זמן', value: 'סמן RFC3161 בלבד — חותמת הזמן לא אומתה' })
  }

  return {
    format: { id: 'pdf', label: 'מסמך PDF', icon: 'i-lucide:file-text' },
    signatureKindLabel: hasMarkers ? 'סמני PDF אפשריים לחתימה — לא אומתו' : 'לא נצפו סמני חתימה בסריקה',
    details,
    scanNote: partial
      ? 'סריקה חלקית: בקובץ PDF מעל 20 MiB נסרקים רק 5 MiB מתחילתו ו-5 MiB מסופו. חתימות ופרטים מחוץ לטווחים אלה עלולים לא להופיע.'
      : 'הסריקה מחפשת טקסט גולמי ב-PDF, לא מפענחת את כל מבנה המסמך ולא קושרת את הפרטים לחותם מסוים. פרטים דחוסים או מוצפנים עלולים לא להופיע.',
    verdictId: hasMarkers ? 'markers' : 'none-pdf',
    guidance: hasMarkers
      ? {
          title: 'איך מאמתים את החתימה במלואה',
          steps: [
            'פתחו את ה-PDF ב-Adobe Acrobat Reader (חינמי).',
            'לחצו על חלונית החתימות (Signature Panel) בצד המסמך.',
            'קראו את תוצאת בדיקת התוכן ואת פרטי התעודה, שרשרת האמון וביטול התעודה — לא רק את הסמל המוצג.',
            'בדקו בנפרד את מקור מועד החתימה. אזהרה או בדיקה שלא הושלמה אינן תוצאה תקינה; פנו לשולח או לספק החתימה.',
          ],
          viewer: { label: 'מדריך אימות חתימה ב-Adobe Acrobat', url: 'https://helpx.adobe.com/il_he/acrobat/desktop/e-sign-documents/manage-digital-signatures/validate-digital-sign.html' },
        }
      : {
          title: 'לא נצפו סמני חתימה בסריקת ה-PDF',
          steps: [
            'ייתכן שזהו PDF רגיל ללא חתימה קריפטוגרפית, או שהחתימה היא תמונה גרפית בלבד.',
            'אם ציפיתם לחתימה — בקשו מהשולח קובץ חתום דיגיטלית, או פתחו ב-Adobe Acrobat Reader כדי לוודא.',
            'הכלי אינו מעריך תמונת חתימה או תוקף משפטי. בקשו גם את התיעוד הנלווה אם נדרש.',
          ],
          viewer: null,
        },
  }
}

function pkcs7Result(encoding, ext) {
  const extensionOnly = encoding === 'extension'
  return {
    format: extensionOnly
      ? { id: 'extension', label: `קובץ ‎.${ext}‎ — התוכן לא זוהה`, icon: 'i-lucide:file-question' }
      : { id: 'pkcs7', label: 'סימנים אפשריים ל-PKCS#7 / CMS', icon: 'i-lucide:file-badge' },
    signatureKindLabel: extensionOnly ? 'סיומת קובץ בלבד — התוכן לא זוהה' : 'סמן מיכל אפשרי — תוכנו לא פוענח',
    details: [
      { label: 'בסיס הזיהוי', value: extensionOnly ? 'סיומת שם הקובץ בלבד' : encoding === 'PEM' ? 'כותרת PEM בלבד' : 'סמן SignedData בבייטים הראשונים' },
      { label: 'מגבלת הבדיקה', value: extensionOnly
        ? 'בתחילת הקובץ לא נמצא סימן של פורמט חתימה מוכר. סיומת כזו משמשת כמה תוכנות חתימה, ותוכן הקובץ לא נבדק כאן.'
        : 'מיכל CMS יכול להכיל תעודות ללא חתימה, או חתימה נפרדת ללא המסמך המקורי. תוכן המיכל לא נבדק כאן.' },
    ],
    verdictId: extensionOnly ? 'extension' : 'markers',
    guidance: {
      title: 'איך פותחים ומאמתים קובץ חתום מסוג זה',
      steps: [
        'בררו עם השולח באיזו מערכת נוצר הקובץ ובאיזה כלי היא תומכת לאימותו. סיומת לבדה אינה קובעת את הפורמט.',
        'אם הקובץ נוצר בתוכנת Sign&Verify של המדינה, אמתו אותו בתוכנה עצמה לפי המדריך שלה באתר gov.il. לקובץ ממערכת אחרת השתמשו בהנחיות ספק החתימה.',
        'אם זו חתימה נפרדת, נדרש גם המסמך המקורי. בלי התוכן שעליו חתמו אי אפשר להשלים את בדיקתו.',
        'בכלי המתאים בדקו את תוצאת אימות התוכן, התעודה ושרשרת האמון. קובץ שלא ניתן לפתוח או לאמת אינו תוצאה תקינה.',
      ],
      viewer: SIGN_VERIFY_GUIDE,
    },
  }
}

function xmlResult(xades, ext) {
  const signVerify = ext === 'signed'
  return {
    format: { id: 'xml', label: 'סמני XML' + (xades ? ' / XAdES' : ''), icon: 'i-lucide:file-code' },
    signatureKindLabel: 'סמן מרחב שמות XML-DSig — לא אימות חתימה',
    details: [
      { label: 'סמני פורמט', value: xades ? 'XML-DSig / XAdES' : 'XML-DSig' },
      { label: 'מגבלת הבדיקה', value: 'אזכור מרחב שמות אינו מוכיח שקיים רכיב חתימה או שהוא תקין.' },
    ],
    scanNote: 'נבדקים רק 8 KiB מתחילת הקובץ. מבנה XML, הפניות לתוכן וחתימות אינם מפוענחים או מאומתים.',
    verdictId: 'markers',
    guidance: {
      title: 'איך מאמתים חתימת XML',
      steps: [
        signVerify
          ? 'לפי המדריך באתר gov.il, תוכנת Sign&Verify של המדינה חותמת בפרופיל XmlDSig. אם הקובץ נוצר בה, אמתו אותו בתוכנה עצמה.'
          : 'חתימות XML נפוצות בדיווחים ובמסמכים ממערכות ממשלתיות ועסקיות.',
        'בקשו מהמערכת שהפיקה את הקובץ הנחיות לכלי שתומך בפורמט ובתעודות הרלוונטיות.',
        'בדקו בנפרד את התוכן שנחתם, תוצאת אימות החתימה ושרשרת האמון. אל תתייחסו לשגיאת אימות כהצלחה.',
      ],
      viewer: signVerify ? SIGN_VERIFY_GUIDE : { label: 'מידע על חתימה דיגיטלית — אתר gov.il', url: 'https://www.gov.il/he/pages/digital_signature' },
    },
  }
}

function officeResult(ext) {
  const label = ext === 'docx' ? 'מסמך Word' : ext === 'xlsx' ? 'גיליון Excel' : 'מצגת PowerPoint'
  return {
    format: { id: 'office', label, icon: 'i-lucide:file-text' },
    signatureKindLabel: 'מסמך Office — ייתכן שמכיל חתימה דיגיטלית פנימית',
    details: [
      { label: 'מבנה', value: 'מסמך Office (קובץ דחוס)' },
      { label: 'הערה', value: 'חתימה דיגיטלית ב-Office נשמרת בתוך המסמך ולא ניתן לקרוא אותה כאן בבטחה' },
    ],
    verdictId: 'office',
    guidance: {
      title: 'איך בודקים חתימה דיגיטלית במסמך Office',
      steps: [
        'פתחו את המסמך ב-Word / Excel.',
        'עברו ל: קובץ > מידע > הצגת חתימות (או סמל החתימה בשורת המצב).',
        'Office יציג מי חתם, מתי, ואם המסמך שונה מאז החתימה.',
      ],
      viewer: null,
    },
  }
}

function unknownResult(ext) {
  return {
    format: { id: 'unknown', label: ext ? `קובץ ‎.${ext}‎` : 'קובץ לא מזוהה', icon: 'i-lucide:file-question' },
    signatureKindLabel: 'פורמט לא נתמך או לא מזוהה בסריקה',
    details: [],
    verdictId: 'unknown',
    guidance: {
      title: 'הפורמט לא זוהה — לא ניתן להסיק אם הקובץ חתום',
      steps: [
        'ייתכן שזהו קובץ ללא חתימה, או חתימה בפורמט שאיננו מזהים בדפדפן.',
        'אם קיבלתם קובץ חתימה נפרד (למשל ‎.p7s‎) — צריך גם את המסמך המקורי כדי לאמת אותו.',
        'בקשו מהשולח את המסמך המקורי ואת הנחיות ספק החתימה, במקום להסתמך על שינוי סיומת הקובץ.',
      ],
      viewer: { label: 'חתימה דיגיטלית — אתר gov.il', url: 'https://www.gov.il/he/pages/digital_signature' },
    },
  }
}

// ---- Verdict presentation ----------------------------------------------
const verdict = computed(() => {
  const id = result.value?.verdictId
  if (id === 'markers') {
    return {
      title: 'נמצאו סימנים אפשריים לחתימה',
      subtitle: 'הסימנים לא אומתו ואינם מוכיחים שקיימת חתימה תקינה. המשיכו לפי סוג הקובץ.',
      icon: 'i-lucide:info',
      boxClass: 'border-brand-200 bg-brand-50/70',
      iconWrapClass: 'bg-brand-100 text-brand-700',
      titleClass: 'text-brand-900',
    }
  }
  if (id === 'extension') {
    return {
      title: 'סיומת קובץ בלבד — אין תוצאת אימות',
      subtitle: 'שם הקובץ מתאים לסיומת נפוצה של מיכל חתימה, אך התוכן לא זוהה. גם קובץ לא חתום יכול לשאת סיומת זו.',
      icon: 'i-lucide:file-question',
      boxClass: 'border-amber-200 bg-amber-50/70',
      iconWrapClass: 'bg-amber-100 text-amber-700',
      titleClass: 'text-amber-900',
    }
  }
  if (id === 'office') {
    return {
      title: 'מסמך Office — ייתכן שמכיל חתימה',
      subtitle: 'חתימה דיגיטלית במסמכי Office נשמרת בפנים. בדקו אותה ישירות ב-Word או ב-Excel.',
      icon: 'i-lucide:file-search',
      boxClass: 'border-brand-200 bg-brand-50/70',
      iconWrapClass: 'bg-brand-100 text-brand-700',
      titleClass: 'text-brand-900',
    }
  }
  return {
    title: id === 'none-pdf' ? 'לא נצפו סמני חתימה בסריקת ה-PDF' : 'פורמט לא נתמך או לא מזוהה',
    subtitle: 'אין בכך הוכחה שהקובץ אינו חתום. ראו את מגבלות הסריקה וההמלצות למטה.',
    icon: 'i-lucide:file-x',
    boxClass: 'border-ink-200 bg-surface-sunken/70',
    iconWrapClass: 'bg-ink-100 text-ink-600',
    titleClass: 'text-ink-900',
  }
})
</script>
