<template>
  <div class="p-4 pb-10">
    <div class="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <!-- ============ Publish status hero ============ -->
      <!-- Draft + email not verified: the #1 reason a brand-new user's form is
           stuck in draft. Lead with the exact fix — verify, one tap to resend. -->
      <section
        v-if="isDraft && !isVerified"
        class="relative overflow-hidden rounded-2xl border border-amber-300/70 bg-gradient-to-br from-amber-50 via-amber-50/70 to-white p-5 shadow-sm sm:p-6"
      >
        <div class="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div
            class="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-500 text-white shadow-sm"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-envelope" class="h-6 w-6" />
          </div>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-semibold text-amber-900">
              הטופס שמור כטיוטה — מתחילים באימות המייל
            </h2>
            <p class="mt-1 text-sm leading-relaxed text-amber-800/90">
              כדי שאנשים יוכלו לפתוח את הטופס ולמלא אותו, קודם צריך לאמת את כתובת המייל שאיתה נרשמתם. אחרי האימות חזרו לטופס ולחצו על פרסום — האימות לבדו אינו מפרסם את הטיוטה.
            </p>
            <div class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <UButton
                color="warning"
                icon="i-heroicons-paper-airplane"
                :loading="resending"
                :label="$t('account_verification.resend.cta')"
                @click="onResend"
              />
              <span class="text-xs text-amber-700/80">
                לא מצאתם את המייל? כדאי לבדוק גם בתיקיית הספאם.
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- Draft + verified: one click from going live. -->
      <section
        v-else-if="isDraft"
        class="relative overflow-hidden rounded-2xl border border-brand-200/70 bg-gradient-to-br from-brand-50 via-brand-50/60 to-white p-5 shadow-sm sm:p-6"
      >
        <div class="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div
            class="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-600 text-white shadow-sm"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-eye-slash" class="h-6 w-6" />
          </div>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-semibold text-ink-900">
              הטופס עדיין בטיוטה
            </h2>
            <p class="mt-1 text-sm leading-relaxed text-ink-600">
              רק אתם רואים אותו כרגע. פרסמו אותו כדי שכל מי שיש לו את הקישור יוכל לפתוח ולמלא אותו.
            </p>
            <div class="mt-4">
              <UButton
                color="primary"
                icon="i-heroicons-rocket-launch"
                :loading="publishing"
                label="פרסום הטופס"
                @click="onPublish"
              />
            </div>
          </div>
        </div>
      </section>

      <!-- Closed: informational. -->
      <section
        v-else-if="isClosed"
        class="flex items-start gap-3 rounded-2xl border border-ink-200 bg-ink-50/70 p-4 sm:p-5"
      >
        <UIcon name="i-heroicons-lock-closed" class="mt-0.5 h-5 w-5 flex-shrink-0 text-ink-500" />
        <div>
          <h2 class="text-sm font-semibold text-ink-900">הטופס סגור</h2>
          <p class="mt-0.5 text-sm text-ink-600">אפשר עדיין לפתוח את הקישור, אבל הטופס לא מקבל תגובות חדשות.</p>
        </div>
      </section>

      <!-- Live, but the account's signed documents are used up: a form nobody
           can sign is not plainly "active", so the hero says so and offers
           the next step. -->
      <SignedAllowanceNotice
        v-else-if="signingPaused"
        :form="props.form"
        variant="hero"
        surface="share_page"
      />

      <!-- Public / live: celebratory confirmation. -->
      <section
        v-else
        class="flex items-start gap-3 rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50 via-emerald-50/50 to-white p-4 sm:p-5"
      >
        <UIcon name="i-heroicons-check-circle" class="mt-0.5 h-5 w-5 flex-shrink-0 text-emerald-600" />
        <div>
          <h2 class="text-sm font-semibold text-emerald-900">הטופס פורסם ופעיל</h2>
          <p class="mt-0.5 text-sm text-emerald-800/90">כל מי שיש לו את הקישור למטה יכול למלא אותו עכשיו.</p>
          <ClientOnly>
            <ShareResponseEmailNote :form="props.form" />
          </ClientOnly>
        </div>
      </section>

      <!-- A live form is the moment a number has a reason; sign-up no longer
           asks for one while the ask is optional. -->
      <ClientOnly>
        <SharePhoneAsk v-if="!isDraft && !isClosed && !signingPaused" />
      </ClientOnly>

      <p v-if="publishError" role="alert" class="text-sm text-red-700" data-testid="share-publish-error">
        {{ publishError }}
      </p>

      <!-- What the account's signed documents mean for this form: the balance
           and what happens when it runs out, or a notice once it runs low. -->
      <ClientOnly>
        <SignedAllowanceNotice
          v-if="!signingPaused"
          :form="props.form"
          surface="share_page"
        />
      </ClientOnly>

      <ClientOnly>
        <PlanTrialNotice />
      </ClientOnly>

      <!-- A signature form just went live: the trial that lifts Free's signing
           cap is offered here, where the author lands, and only started on a
           yes. ClientOnly because the offer lives on the cached account. It
           steps back while the balance notice above offers the same trial. -->
      <ClientOnly>
        <PlanTrialOfferCard v-if="!allowanceOffersTrial" :form="props.form" surface="share_page" />
      </ClientOnly>

      <!-- Sharing + embedding only make sense once the form is live: a draft's
           public URL resolves to "form unavailable", so a copyable link / QR /
           embed here would just hand out a dead link. Hidden for drafts — the
           status card above already explains how to publish. -->
      <section
        v-if="!isDraft"
        class="rounded-2xl border border-ink-100/80 bg-white p-5 shadow-sm sm:p-6"
      >
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="grow text-lg font-semibold text-ink-900">שיתוף הטופס</h2>
          <AdvancedFormUrlSettingsPopover
            v-model="shareFormConfig"
            :form="props.form"
          />
        </div>
        <p class="mt-1 text-sm text-ink-500">
          שתפו את הקישור עם כל מי שתרצו — ברשתות החברתיות, בהודעה או במייל.
        </p>

        <CopyContent
          :content="share_url"
          class="mt-4 w-full"
        />

        <div class="mt-3 flex flex-wrap gap-2">
          <UButton
            icon="i-bxl-whatsapp"
            color="primary"
            :label="$t('forms.share.whatsapp_cta')"
            @click="shareOnWhatsApp"
          />
          <SocialShareButton
            :form="props.form"
            :share-url="share_url"
          />
          <FormQrCode
            :form="props.form"
            :extra-query-param="shareUrlForQueryParams"
          />
        </div>
      </section>

      <!-- Everything past link, WhatsApp and QR is folded, for every owner:
           someone who just published needs one obvious next step (send the
           link), not five. Each section stays one click away, and stays
           open on later visits once its owner has opened it. -->
      <section
        v-if="!isDraft"
        class="flex flex-col gap-3"
        aria-labelledby="share-more-title"
        data-testid="share-more"
      >
        <div>
          <h2 id="share-more-title" class="text-base font-semibold text-ink-900">עוד אפשרויות</h2>
          <p class="mt-0.5 text-sm text-ink-500">לא חובה כדי להתחיל לקבל תגובות. פותחים רק את מה שצריך.</p>
        </div>

        <ShareDisclosure
          v-if="form.visibility === 'public' && !isClosed"
          storage-key="owner-entry"
          title="ממלאים רשומה עסקית בעצמכם?"
          description="פותחים את הטופס הפעיל ומזינים בו רשומה חדשה."
          icon="i-heroicons-pencil-square"
          testid="share-more-owner-entry"
        >
          <div data-testid="share-owner-entry">
            <p class="max-w-2xl text-sm leading-7 text-ink-600">
              אפשר לפתוח את הטופס הפעיל ולהזין בו רשומה חדשה, למשל פרטי הצעת מחיר או קבלה.
              בדקו את הנתונים לפני השליחה; לא צריך לשנות רשומה שכבר הושלמה.
              אם הלקוח אמור למלא או לחתום, שתפו איתו את הקישור או השתמשו בסבב החתימה שהגדרתם.
            </p>
            <UButton
              :to="form.share_url"
              target="_blank"
              rel="noopener noreferrer"
              color="neutral"
              variant="outline"
              class="mt-3"
              icon="i-lucide-external-link"
              label="פתיחת הטופס למילוי"
              data-testid="share-owner-entry-link"
            />
          </div>
        </ShareDisclosure>

        <!-- A team that fills the form itself, again and again (field
             reports, site visits, receipts), keeps it one tap away on the
             phone. Only while it takes responses: an icon to a draft or a
             closed form opens a dead end. -->
        <ShareDisclosure
          v-if="!isClosed"
          storage-key="home-screen"
          :title="t('forms.share.home_screen.title')"
          :description="t('forms.share.home_screen.description')"
          icon="i-heroicons-device-phone-mobile"
          testid="share-more-home-screen"
        >
          <FormHomeScreenShortcut
            :form="props.form"
            :share-url="share_url"
            embedded
            @open-prefill="openPrefill"
          />
        </ShareDisclosure>

        <ShareDisclosure
          storage-key="personal-links"
          title="קישורים אישיים ומילוי מראש"
          description="קישור שבו חלק מהשדות כבר ממולאים, או קישור חדש במקום הנוכחי."
          icon="i-heroicons-link"
          testid="share-more-personal-links"
        >
          <div class="flex flex-wrap gap-2">
            <UrlFormPrefill
              ref="urlFormPrefill"
              :form="props.form"
              :extra-query-param="shareUrlForQueryParams"
            />
            <RegenerateFormLink :form="props.form" />
          </div>
        </ShareDisclosure>

        <ShareDisclosure
          storage-key="embed"
          title="הטמעת הטופס באתר"
          description="קוד HTML שמציג את הטופס בתוך דף באתר שלכם, או כחלון קופץ."
          icon="i-heroicons-code-bracket"
          testid="share-more-embed"
        >
          <EmbedCode
            :form="props.form"
            :extra-query-param="shareUrlForQueryParams"
          />
          <EmbedFormAsPopupModal
            :form="props.form"
            class="mt-3 max-w-fit"
          />
        </ShareDisclosure>
      </section>
    </div>
  </div>
