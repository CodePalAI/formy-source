<template>
  <section
    id="rental-extension-appendix"
    dir="rtl"
    class="ph-no-capture scroll-mt-24 rounded-2xl border border-brand-100 bg-gradient-to-b from-brand-50/60 to-white p-5 shadow-sm sm:p-7"
    data-clarity-mask="true"
    aria-labelledby="rental-extension-appendix-heading"
  >
    <div>
      <p class="text-xs font-semibold uppercase tracking-wide text-brand-600">נוסח חינם — בלי הרשמה</p>
      <h2 id="rental-extension-appendix-heading" class="mt-1 text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
        נספח הארכת חוזה שכירות להורדה — Word ו-PDF
      </h2>
      <p class="mt-2 max-w-2xl text-sm leading-7 text-ink-600">
        מלאו את הפרטים ותקבלו נוסח נספח הארכה מלא בעברית. אפשר להוריד אותו כ<span class="font-semibold">קובץ Word לעריכה</span>,
        לשמור אותו כ-<span class="font-semibold">PDF</span>, או להעתיק את הטקסט. אפשר גם להשאיר שדות ריקים ולקבל טופס עם קווים למילוי ביד.
        הכול רץ בדפדפן שלכם — שום פרט לא נשלח לשרת.
      </p>
      <!-- A plain <a download> to a committed static file: one click, no JavaScript, and
           present in the server-rendered HTML so Google can follow it. This is the artefact
           'טופס הארכת חוזה שכירות pdf' actually asks for. -->
      <p class="mt-3">
        <a
          :href="RENTAL_EXTENSION_PDF_PATH"
          :download="RENTAL_EXTENSION_PDF_DOWNLOAD_NAME"
          type="application/pdf"
          class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-brand-300 bg-white px-4 py-2.5 text-sm font-bold text-brand-700 t-fast hover:bg-brand-50"
          @click="$emit('download-requested', 'pdf_blank')"
        >
          <UIcon name="i-lucide-file-down" class="h-5 w-5 shrink-0" aria-hidden="true" />
          הורדת טופס PDF ריק להדפסה ומילוי ביד
        </a>
      </p>
    </div>

    <div class="mt-6 grid gap-6 lg:grid-cols-2">
      <!-- ============ FORM COLUMN ============ -->
      <div class="grid gap-5">
        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-users" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            הצדדים לחוזה
          </legend>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label :class="labelClass" for="rea-landlord">שם המשכיר</label>
              <input id="rea-landlord" v-model.trim="form.landlordName" type="text" :dir="fieldDir(form.landlordName)" :class="inputClass" placeholder="שם מלא">
            </div>
            <div>
              <label :class="labelClass" for="rea-landlord-id">ת.ז. / ח.פ. המשכיר</label>
              <input id="rea-landlord-id" v-model.trim="form.landlordId" type="text" dir="ltr" inputmode="numeric" :class="inputClass" placeholder="000000000">
            </div>
            <div>
              <label :class="labelClass" for="rea-tenant">שם השוכר</label>
              <input id="rea-tenant" v-model.trim="form.tenantName" type="text" :dir="fieldDir(form.tenantName)" :class="inputClass" placeholder="שם מלא">
            </div>
            <div>
              <label :class="labelClass" for="rea-tenant-id">ת.ז. / ח.פ. השוכר</label>
              <input id="rea-tenant-id" v-model.trim="form.tenantId" type="text" dir="ltr" inputmode="numeric" :class="inputClass" placeholder="000000000">
            </div>
          </div>
        </fieldset>

        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-home" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            הנכס והחוזה המקורי
          </legend>
          <div class="mt-3 grid gap-3">
            <div>
              <label :class="labelClass" for="rea-property">כתובת הנכס</label>
              <input id="rea-property" v-model.trim="form.propertyAddress" type="text" :dir="fieldDir(form.propertyAddress)" :class="inputClass" placeholder="רחוב, מספר, עיר">
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label :class="labelClass" for="rea-original-date">תאריך חתימת החוזה המקורי</label>
                <input id="rea-original-date" v-model="form.originalContractDate" type="date" dir="ltr" :class="inputClass">
              </div>
              <div>
                <label :class="labelClass" for="rea-original-end">תום תקופת השכירות הנוכחית</label>
                <input id="rea-original-end" v-model="form.currentEndDate" type="date" dir="ltr" :class="inputClass">
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-calendar-clock" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            תקופת ההארכה ודמי השכירות
          </legend>
          <div class="mt-3 grid gap-3">
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label :class="labelClass" for="rea-start">תחילת תקופת ההארכה</label>
                <input id="rea-start" v-model="form.extensionStartDate" type="date" dir="ltr" :class="inputClass">
              </div>
              <div>
                <label :class="labelClass" for="rea-end">סיום תקופת ההארכה</label>
                <input id="rea-end" v-model="form.extensionEndDate" type="date" dir="ltr" :class="inputClass">
              </div>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label :class="labelClass" for="rea-rent">דמי שכירות חודשיים בתקופת ההארכה (₪)</label>
                <input id="rea-rent" v-model="form.monthlyRent" type="number" dir="ltr" min="0" step="1" :class="inputClass" placeholder="לדוגמה 5200">
              </div>
              <div>
                <label :class="labelClass" for="rea-payday">מועד התשלום בכל חודש</label>
                <input id="rea-payday" v-model.trim="form.paymentDay" type="text" :dir="fieldDir(form.paymentDay)" :class="inputClass" placeholder="לדוגמה ה-1 בכל חודש">
              </div>
            </div>
            <div>
              <span :class="labelClass">מנגנון עדכון דמי השכירות</span>
              <div class="flex flex-wrap gap-2" role="group" aria-label="מנגנון עדכון דמי השכירות">
                <button
                  v-for="option in RENT_UPDATE_OPTIONS"
                  :key="option.id"
                  type="button"
                  :aria-pressed="form.rentUpdate === option.id"
                  :class="chipClass(form.rentUpdate === option.id)"
                  @click="form.rentUpdate = option.id"
                >
                  {{ option.label }}
                </button>
              </div>
              <input
                v-if="form.rentUpdate === 'index'"
                v-model.trim="form.indexName"
                type="text"
                :dir="fieldDir(form.indexName)"
                :class="[inputClass, 'mt-2']"
                placeholder="שם המדד, לדוגמה מדד המחירים לצרכן הידוע במועד החתימה"
              >
            </div>
          </div>
        </fieldset>

        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-shield-check" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            בטוחות וסעיפים נוספים
          </legend>
          <div class="mt-3 grid gap-3">
            <div>
              <span :class="labelClass">הבטוחות בתקופת ההארכה</span>
              <div class="flex flex-wrap gap-2" role="group" aria-label="הבטוחות בתקופת ההארכה">
                <button
                  v-for="option in SECURITY_OPTIONS"
                  :key="option.id"
                  type="button"
                  :aria-pressed="form.securities === option.id"
                  :class="chipClass(form.securities === option.id)"
                  @click="form.securities = option.id"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>
            <label class="flex items-start gap-2.5 text-sm leading-6 text-ink-700">
              <input v-model="form.includeGuarantor" type="checkbox" class="mt-1 h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400">
              <span>להוסיף שורת חתימה לערב</span>
            </label>
            <label class="flex items-start gap-2.5 text-sm leading-6 text-ink-700">
              <input v-model="form.includeOption" type="checkbox" class="mt-1 h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400">
              <span>להוסיף סעיף אופציית הארכה נוספת והודעה מוקדמת</span>
            </label>
            <div v-if="form.includeOption">
              <label :class="labelClass" for="rea-notice">הודעה מוקדמת למימוש האופציה (בימים)</label>
              <input id="rea-notice" v-model="form.noticeDays" type="number" dir="ltr" min="0" step="1" :class="inputClass" placeholder="60">
            </div>
            <div>
              <label :class="labelClass" for="rea-notes">תנאים מיוחדים (אופציונלי)</label>
              <textarea id="rea-notes" v-model.trim="form.extraTerms" :dir="fieldDir(form.extraTerms)" rows="3" :class="inputClass" placeholder="לדוגמה: המשכיר יבצע תיקון רטיבות בחדר השינה עד ליום ___" />
            </div>
            <div>
              <label :class="labelClass" for="rea-signdate">תאריך החתימה על הנספח</label>
              <input id="rea-signdate" v-model="form.signDate" type="date" dir="ltr" :class="inputClass">
            </div>
          </div>
        </fieldset>
      </div>

      <!-- ============ PREVIEW COLUMN ============ -->
      <div class="lg:sticky lg:top-24 lg:self-start">
        <p id="rental-extension-preview-label" class="mb-2 text-sm font-semibold text-ink-900">תצוגה מקדימה של הנספח</p>
        <div
          class="max-h-[30rem] overflow-y-auto rounded-xl border border-ink-200 bg-white p-5 text-sm leading-7 text-ink-800 shadow-inner sm:p-6"
          tabindex="0"
          role="group"
          aria-labelledby="rental-extension-preview-label"
        >
          <h3 class="text-center text-base font-bold text-ink-950">{{ DOC_TITLE }}</h3>
          <p class="mt-4 whitespace-pre-line">{{ previewBody }}</p>
          <div class="mt-6 grid grid-cols-2 gap-5 text-xs text-ink-500">
            <div v-for="signer in signers" :key="signer">
              <div class="h-8 border-b border-ink-300" />
              <p class="mt-1">{{ signer }}</p>
            </div>
          </div>
        </div>

        <!-- Actions -->
        <div class="mt-4 grid gap-2 sm:grid-cols-2">
          <p v-if="actionError" role="alert" class="text-sm text-red-700 sm:col-span-2">{{ actionError }}</p>
          <button
            type="button"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-5 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            @click="downloadWord"
          >
            <UIcon name="i-lucide-file-text" class="h-5 w-5" aria-hidden="true" />
            הורדה כ-Word
          </button>
          <button
            type="button"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-brand-200 bg-white px-5 py-3 text-base font-bold text-brand-700 t-fast hover:bg-brand-50"
            @click="printAppendix"
          >
            <UIcon name="i-lucide-printer" class="h-5 w-5" aria-hidden="true" />
            שמירה כ-PDF / הדפסה
          </button>
          <button
            type="button"
            class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-medium text-ink-700 t-fast hover:border-brand-300 hover:bg-brand-50/60 sm:col-span-2"
            @click="copyText"
          >
            <UIcon :name="copied ? 'i-lucide-check' : 'i-lucide-copy'" class="h-4 w-4" :class="copied ? 'text-emerald-600' : ''" aria-hidden="true" />
            {{ copied ? 'הנוסח הועתק' : 'העתקת הנוסח כטקסט' }}
          </button>
          <span class="sr-only" aria-live="polite">{{ copyAnnouncement }}</span>
          <a
            :href="RENTAL_EXTENSION_PDF_PATH"
            :download="RENTAL_EXTENSION_PDF_DOWNLOAD_NAME"
            type="application/pdf"
            class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-medium text-ink-700 t-fast hover:border-brand-300 hover:bg-brand-50/60 sm:col-span-2"
            @click="$emit('download-requested', 'pdf_blank')"
          >
            <UIcon name="i-lucide-file-down" class="h-4 w-4 shrink-0" aria-hidden="true" />
            הורדת טופס PDF ריק (בלי למלא כלום)
          </a>
          <p class="text-center text-[11px] leading-5 text-ink-500 sm:col-span-2">
            קובץ ה-Word נפתח לעריכה ב-Word, ב-Google Docs וב-LibreOffice. &rdquo;שמירה כ-PDF&rdquo; פותחת את חלון ההדפסה עם הנוסח שמילאתם —
            בחרו &rdquo;שמירה כ-PDF&rdquo; כיעד. את הטופס הריק אפשר להוריד ישירות כקובץ PDF בקישור שלמעלה.
            הנוסח כללי ואינו מהווה ייעוץ משפטי.
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
// Unlike the other blog tools this component is NOT wrapped in <ClientOnly> by
// pages/blog/[slug].vue: the page's search intent is "give me the נספח file", so the
// offer and the generated נוסח have to exist in the crawled HTML. Keep the initial
// render deterministic — no browser API, Date or locale lookup outside event handlers —
// or SSR and hydration will diverge.
//
// The נוסח itself lives in data/seo/rental-extension-appendix.js because the committed
// static PDF (public/files/rental-extension-appendix.pdf) is rendered from the same
// text — a legal document must not exist twice.
import {
  DOC_TITLE,
  RENT_UPDATE_OPTIONS,
  SECURITY_OPTIONS,
  RENTAL_EXTENSION_PDF_PATH,
  RENTAL_EXTENSION_PDF_DOWNLOAD_NAME,
  emptyForm,
  buildSigners,
  buildPreviewBody,
  buildPlainText,
  buildDocHtml,
} from '~/data/seo/rental-extension-appendix.js'
import { printLocalDocument } from '~/lib/browser/print-document.js'
import { fieldDir } from '~/lib/bidi.js'

