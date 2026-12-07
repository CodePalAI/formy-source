<template>
  <UModal v-model:open="open" :ui="{ content: 'sm:max-w-3xl' }">
    <template #content>
      <form class="max-h-[90vh] overflow-y-auto p-5" novalidate @submit.prevent="submit">
        <header class="mb-4">
          <h2 class="text-lg font-semibold text-ink-900">שליחת דוח שנתי לחתימה</h2>
          <p class="mt-1 text-sm text-ink-600">
            מעלים את הדוח, ממלאים את פרטי הלקוח ושולחים. הלקוח יקבל קישור, ולפני שהדוח ייפתח יתבקש להזדהות.
          </p>
        </header>

        <fieldset class="rounded-lg border border-neutral-200 p-3">
          <legend class="px-1 text-sm font-semibold text-ink-900">פרטי הלקוח</legend>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="שם הלקוח" required :error="fieldError('client_name')">
              <UInput v-model="form.client_name" class="w-full" :dir="fieldDir(form.client_name)" autocomplete="off" :ui="{ base: 'min-h-11' }" />
            </UFormField>
            <UFormField label="דוא״ל הלקוח" required help="ההודעה והקוד החד-פעמי נשלחים לכתובת הזו." :error="fieldError('client_email')">
              <UInput v-model="form.client_email" type="email" class="w-full" dir="ltr" autocomplete="off" :ui="{ base: 'min-h-11' }" />
            </UFormField>
            <UFormField label="טלפון נייד (לא חובה)" :error="fieldError('client_phone')">
              <UInput v-model="form.client_phone" type="tel" class="w-full" dir="ltr" autocomplete="off" :ui="{ base: 'min-h-11' }" />
            </UFormField>
            <UFormField label="שנת המס" :error="fieldError('tax_year')">
              <UInput v-model="form.tax_year" type="number" class="w-full" dir="ltr" :ui="{ base: 'min-h-11' }" />
            </UFormField>
          </div>
        </fieldset>

        <fieldset class="mt-4 rounded-lg border border-neutral-200 p-3">
          <legend class="px-1 text-sm font-semibold text-ink-900">הדוח</legend>
          <UFormField
            label="קובץ PDF של הדוח"
            required
            :help="`עד ${maxMb} MB ועד ${limits.max_pages} עמודים.`"
            :error="pdfError || fieldError('source_pdf')"
          >
            <input
              ref="fileInput"
              type="file"
              accept="application/pdf"
              class="block min-h-11 w-full rounded-md border border-neutral-300 bg-white p-2 text-sm"
              @change="onFileChange"
            >
          </UFormField>

          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <UFormField label="עמוד החתימה" :error="fieldError('signature_page')">
              <UInput v-model="form.signature_page" type="number" min="1" :max="pageCount || undefined" dir="ltr" :ui="{ base: 'min-h-11' }" />
            </UFormField>
            <UFormField label="מיקום החתימה בעמוד" :error="fieldError('signature_x')">
              <USelect v-model="preset" :items="presetItems" class="w-full" :ui="{ base: 'min-h-11' }" />
            </UFormField>
          </div>
          <AnnualReportSignaturePlacement
            v-if="pageCount"
            class="mt-4"
            :pdf="pdfDocument"
            :page="signaturePage"
            :page-count="pageCount"
            :box="box"
            @update:page="form.signature_page = $event"
            @update:box="placeBox"
          />
        </fieldset>

        <fieldset class="mt-4 rounded-lg border border-neutral-200 p-3">
          <legend class="px-1 text-sm font-semibold text-ink-900">הזדהות הלקוח לפני פתיחת הדוח</legend>
          <URadioGroup v-model="form.identity_method" :items="identityItems" />
          <div v-if="usesPasscode" class="mt-3 grid gap-3 sm:grid-cols-2">
            <UFormField label="הפרט המזהה שסוכם עם הלקוח" required help="נשמרת רק טביעה מוצפנת שלו." :error="fieldError('passcode')">
              <UInput v-model="form.passcode" dir="ltr" autocomplete="off" :ui="{ base: 'min-h-11' }" />
            </UFormField>
            <UFormField label="הרמז שהלקוח יראה" required :error="fieldError('passcode_hint')">
              <UInput v-model="form.passcode_hint" placeholder="תאריך הנפקת תעודת הזהות, בפורמט DD/MM/YYYY" :dir="fieldDir(form.passcode_hint)" :ui="{ base: 'min-h-11' }" />
            </UFormField>
          </div>
        </fieldset>

        <fieldset class="mt-4 rounded-lg border border-neutral-200 p-3">
          <legend class="px-1 text-sm font-semibold text-ink-900">שליחה</legend>
          <URadioGroup v-model="form.delivery_channel" :items="deliveryItems" />
          <p v-if="!smsAvailable" class="mt-2 text-xs text-ink-500">ההודעה והקוד יישלחו בדוא״ל.</p>
          <UCheckbox
            v-if="form.delivery_channel === 'sms'"
            v-model="form.sms_consent"
            class="mt-3"
            :label="statements?.sms_consent || ''"
          />
          <p v-if="fieldError('sms_consent')" class="mt-1 text-sm text-red-600">{{ fieldError('sms_consent') }}</p>
        </fieldset>

        <fieldset class="mt-4 rounded-lg border border-neutral-200 p-3">
          <legend class="px-1 text-sm font-semibold text-ink-900">הצהרת המייצג על הזיהוי הראשוני</legend>
          <URadioGroup v-model="form.attestation_identification" :items="attestationItems" />
          <UCheckbox
            v-model="form.attestation_contact_ownership"
            class="mt-3"
            :label="statements?.contact_ownership || ''"
          />
          <p v-if="fieldError('attestation_contact_ownership') || fieldError('attestation_version')" class="mt-1 text-sm text-red-600">
            {{ fieldError('attestation_contact_ownership') || fieldError('attestation_version') }}
          </p>
        </fieldset>

        <p v-if="errorMessage" class="mt-3 text-sm text-red-600" role="alert">{{ errorMessage }}</p>

        <footer class="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton type="button" color="neutral" variant="ghost" class="min-h-11" @click="open = false">ביטול</UButton>
          <UButton type="submit" color="primary" class="min-h-11" :loading="submitting" :disabled="submitting || Boolean(pdfError)">שליחה ללקוח</UButton>
        </footer>
      </form>
    </template>
  </UModal>