</template>

<script setup>
import EmbedCode from "~/components/pages/forms/show/EmbedCode.vue"
import FormQrCode from "~/components/pages/forms/show/FormQrCode.vue"
import UrlFormPrefill from "~/components/pages/forms/show/UrlFormPrefill.vue"
import FormHomeScreenShortcut from "~/components/pages/forms/show/FormHomeScreenShortcut.vue"
import AdvancedFormUrlSettingsPopover from "~/components/pages/forms/show/AdvancedFormUrlSettingsPopover.vue"
import SocialShareButton from "~/components/pages/forms/show/SocialShareButton.vue"
import EmbedFormAsPopupModal from "~/components/pages/forms/show/EmbedFormAsPopupModal.vue"
import ShareDisclosure from "~/components/pages/forms/show/ShareDisclosure.vue"
import ShareResponseEmailNote from "~/components/pages/forms/show/ShareResponseEmailNote.vue"
import SharePhoneAsk from "~/components/pages/forms/show/SharePhoneAsk.vue"
import PlanTrialOfferCard from "~/components/dashboard/PlanTrialOfferCard.vue"
import PlanTrialNotice from "~/components/dashboard/PlanTrialNotice.vue"
import SignedAllowanceNotice from "~/components/dashboard/SignedAllowanceNotice.vue"
import CopyContent from "~/components/open/forms/components/CopyContent.vue"
import { buildWhatsAppShareUrl } from "~/lib/forms/share-links.js"
import { useQueryClient } from "@tanstack/vue-query"
import { resendVerificationEmail, extractEmailVerificationPayload } from "~/composables/useEmailVerificationRequired"
import { extractPlanLimitPayload } from "~/composables/usePlanLimitUpgrade"
import { useSignedAllowance, useSignedAllowanceConsequence, useSignedPublishGuard } from "~/composables/useSignedAllowance"
import { readableServerMessage } from "~/lib/server-message.js"
import { publishBlockedReason } from "~/lib/analytics/journey.js"