const emit = defineEmits(['result-ready', 'download-requested', 'print-requested', 'action-failed'])
const actionError = ref('')
let stopPrint = null

function actionFailed(reason) {
  actionError.value = 'הפעולה לא הושלמה בדפדפן. הפרטים לא נמחקו. נסו שוב, או השתמשו באפשרות הורדה אחרת.'
  emit('action-failed', reason)
}

const labelClass = 'mb-1 block text-sm font-medium text-ink-700'
const inputClass = 'w-full rounded-lg border border-ink-200 bg-white px-3.5 py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100'

const chipClass = (active) => [
  'inline-flex min-h-10 items-center rounded-lg border px-3 py-2 text-sm font-medium t-fast',
  active ? 'border-brand-400 bg-brand-gradient-strong text-white' : 'border-ink-200 bg-white text-ink-700 hover:border-brand-300 hover:bg-brand-50/60',
]

const form = reactive(emptyForm())

const signers = computed(() => buildSigners(form))
const previewBody = computed(() => buildPreviewBody(form))
const plainText = computed(() => buildPlainText(form))

const saveBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.className = 'ph-no-capture'
  link.setAttribute('data-clarity-mask', 'true')
  try {
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
}

// Word opens an HTML payload served as application/msword as a fully editable
// .doc, so the file searchers ask for ships without pulling a docx builder into
// the client bundle.
const downloadWord = () => {
  actionError.value = ''
  try {
    const blob = new Blob(['\uFEFF', buildDocHtml(form, { mode: 'word' })], { type: 'application/msword;charset=utf-8' })
    emit('result-ready', 'word')
    saveBlob(blob, 'נספח-הארכת-חוזה-שכירות.doc')
    emit('download-requested', 'word')
  } catch {
    actionFailed('download_unavailable')
  }
}

