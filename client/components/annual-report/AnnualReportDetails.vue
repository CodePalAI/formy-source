<template>
  <section class="space-y-5 text-sm" data-testid="annual-report-details">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="text-lg font-semibold text-ink-900" dir="auto">{{ request.client_name }}</h2>
        <p class="mt-1 text-ink-600">
          <span dir="ltr">{{ request.client_email }}</span>
          <span v-if="request.client_phone_masked"> · <span dir="ltr">{{ request.client_phone_masked }}</span></span>
          <span v-if="request.tax_year"> · שנת המס {{ request.tax_year }}</span>
        </p>
      </div>
      <UBadge :color="statusColor(request.status)" variant="subtle">{{ statusLabel(request.status) }}</UBadge>
    </header>

    <div class="flex flex-wrap gap-2">
      <UButton v-if="request.signed_pdf_available" color="primary" class="min-h-11" :loading="busy === 'download'" @click="$emit('download', request)">
        הורדת הדוח החתום
      </UButton>
      <UButton
        v-if="request.form?.slug && request.submission_id"
        color="neutral"
        variant="outline"
        class="min-h-11"
        :to="{ name: 'forms-slug-show-submissions', params: { slug: request.form.slug } }"
      >
        התגובה בטופס
      </UButton>
      <UButton v-if="resendable" color="neutral" variant="outline" class="min-h-11" :loading="busy === 'resend'" @click="$emit('resend', request)">
        שליחה מחדש
      </UButton>
      <UButton v-if="cancellable" color="error" variant="ghost" class="min-h-11" :loading="busy === 'cancel'" @click="$emit('cancel', request)">
        ביטול הבקשה
      </UButton>
    </div>

    <div class="grid gap-5 lg:grid-cols-2">
      <section class="rounded-lg border border-neutral-200 p-4" aria-labelledby="annual-report-path-title">
        <h3 id="annual-report-path-title" class="text-base font-semibold text-ink-900">נתיב החתימה</h3>
        <dl class="mt-3 space-y-2">
          <div><dt class="text-ink-500">יוצר המסמך</dt><dd dir="auto">{{ person(request.created_by) }}</dd></div>
          <div><dt class="text-ink-500">מועד יצירת המסמך</dt><dd>{{ formatDate(request.created_at) }}</dd></div>
          <div><dt class="text-ink-500">כתובת ה-IP ביצירה</dt><dd class="font-mono" dir="ltr">{{ request.created_ip || '—' }}</dd></div>
          <div><dt class="text-ink-500">מועד השליחה האחרונה</dt><dd>{{ formatDate(request.sent_at) }}</dd></div>
          <div><dt class="text-ink-500">השולח</dt><dd dir="auto">{{ person(request.sent_by || request.created_by) }}</dd></div>
          <div><dt class="text-ink-500">כתובת ה-IP של השולח</dt><dd class="font-mono" dir="ltr">{{ request.sent_ip || '—' }}</dd></div>
          <div><dt class="text-ink-500">הקישור בתוקף עד</dt><dd>{{ formatDate(request.expires_at) }}</dd></div>
          <div><dt class="text-ink-500">אמצעי הזיהוי לפני פתיחת הדוח</dt><dd>{{ methodLabel(request.identity_method) }}<span v-if="request.passcode_hint"> ({{ request.passcode_hint }})</span></dd></div>
          <div v-if="request.identity_verification">
            <dt class="text-ink-500">אימות החותם</dt>
            <dd>
              {{ (request.identity_verification.methods || []).map(verificationLabel).join(', ') }}
              · {{ formatDate(request.identity_verification.verified_at) }}
              <span v-if="request.identity_verification.ip"> · <span class="font-mono" dir="ltr">{{ request.identity_verification.ip }}</span></span>
            </dd>
          </div>
          <div v-if="request.read_confirmation">
            <dt class="text-ink-500">אישור קריאה</dt>
            <dd>
              {{ formatDate(request.read_confirmation.confirmed_at) }}
              <span v-if="request.read_confirmation.ip"> · <span class="font-mono" dir="ltr">{{ request.read_confirmation.ip }}</span></span>
            </dd>
          </div>
          <div v-if="request.signed_at"><dt class="text-ink-500">מועד החתימה</dt><dd>{{ formatDate(request.signed_at) }}</dd></div>
        </dl>
      </section>

      <section class="rounded-lg border border-neutral-200 p-4" aria-labelledby="annual-report-attestation-title">
        <h3 id="annual-report-attestation-title" class="text-base font-semibold text-ink-900">הצהרת המייצג (זיהוי ראשוני)</h3>
        <dl class="mt-3 space-y-2">
          <div><dt class="text-ink-500">אופן הזיהוי</dt><dd>{{ identificationLabel(request.attestation?.identification) }}</dd></div>
          <div><dt class="text-ink-500">אמצעי הקשר שייכים ללקוח</dt><dd>{{ request.attestation?.contact_ownership ? 'אושר' : 'לא אושר' }}</dd></div>
          <div v-if="request.attestation?.sms_consent"><dt class="text-ink-500">הסכמת הלקוח ל-SMS</dt><dd>אושרה</dd></div>
          <div><dt class="text-ink-500">אושר על ידי</dt><dd dir="auto">{{ person(request.attestation?.attested_by) }} · {{ formatDate(request.attestation?.attested_at) }}</dd></div>
          <div><dt class="text-ink-500">טביעת נוסח ההצהרה (SHA-256)</dt><dd class="break-all font-mono text-xs" dir="ltr">{{ request.attestation?.statement_sha256 || '—' }}</dd></div>
        </dl>

        <h3 class="mt-5 text-base font-semibold text-ink-900">הדוח</h3>
        <dl class="mt-3 space-y-2">
          <div><dt class="text-ink-500">קובץ</dt><dd dir="auto">{{ request.file_name }} · {{ request.page_count }} עמודים</dd></div>
          <div><dt class="text-ink-500">טביעת הקובץ שנשלח (SHA-256)</dt><dd class="break-all font-mono text-xs" dir="ltr">{{ request.source_sha256 }}</dd></div>
          <div>
            <dt class="text-ink-500">שלמות הקובץ</dt>
            <dd :class="request.document_integrity === 'intact' ? 'text-green-700' : 'text-red-700'">{{ integrityLabel(request.document_integrity) }}</dd>
          </div>
          <div v-if="request.signed_pdf?.sha256">
            <dt class="text-ink-500">טביעת הדוח החתום (SHA-256)</dt>
            <dd class="break-all font-mono text-xs" dir="ltr">{{ request.signed_pdf.sha256 }}</dd>
          </div>
          <div v-if="request.copies?.signer || request.copies?.representative">
            <dt class="text-ink-500">עותקים חתומים שנשלחו</dt>
            <dd>
              <span v-if="request.copies?.signer">לחותם: {{ formatDate(request.copies.signer.sent_at) }}</span>
              <span v-if="request.copies?.signer && request.copies?.representative"> · </span>
              <span v-if="request.copies?.representative">למייצג: {{ formatDate(request.copies.representative.sent_at) }}</span>
            </dd>
          </div>
        </dl>
      </section>
    </div>

    <section class="rounded-lg border border-neutral-200 p-4" aria-labelledby="annual-report-log-title">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 id="annual-report-log-title" class="text-base font-semibold text-ink-900">יומן האירועים</h3>
        <p :class="request.event_log?.intact ? 'text-green-700' : 'text-red-700'" role="status">
          {{ request.event_log?.intact
            ? `יומן האירועים שלם: ${request.event_log.event_count} רשומות, כל אחת קשורה בטביעה לקודמת לה.`
            : `יומן האירועים נפגע${Number.isInteger(request.event_log?.broken_at) ? ` ברשומה ${request.event_log.broken_at + 1}` : ''}. אין להסתמך עליו.` }}
        </p>
      </div>
      <div class="mt-3 overflow-x-auto">
        <table class="min-w-full text-xs sm:text-sm">
          <caption class="sr-only">כל פעולה של כל גורם, עם מועד השרת וכתובת ה-IP</caption>
          <thead class="text-ink-500">
            <tr>
              <th scope="col" class="p-2 text-start">#</th>
              <th scope="col" class="p-2 text-start">מועד (שרת)</th>
              <th scope="col" class="p-2 text-start">מי</th>
              <th scope="col" class="p-2 text-start">אירוע</th>
              <th scope="col" class="p-2 text-start">פרטים</th>
              <th scope="col" class="p-2 text-start">IP</th>
              <th scope="col" class="p-2 text-start">טביעה</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="event in request.events || []" :key="event.seq" class="border-t border-neutral-100 align-top">
              <td class="p-2 font-mono" dir="ltr">{{ event.seq + 1 }}</td>
              <td class="p-2 whitespace-nowrap">{{ formatDate(event.at, true) }}</td>
              <td class="p-2">{{ actorLabel(event.actor) }}</td>
              <td class="p-2">{{ eventLabel(event.type) }}</td>
              <td class="p-2 text-ink-600" dir="auto">{{ eventDetails(event) }}</td>
              <td class="p-2 font-mono" dir="ltr">{{ event.ip || '—' }}</td>
              <td class="p-2 font-mono" dir="ltr" :title="event.hash">{{ (event.hash || '').slice(0, 12) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>

<script setup>
const props = defineProps({
  request: { type: Object, required: true },
  busy: { type: String, default: null },
})
defineEmits(['download', 'resend', 'cancel'])

const { t, locale } = useI18n()

const STATUS = {
  sent: ['נשלח', 'info'],
  opened: ['הקישור נפתח', 'warning'],
  verified: ['הקוד אומת', 'warning'],
  signed: ['נחתם', 'success'],
  cancelled: ['בוטל', 'neutral'],
  expired: ['פג תוקף', 'neutral'],
}
const METHODS = { otp: 'קוד חד-פעמי', passcode: 'פרט מזהה שנמסר מראש', otp_and_passcode: 'קוד חד-פעמי ופרט מזהה שנמסר מראש' }
const VERIFICATIONS = { email_otp: 'קוד חד-פעמי שנשלח בדוא"ל', sms_otp: 'קוד חד-פעמי שנשלח ב-SMS', passcode: 'פרט מזהה שנמסר מראש' }
const IDENTIFICATIONS = { in_person: 'זיהוי פיזי אצל המייצג', prior_acquaintance: 'היכרות מוקדמת (זיהוי חלופי)' }
const INTEGRITY = {
  intact: 'הקובץ בטופס זהה לקובץ שנשלח ללקוח',
  changed: 'הקובץ בטופס שונה מהקובץ שנשלח ללקוח',
  missing: 'הקובץ המקורי חסר או פגום',
}
const ACTORS = { representative: 'המייצג', signer: 'החותם', system: 'המערכת' }
const DETAIL_KEYS = ['channel', 'destination', 'email', 'phone', 'sms', 'reason', 'failures', 'attempts_left', 'file_name', 'page_count', 'reference', 'until', 'recipients', 'attached']

const resendable = computed(() => !['signed', 'cancelled'].includes(props.request.status))
const cancellable = computed(() => !['signed', 'cancelled'].includes(props.request.status))

function statusLabel(status) {
  return STATUS[status]?.[0] || status || '—'
}
function statusColor(status) {
  return STATUS[status]?.[1] || 'neutral'
}
function methodLabel(method) {
  return METHODS[method] || method || '—'
}
function verificationLabel(method) {
  return VERIFICATIONS[method] || method
}
function identificationLabel(value) {
  return IDENTIFICATIONS[value] || value || '—'
}
function integrityLabel(value) {
  return INTEGRITY[value] || value || '—'
}
function actorLabel(actor) {
  return ACTORS[actor] || actor || '—'
}
function eventLabel(type) {
  const key = `annual_report.events.${type}`
  const label = t(key)
  return label === key ? type : label
}
function eventDetails(event) {
  const meta = event?.meta || {}
  return DETAIL_KEYS
    .filter(key => meta[key] !== undefined && meta[key] !== null && meta[key] !== '')
    .map(key => `${key}: ${typeof meta[key] === 'boolean' ? (meta[key] ? 'כן' : 'לא') : meta[key]}`)
    .join(' · ')
}
function person(value) {
  if (!value) return '—'
  return [value.name, value.email].filter(Boolean).join(' · ') || '—'
}
function formatDate(value, withSeconds = false) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(locale.value === 'he' ? 'he-IL' : 'en-GB', {
    dateStyle: 'short',
    timeStyle: withSeconds ? 'medium' : 'short',
    timeZone: 'Asia/Jerusalem',
  }).format(date)
}
</script>