const props = defineProps({
  form: { type: Object, required: true },
})

definePageMeta({
  middleware: "auth",
})

const { t } = useI18n()
useOpnSeoMeta({
  title: computed(() => props.form
    ? t('forms.share.seo_title_with_form', { title: props.form.title })
    : t('forms.share.seo_title')),
})

// --- Publish status ---------------------------------------------------------
// The share page is where users land straight after creating a form, so it has
// to answer two questions plainly: is my form live, and if not, how do I make
// it live? The hero card adapts to the exact blocker.
const { data: user } = useAuth().user()
const isVerified = computed(() => !!user.value?.email_verified_at)
const isDraft = computed(() => props.form.visibility === "draft")
const closedToResponses = form => form.visibility === 'closed'
  || Boolean(form.is_closed || form.max_number_of_submissions_reached)
const isClosed = computed(() => closedToResponses(props.form))

// The account's signed documents, for a form that collects signatures.
const {
  workspace: allowanceWorkspace,
  state: allowanceState,
  trialOffered: allowanceTrialOffered,
} = useSignedAllowance(() => props.form)
const signingPaused = computed(() => props.form.visibility === 'public' && allowanceState.value === 'exhausted')
// The balance notice offers the trial itself once it runs low or out.
const allowanceOffersTrial = computed(() => allowanceTrialOffered.value
  && props.form.visibility === 'public'
  && ['low', 'exhausted'].includes(allowanceState.value))
const { confirmPublish } = useSignedPublishGuard()
const { notePublished } = useSignedAllowanceConsequence()