</template>

<script setup>
import { loadDocumentPdfJs } from '~/lib/forms/document-template'
import { readableServerMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'
import AnnualReportSignaturePlacement from '~/components/annual-report/AnnualReportSignaturePlacement.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  limits: { type: Object, required: true },
  smsAvailable: { type: Boolean, default: false },
  statements: { type: Object, default: null },
  submitRequest: { type: Function, required: true },
})
const emit = defineEmits(['update:modelValue', 'created'])
const { locale } = useI18n()

const open = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const BOX = { width: 0.34, height: 0.09 }
const PRESETS = {
  'bottom-left': { x: 0.06, y: 0.84, ...BOX },
  'bottom-center': { x: 0.33, y: 0.84, ...BOX },
  'bottom-right': { x: 0.60, y: 0.84, ...BOX },
}

const preset = ref('bottom-left')
const box = ref({ ...PRESETS['bottom-left'] })
const sourcePdf = ref(null)
const pdfDocument = shallowRef(null)
const pageCount = ref(null)
const pdfError = ref('')
const fieldErrors = ref({})
const errorMessage = ref('')
const submitting = ref(false)
const fileInput = ref(null)

const emptyForm = () => ({
  client_name: '',
  client_email: '',
  client_phone: '',
  tax_year: new Date().getFullYear() - 1,
  signature_page: 1,
  identity_method: 'otp',
  passcode: '',
  passcode_hint: '',
  delivery_channel: 'email',
  sms_consent: false,
  attestation_identification: 'in_person',
  attestation_contact_ownership: false,
})
const form = reactive(emptyForm())

const maxMb = computed(() => Math.round((props.limits?.max_bytes || 0) / 1024 / 1024))
const usesPasscode = computed(() => form.identity_method.includes('passcode'))
const signaturePage = computed(() => Math.min(Math.max(1, Number(form.signature_page) || 1), pageCount.value || 1))
const presetItems = computed(() => [
  { label: 'בתחתית העמוד, משמאל', value: 'bottom-left' },
  { label: 'בתחתית העמוד, באמצע', value: 'bottom-center' },
  { label: 'בתחתית העמוד, מימין', value: 'bottom-right' },
  ...(preset.value === 'custom' ? [{ label: 'במקום שנבחר בלחיצה', value: 'custom' }] : []),
])
const identityItems = [
  { label: 'קוד חד-פעמי שיישלח ללקוח (מומלץ)', value: 'otp' },
  { label: 'פרט מזהה שנמסר מראש (למשל תאריך הנפקת תעודת הזהות)', value: 'passcode' },
  { label: 'גם קוד חד-פעמי וגם פרט מזהה', value: 'otp_and_passcode' },
]
const deliveryItems = computed(() => [
  { label: 'דוא״ל', value: 'email' },
  ...(props.smsAvailable ? [{ label: 'SMS וגם דוא״ל', value: 'sms', disabled: !form.client_phone }] : []),
])
const attestationItems = computed(() => [
  { label: props.statements?.identification?.in_person || '', value: 'in_person' },
  { label: props.statements?.identification?.prior_acquaintance || '', value: 'prior_acquaintance' },
])

