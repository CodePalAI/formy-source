<template>
  <div
    id="rental-guarantee-letter"
    dir="rtl"
    class="ph-no-capture scroll-mt-24 rounded-2xl border border-brand-100 bg-gradient-to-b from-brand-50/60 to-white p-5 shadow-sm sm:p-7"
    data-clarity-mask="true"
  >
    <div>
      <p class="text-xs font-semibold uppercase tracking-wide text-brand-600">נוסח חינם — בלי הרשמה</p>
      <h2 id="rental-guarantee-letter-heading" class="mt-1 text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
        כתב ערבות לשכירות להורדה — Word ו-PDF
      </h2>
      <p class="mt-2 max-w-2xl text-sm leading-7 text-ink-600">
        מלאו את פרטי הערב, הצדדים והחוזה, ותקבלו כתב ערבות מלא בעברית: על מה הערב ערב, עד איזה סכום ולאיזו תקופה.
        אפשר להוריד אותו כ<span class="font-semibold">קובץ Word לעריכה</span>, לשמור אותו כ-<span class="font-semibold">PDF</span>
        או להעתיק את הטקסט, ואפשר להשאיר שדות ריקים ולקבל טופס עם קווים למילוי ביד. יש שני ערבים? כל אחד חותם על כתב ערבות משלו.
        הכול רץ בדפדפן שלכם — שום פרט לא נשלח לשרת.
      </p>
      <!-- A plain <a download> to a committed static file: one click, no JavaScript, and
           present in the server-rendered HTML, which is the file 'כתב ערבות לשכירות'
           searchers ask for. -->
      <p class="mt-3">
        <a
          :href="RENTAL_GUARANTEE_PDF_PATH"
          :download="RENTAL_GUARANTEE_PDF_DOWNLOAD_NAME"
          type="application/pdf"
          class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-brand-300 bg-white px-4 py-2.5 text-sm font-bold text-brand-700 t-fast hover:bg-brand-50"
          @click="$emit('download-requested', 'pdf_blank')"
        >
          <UIcon name="i-lucide-file-down" class="h-5 w-5 shrink-0" aria-hidden="true" />
          הורדת כתב ערבות ריק ב-PDF להדפסה ומילוי ביד
        </a>
      </p>
    </div>

    <div class="mt-6 grid gap-6 lg:grid-cols-2">
      <!-- ============ FORM COLUMN ============ -->
      <div class="grid gap-5">
        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-user-check" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            הערב
          </legend>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label :class="labelClass" for="rgl-guarantor">שם הערב</label>
              <input id="rgl-guarantor" v-model.trim="form.guarantorName" type="text" :dir="fieldDir(form.guarantorName)" :class="inputClass" placeholder="שם מלא">
            </div>
            <div>
              <label :class="labelClass" for="rgl-guarantor-id">ת.ז. הערב</label>
              <input id="rgl-guarantor-id" v-model.trim="form.guarantorId" type="text" dir="ltr" inputmode="numeric" :class="inputClass" placeholder="000000000">
            </div>
            <div>
              <label :class="labelClass" for="rgl-guarantor-address">כתובת הערב</label>
              <input id="rgl-guarantor-address" v-model.trim="form.guarantorAddress" type="text" :dir="fieldDir(form.guarantorAddress)" :class="inputClass" placeholder="רחוב, מספר, עיר">
            </div>
            <div>
              <label :class="labelClass" for="rgl-guarantor-phone">טלפון הערב</label>
              <input id="rgl-guarantor-phone" v-model.trim="form.guarantorPhone" type="tel" dir="ltr" inputmode="tel" :class="inputClass" placeholder="050-0000000">
            </div>
          </div>
        </fieldset>

        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-users" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            המשכיר, השוכר והחוזה
          </legend>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label :class="labelClass" for="rgl-landlord">שם המשכיר</label>
              <input id="rgl-landlord" v-model.trim="form.landlordName" type="text" :dir="fieldDir(form.landlordName)" :class="inputClass" placeholder="שם מלא">
            </div>
            <div>
              <label :class="labelClass" for="rgl-landlord-id">ת.ז. / ח.פ. המשכיר</label>
              <input id="rgl-landlord-id" v-model.trim="form.landlordId" type="text" dir="ltr" inputmode="numeric" :class="inputClass" placeholder="000000000">
            </div>
            <div>
              <label :class="labelClass" for="rgl-tenant">שם השוכר</label>
              <input id="rgl-tenant" v-model.trim="form.tenantName" type="text" :dir="fieldDir(form.tenantName)" :class="inputClass" placeholder="שם מלא">
            </div>
            <div>
              <label :class="labelClass" for="rgl-tenant-id">ת.ז. השוכר</label>
              <input id="rgl-tenant-id" v-model.trim="form.tenantId" type="text" dir="ltr" inputmode="numeric" :class="inputClass" placeholder="000000000">
            </div>
            <div class="sm:col-span-2">
              <label :class="labelClass" for="rgl-property">כתובת הדירה</label>
              <input id="rgl-property" v-model.trim="form.propertyAddress" type="text" :dir="fieldDir(form.propertyAddress)" :class="inputClass" placeholder="רחוב, מספר, דירה, עיר">
            </div>
            <div>
              <label :class="labelClass" for="rgl-contract-date">תאריך חתימת חוזה השכירות</label>
              <input id="rgl-contract-date" v-model="form.contractDate" type="date" dir="ltr" :class="inputClass">
            </div>
          </div>
        </fieldset>

        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-shield-check" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            על מה הערב ערב, ועד איזה סכום
          </legend>
          <div class="mt-3 grid gap-3">
            <div class="grid gap-2" role="group" aria-label="החיובים שהערבות מכסה">
              <label
                v-for="obligation in OBLIGATIONS"
                :key="obligation.id"
                class="flex items-start gap-2.5 text-sm leading-6 text-ink-700"
              >
                <input v-model="form[obligation.id]" type="checkbox" class="mt-1 h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400">
                <span>{{ obligation.label }}</span>
              </label>
            </div>
            <div>
              <label :class="labelClass" for="rgl-cap">סכום מרבי לכל החיובים יחד (₪)</label>
              <input id="rgl-cap" v-model="form.capAmount" type="number" dir="ltr" min="0" step="1" :class="inputClass" placeholder="לדוגמה 20000" aria-describedby="rgl-cap-hint">
              <p id="rgl-cap-hint" class="mt-1.5 text-xs leading-5 text-ink-500">
                תקרת הבטוחות שבסעיף 25י(ב) לחוק השכירות והשאילה לא חלה על ערב אישי, ולכן את הסכום קובעים הערב והמשכיר.
                בלי סכום, הערב אחראי לחיובים שסימן במלואם, כולל ריבית והוצאות.
              </p>
            </div>
          </div>
        </fieldset>

        <fieldset class="rounded-xl border border-ink-200 bg-white p-4 sm:p-5">
          <legend class="flex items-center gap-2 px-1 text-sm font-bold text-ink-900">
            <UIcon name="i-lucide-calendar-clock" class="h-4 w-4 text-brand-600" aria-hidden="true" />
            תקופה ומועדים
          </legend>
          <div class="mt-3 grid gap-3">
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label :class="labelClass" for="rgl-start">תחילת תקופת השכירות</label>
                <input id="rgl-start" v-model="form.leaseStart" type="date" dir="ltr" :class="inputClass">
              </div>
              <div>
                <label :class="labelClass" for="rgl-end">סיום תקופת השכירות</label>
                <input id="rgl-end" v-model="form.leaseEnd" type="date" dir="ltr" :class="inputClass">
              </div>
            </div>
            <div>
              <span :class="labelClass">על איזו תקופה הערבות חלה</span>
              <div class="flex flex-wrap gap-2" role="group" aria-label="על איזו תקופה הערבות חלה">
                <button
                  v-for="option in PERIOD_OPTIONS"
                  :key="option.id"
                  type="button"
                  :aria-pressed="form.period === option.id"
                  :class="chipClass(form.period === option.id)"
                  @click="form.period = option.id"
                >
                  {{ option.label }}
                </button>
              </div>
              <p class="mt-1.5 text-xs leading-5 text-ink-500">
                לפי סעיף 5(ב) לחוק הערבות, הסכם בין המשכיר לשוכר שמגדיל את החיוב, כמו העלאת שכר הדירה, לא משנה את חיוב הערב.
                מי שרוצה שהערבות תחול גם על הארכות כותב זאת במפורש.
              </p>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label :class="labelClass" for="rgl-deadline">מועד אחרון למסירת דרישה לערב</label>
                <input id="rgl-deadline" v-model="form.demandDeadline" type="date" dir="ltr" :class="inputClass" aria-describedby="rgl-deadline-hint">
              </div>
              <div>
                <label :class="labelClass" for="rgl-signdate">תאריך החתימה</label>
                <input id="rgl-signdate" v-model="form.signDate" type="date" dir="ltr" :class="inputClass">
              </div>
            </div>
            <p id="rgl-deadline-hint" class="text-xs leading-5 text-ink-500">
              תאריך אחרי סוף השכירות, שמשאיר למשכיר זמן לבדוק את הדירה אחרי הפינוי.
            </p>
          </div>
        </fieldset>
      </div>

      <!-- ============ PREVIEW COLUMN ============ -->
      <div class="lg:sticky lg:top-24 lg:self-start">
        <p id="rental-guarantee-preview-label" class="mb-2 text-sm font-semibold text-ink-900">תצוגה מקדימה של כתב הערבות</p>
        <div
          class="max-h-[30rem] overflow-y-auto rounded-xl border border-ink-200 bg-white p-5 text-sm leading-7 text-ink-800 shadow-inner sm:p-6"
          tabindex="0"
          role="group"
          aria-labelledby="rental-guarantee-preview-label"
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
            @click="printLetter"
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
            :href="RENTAL_GUARANTEE_PDF_PATH"
            :download="RENTAL_GUARANTEE_PDF_DOWNLOAD_NAME"
            type="application/pdf"
            class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-medium text-ink-700 t-fast hover:border-brand-300 hover:bg-brand-50/60 sm:col-span-2"
            @click="$emit('download-requested', 'pdf_blank')"
          >
            <UIcon name="i-lucide-file-down" class="h-4 w-4 shrink-0" aria-hidden="true" />
            הורדת כתב ערבות ריק ב-PDF (בלי למלא כלום)
          </a>
          <p class="text-center text-xs leading-5 text-ink-500 sm:col-span-2">
            קובץ ה-Word נפתח לעריכה ב-Word, ב-Google Docs וב-LibreOffice. "שמירה כ-PDF" פותחת את חלון ההדפסה עם הנוסח שמילאתם:
            בחרו "שמירה כ-PDF" כיעד. הנוסח כללי ואינו מהווה ייעוץ משפטי.
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
// Rendered WITHOUT <ClientOnly> by pages/blog/[slug].vue, like the lease-extension
// generator: the page's searchers ask for the כתב ערבות itself, so the offer and the
// generated נוסח have to exist in the crawled HTML. Keep the first render deterministic
// (no browser API, Date or locale lookup outside event handlers).
//
// The נוסח lives in data/seo/rental-guarantee-letter.js, because the committed blank PDF
// and Word files are rendered from the same text.
import {
  DOC_TITLE,
  OBLIGATIONS,
  PERIOD_OPTIONS,
  RENTAL_GUARANTEE_PDF_DOWNLOAD_NAME,
  RENTAL_GUARANTEE_PDF_PATH,
  RENTAL_GUARANTEE_WORD_DOWNLOAD_NAME,
  emptyForm,
  buildSigners,
  buildPreviewBody,
  buildPlainText,
  buildDocHtml,
} from '~/data/seo/rental-guarantee-letter.js'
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

// Word opens an HTML payload served as application/msword as an editable .doc.
const downloadWord = () => {
  actionError.value = ''
  try {
    const blob = new Blob(['\uFEFF', buildDocHtml(form, { mode: 'word' })], { type: 'application/msword;charset=utf-8' })
    emit('result-ready', 'word')
    saveBlob(blob, RENTAL_GUARANTEE_WORD_DOWNLOAD_NAME)
    emit('download-requested', 'word')
  } catch {
    actionFailed('download_unavailable')
  }
}

const printLetter = () => {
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