// Draft + unverified path: resend the verification email in place.
const resending = ref(false)
async function onResend() {
  resending.value = true
  try {
    await resendVerificationEmail()
  } finally {
    resending.value = false
  }
}

// Draft + verified path: publish without leaving the page. setVisibility is
// gate-aware, so if the account somehow still isn't verified the mutation
// interceptor surfaces the verify notice instead of flipping the form.
const { togglePublish } = useForms()
const publishMutation = togglePublish()
// True while the signed-document check before publishing is still open too,
// so a second click cannot ask twice.
const confirming = ref(false)
const publishing = computed(() => publishMutation.isPending.value || confirming.value)
const publishError = ref('')
const { logEvent } = useAmplitude()
const queryClient = useQueryClient()
watch([() => props.form.id, () => props.form.visibility], () => { publishError.value = '' })
function onPublish() {
  if (publishing.value || !isDraft.value) return
  publishError.value = ''
  const { id, slug } = props.form
  // A signature form while the balance is low or spent asks first; publishing
  // anyway is always one of the answers.
  confirming.value = true
  confirmPublish({ form: props.form, workspace: allowanceWorkspace.value, surface: 'share_page' })
    .finally(() => { confirming.value = false })
    .then((decision) => {
      if (decision !== 'publish' || props.form.id !== id || props.form.slug !== slug) return
      return publishMutation.mutateAsync({ id, visibility: 'public' })
        .then((updated) => {
          if (props.form.id !== id || props.form.slug !== slug) return
          queryClient.setQueryData(['forms', 'private', 'slug', slug], (old) =>
            old ? { ...old, ...updated } : updated
          )
          if (updated?.visibility !== 'public') {
            const keptDraft = updated?.visibility === 'draft'
            publishError.value = keptDraft
              ? 'הטופס נשאר בטיוטה. בדקו את הודעת האימות או מגבלת החשבון ונסו לפרסם שוב.'
              : 'לא ניתן היה לאשר שהטופס פורסם. רעננו את מצב הטופס ונסו שוב.'
            if (keptDraft) logEvent('form_publish_blocked', { blocked_reason: publishBlockedReason(updated) })
            return
          }
          logEvent('form_published', { fields_count: updated.properties?.length })
          if (updated.signedAllowance) notePublished(id)
          useAlert().success(closedToResponses(updated)
            ? 'הטופס פורסם, אבל אינו מקבל תגובות חדשות. בדקו את מגבלת התגובות או מועד הסגירה.'
            : 'הטופס פורסם! עכשיו כל מי שיש לו את הקישור יכול למלא אותו.')
        })
        .catch((error) => {
          if (props.form.id !== id || props.form.slug !== slug) return
          publishError.value = readableServerMessage(error) || 'לא ניתן היה לאשר שהטופס פורסם. רעננו את מצב הטופס ונסו שוב.'
          const verification = extractEmailVerificationPayload(error)
          const plan = extractPlanLimitPayload(error)
          if (verification || plan) {
            logEvent('form_publish_blocked', {
              blocked_reason: publishBlockedReason({ email_verification_warning: verification, plan_limit_warning: plan }),
            })
          }
        })
    })
}

// --- Share URL --------------------------------------------------------------
const urlFormPrefill = ref(null)
// The prefill tool stays mounted while its section is folded, so the phone
// section's "personal link" tip can open it directly.
const openPrefill = () => urlFormPrefill.value?.open()

const shareFormConfig = ref({
  auto_submit: false,
})

const shareUrlForQueryParams = computed(() => {
  let queryStr = ""
  for (const [key, value] of Object.entries(shareFormConfig.value)) {
    if (value && value !== "false" && value !== false) {
      queryStr +=
        "&" + encodeURIComponent(key) + "=" + encodeURIComponent(value)
    }
  }
  return queryStr.slice(1)
})

const share_url = computed(() => {
  return shareUrlForQueryParams.value
    ? props.form.share_url + "?" + shareUrlForQueryParams.value
    : props.form.share_url + shareUrlForQueryParams.value
})

// Sharing a form in Israel means WhatsApp, so it gets a primary button here
// rather than a row in the overflow dropdown. This is a click-to-chat deep
// link into the user's own WhatsApp — no messaging provider is involved.
function shareOnWhatsApp() {
  logEvent('share_form_social', {
    form_id: props.form.id,
    form_slug: props.form.slug,
    method: 'whatsapp',
  })

  window.open(
    buildWhatsAppShareUrl(t('forms.share.social.message', {
      title: props.form.title,
      url: share_url.value,
    })),
    '_blank',
    'noopener',
  )
}
</script>