watch(preset, (value) => {
  if (PRESETS[value]) box.value = { ...PRESETS[value] }
})
watch(() => form.client_phone, (phone) => {
  if (!phone && form.delivery_channel === 'sms') form.delivery_channel = 'email'
})

function placeBox(value) {
  box.value = value
  preset.value = 'custom'
}

function fieldError(name) {
  return fieldErrors.value?.[name]?.[0] || ''
}

function releasePdf() {
  const previous = pdfDocument.value
  pdfDocument.value = null
  if (previous && typeof previous.destroy === 'function') previous.destroy()
}

function onFileChange(event) {
  const file = event.target.files?.[0] || null
  sourcePdf.value = file
  pageCount.value = null
  pdfError.value = ''
  releasePdf()
  if (!file) return
  if (file.size > props.limits.max_bytes) {
    pdfError.value = `הקובץ גדול מ-${maxMb.value} MB.`
    return
  }
  file.arrayBuffer()
    .then(buffer => loadDocumentPdfJs().then(pdfjs => pdfjs.getDocument({
      data: new Uint8Array(buffer),
      isEvalSupported: false,
      disableAutoFetch: true,
      disableStream: true,
    }).promise))
    .then((pdf) => {
      if (sourcePdf.value !== file) return
      if (pdf.numPages > props.limits.max_pages) {
        pdfError.value = `בקובץ ${pdf.numPages} עמודים, יותר מ-${props.limits.max_pages}.`
        return
      }
      pdfDocument.value = pdf
      pageCount.value = pdf.numPages
      form.signature_page = pdf.numPages
    })
    .catch(() => {
      pdfError.value = 'לא הצלחנו לקרוא את קובץ ה-PDF. ודאו שהוא אינו מוצפן.'
    })
}

function localErrors() {
  const errors = {}
  if (!form.client_name.trim()) errors.client_name = ['יש להזין את שם הלקוח.']
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.client_email.trim())) errors.client_email = ['יש להזין כתובת דוא״ל תקינה.']
  if (!sourcePdf.value) errors.source_pdf = ['יש לבחור את קובץ הדוח.']
  if (usesPasscode.value && !form.passcode.trim()) errors.passcode = ['יש להזין את הפרט המזהה.']
  if (usesPasscode.value && !form.passcode_hint.trim()) errors.passcode_hint = ['יש להזין רמז ללקוח.']
  if (form.delivery_channel === 'sms' && !form.sms_consent) errors.sms_consent = ['שליחה ב-SMS מחייבת את הסכמת הלקוח.']
  if (!form.attestation_contact_ownership) errors.attestation_contact_ownership = ['יש לאשר שאמצעי הקשר שייכים ללקוח.']
  return errors
}

function buildBody() {
  const body = new FormData()
  Object.entries({
    ...form,
    signature_page: signaturePage.value,
    signature_x: box.value.x,
    signature_y: box.value.y,
    signature_width: box.value.width,
    signature_height: box.value.height,
    attestation_version: props.statements?.version || '',
  }).forEach(([key, value]) => {
    if (!usesPasscode.value && (key === 'passcode' || key === 'passcode_hint')) return
    if (value !== null && value !== undefined && value !== '') body.append(key, value === true ? '1' : value === false ? '0' : String(value))
  })
  body.append('source_pdf', sourcePdf.value)
  return body
}

function reset() {
  Object.assign(form, emptyForm())
  preset.value = 'bottom-left'
  box.value = { ...PRESETS['bottom-left'] }
  sourcePdf.value = null
  pageCount.value = null
  releasePdf()
  if (fileInput.value) fileInput.value.value = ''
}

function submit() {
  if (submitting.value || pdfError.value) return Promise.resolve()
  errorMessage.value = ''
  fieldErrors.value = localErrors()
  if (Object.keys(fieldErrors.value).length) {
    errorMessage.value = 'יש להשלים את השדות המסומנים.'
    return Promise.resolve()
  }
  submitting.value = true
  return props.submitRequest(buildBody())
    .then((response) => {
      emit('created', response?.request || response)
      reset()
      open.value = false
    })
    .catch((error) => {
      fieldErrors.value = error?.data?.errors || {}
      errorMessage.value = readableServerMessage(error, { locale: locale.value }) || 'לא הצלחנו לשלוח את הדוח.'
    })
    .finally(() => {
      submitting.value = false
    })
}

onBeforeUnmount(releasePdf)
</script>