const printAppendix = () => {
  actionError.value = ''
  stopPrint?.()
  const html = buildDocHtml(form, { mode: 'print' }).replace('window.focus();window.print();', '')
  stopPrint = printLocalDocument(html, {
    onReady: () => emit('result-ready', 'print'),
    onRequested: () => emit('print-requested'),
    onError: actionFailed,
  })
}

const copied = ref(false)
const copyAnnouncement = ref('')
let copyTimer = null
let announceTimer = null
const copyText = () => {
  actionError.value = ''
  // The live region empties now and fills 150 ms later, in a later task, so
  // a second copy before the reset is announced again. If both changes fell
  // in one task, as they can after execCommand, a screen reader would see
  // no change.
  if (copyTimer) clearTimeout(copyTimer)
  if (announceTimer) clearTimeout(announceTimer)
  copyAnnouncement.value = ''
  const done = () => {
    if (copyTimer) clearTimeout(copyTimer)
    if (announceTimer) clearTimeout(announceTimer)
    copied.value = true
    announceTimer = setTimeout(() => { copyAnnouncement.value = 'הנוסח הועתק' }, 150)
    copyTimer = setTimeout(() => {
      copied.value = false
      copyAnnouncement.value = ''
    }, 2400)
  }
  // A failed copy doesn't leave "הנוסח הועתק" on the button.
  const failed = () => {
    copied.value = false
    actionFailed('clipboard_unavailable')
  }
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(plainText.value).then(done).catch(failed)
    return
  }
  const area = document.createElement('textarea')
  area.value = plainText.value
  area.style.cssText = 'position:fixed;top:-1000px;left:-1000px;'
  document.body.appendChild(area)
  area.select()
  try {
    if (document.execCommand('copy')) done()
    else failed()
  } catch {
    failed()
  }
  area.remove()
}

onBeforeUnmount(() => {
  stopPrint?.()
  if (copyTimer) clearTimeout(copyTimer)
  if (announceTimer) clearTimeout(announceTimer)
})
</script>
