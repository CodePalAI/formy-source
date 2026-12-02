<template>
  <div
    id="public-form"
    class="flex flex-col min-h-screen"
  >
    <div class="w-full mx-auto flex flex-col grow h-full">
      <FormAnalyticsScript
        v-if="form && !formUnavailable && !formNotFound && form.analytics?.provider && form.analytics?.tracking_id"
        ref="analyticsScriptRef"
        :form="form"
      />
      <!--
        Back from Cardcom's payment page, or on the payment's own link. Shown
        whatever became of the form itself: a payer who has paid is owed their
        receipt even when the form has since closed or failed to load.
      -->
      <PaymentReturnView
        v-if="paymentReturn"
        :key="paymentReturn.token"
        class="w-full grow min-h-0"
        :slug="slug"
        :token="paymentReturn.token"
        :hint="paymentReturn.hint"
        :new-tab="paymentReturn.newTab"
        :page-form="pageFormForPayment"
        @paid="onPaymentReturnPaid"
        @restart="leavePaymentReturn"
      />
      <FormUnavailable
        v-else-if="formUnavailable"
        v-bind="maintenanceWording"
        :retrying="retryingForm"
        :show-persistent-help="!formMaintenance && manualRetryCount >= 2"
        @retry="retryForm"
      />
      <!--
        Lazy: a respondent filling the form never needs these two, so their
        code stays out of the form's first load. FormUnavailable stays eager:
        it is the retry screen for a failing connection, so it must not need
        one more download.
      -->
      <LazyDraftFormNotice
        v-else-if="formNotPublished"
        :can-edit="formNotPublished.canEdit"
        :slug="formNotPublished.slug"
      />
      <div v-else-if="formNotFound || (!formLoading && !form)">
        <LazyNotFoundForm />
      </div>
      <div v-else-if="formLoading">
        <p class="text-center mt-6 p-4">
          <loader class="h-6 w-6 text-brand-600 mx-auto" />
        </p>
      </div>
      <template v-else>
        <OpenCompleteForm
          ref="openCompleteFormRef"
          :form="form"
          class="w-full grow min-h-0"
          :dark-mode="darkMode"
          :mode="FormMode.LIVE"
          :resume-token="resumeToken"
          @password-entered="passwordEntered"
          @submitted="trackFormSubmit"
          @evidence-form-changed="handleEvidenceFormChanged"
          @form-changed="handleEvidenceFormChanged"
        />
      </template>
    </div>
  </div>
</template>

<script setup>
import OpenCompleteForm from "~/components/open/forms/OpenCompleteForm.vue"
import { useJourneyPageContext } from '~/composables/useJourneyPageContext'
import PaymentReturnView from '~/components/open/forms/payments/PaymentReturnView.vue'
import { getStorageArea } from '~/lib/browser/safe-storage'
import {
  addressWithoutPayment,
  dropPaymentReturn,
  keepPaymentReturn,
  keptPaymentReturn,
  paymentReturnFromQuery,
} from '~/lib/forms/payments/respondent-payment.js'
import { getCurrentFormPasswordCookieOptions } from '~/lib/forms/password-cookie.js'
import sha256 from 'js-sha256'
import { onBeforeRouteLeave } from 'vue-router'
import {
  disableDarkMode,
  handleDarkMode,
  handleTransparentMode,
  focusOnFirstFormElement,
  useDarkMode,
  publicFormCanvasScript,
  AWAITING_COLOR_SCHEME_CLASS
} from '~/lib/forms/public-page'
import { FormMode } from "~/lib/forms/FormModeStrategy.js"
import { resolveFormLanguage, resolveDocumentDirection, resolveDocumentLanguage } from '~/lib/forms/form-language.js'
import { resolveFormSeo, resolveFormSeoLocale } from '~/lib/seo/form-seo.js'
import { formsApi } from '~/api/forms'
import { isFormPathSegment } from '~/lib/forms/form-path-segment.js'
import { addressWithoutResume, resumeLinkMarkScript, resumeTokenFromHash } from '~/lib/forms/save-for-later.js'
import { useFormDetail } from '~/composables/query/forms/useFormDetail.js'
import { ownerScriptsAllowed } from '~/lib/utils.js'
import {
  getPublicFormNotPublished,
  getPublicFormResponseStatus,
  isPublicFormNotFoundError,
  publicFormRetryDelay,
  shouldRetryPublicFormRequest,
  validatePublicFormResponse,
  PUBLIC_FORM_RETRY_AFTER_SECONDS,
} from '~/lib/forms/public-form-loading.js'
import { createMaintenanceRetry, plannedMaintenance } from '~/lib/api-maintenance.js'
import { shouldSkipCustomSurfaceCode } from '~/lib/signing/evidence.js'
import { formCustomFavicon, formHomeScreenHead, parseManifestIconSize } from '~/lib/forms/form-manifest.js'
import { formFontStylesheetUrl } from '~/lib/forms/form-typography.js'

// Only a form with its owner's analytics renders it (see the template), so it
// loads on demand, off the files every public form needs first
// (scripts/public-form-chunk-guard.mjs). It shows nothing until mounted.
const FormAnalyticsScript = defineAsyncComponent(() => import('~/components/open/forms/FormAnalyticsScript.vue'))

const crisp = useCrisp()
const appStore = useAppStore()
const darkMode = useDarkMode()
const isIframe = useIsIframe()
const route = useRoute()
const slug = route.params.slug
// The router has already decoded the slug, so "..%2Fx" arrives as "../x".
// Only one that can stand as a single API path segment is a form address.
if (!isFormPathSegment(slug)) {
  throw createError({ statusCode: 404, message: 'Form not found' })
}
const { t, locale, setLocale } = useI18n()
const { direction: appDirection, language: appLanguage } = useAppDirection()
const { performRedirect } = useSubdomainRedirect()
const previousLocale = locale.value
const runtimeConfig = useRuntimeConfig()

// Use TanStack Query to load the form
const {
  data: form,
  isLoading: formLoading,
  error: formError,
  refetch: refetchForm,
  suspense,
} = useFormDetail(slug, {
  // A failed fetch is not proof the form is gone. Retry the shapes that a second
  // attempt can fix, and only then decide what the visitor is looking at.
  retry: shouldRetryPublicFormRequest,
  select: validatePublicFormResponse,
  retryDelay: publicFormRetryDelay,
  refetchOnWindowFocus: false,
  // A refetch mid-fill re-initializes the form when its pending-submission key
  // moved (any save bumps updated_at), wiping the respondent's answers.
  refetchOnReconnect: false,
  // ofetch does its own retrying underneath; leaving both on multiplies the
  // wait a visitor stares at a blank screen before anything is said to them.
  requestOptions: { retry: false },
})

if (import.meta.client) {
  useJourneyPageContext(computed(() => form.value?.journey_context || null))
}

// Survives the SSR -> client handover: without it the client remounts with a
// cleared error and flashes the form skeleton before settling back on the
// failure state.
const retainedFormErrorStatus = useState(`public-form-error-status:${slug}`, () => null)
const formErrorStatus = computed(() => (
  formError.value
    ? getPublicFormResponseStatus(formError.value)
    : retainedFormErrorStatus.value
))
const formNotFound = computed(() => formErrorStatus.value === 404)
// A draft's link: the form exists, it is just not published. Retained across
// the SSR handover like the status above. The owner's token cookie rides along
// on the server render, so on the main domain an editor gets their publish
// button on first paint; anywhere it does not (a custom domain), the client
// refetch with the stored token upgrades the neutral notice.
const retainedFormNotPublished = useState(`public-form-not-published:${slug}`, () => null)
const formNotPublished = computed(() => (
  formError.value
    ? getPublicFormNotPublished(formError.value)
    : (formErrorStatus.value === 404 ? retainedFormNotPublished.value : null)
))
const formUnavailable = computed(() => formErrorStatus.value === 503)
const retryingForm = ref(false)
const manualRetryCount = ref(0)

const retryForm = () => {
  if (retryingForm.value) return

  retryingForm.value = true
  manualRetryCount.value += 1
  refetchForm().finally(() => {
    retryingForm.value = false
  })
}

// Formy's planned maintenance (a re-seal drains the API for about ten
// minutes): say so in the visitor's language instead of "the form did not
// load", and keep asking on its own until the form arrives. Only the browser
// ever meets it; the server render sees a failed connection and says the
// generic thing first.
const formMaintenance = computed(() => (formError.value ? plannedMaintenance(formError.value) : null))
const maintenanceWording = computed(() => (formMaintenance.value
  ? {
      title: t('forms.maintenance.title'),
      description: t('forms.maintenance.description'),
      retryLabel: t('forms.maintenance.retry'),
      retryingLabel: t('forms.maintenance.retrying'),
      lang: appLanguage.value,
      dir: appDirection.value,
    }
  : {}))

if (import.meta.client) {
  const maintenanceRetry = createMaintenanceRetry({
    retry: () => refetchForm().then((result) => result?.error ?? null),
    busy: () => retryingForm.value,
  })
  watch(formMaintenance, (maintenance) => {
    if (maintenance) maintenanceRetry.start(maintenance)
    else maintenanceRetry.stop()
  }, { immediate: true })
  onBeforeUnmount(() => maintenanceRetry.stop())
}

if (import.meta.server) {
  await suspense()
}

const formLanguage = computed(() => resolveFormLanguage(form.value))

// Only a *loaded* form gets to dictate the document language. The locale sync
// below is already guarded on `form.value` for exactly this reason; these must
// match it, or the Hebrew "form not found" page ships as lang="en" dir="ltr".
const documentLanguage = computed(() => resolveDocumentLanguage(form.value, appLanguage.value))
const documentDirection = computed(() => resolveDocumentDirection(form.value, appDirection.value))

if (form.value && locale.value !== formLanguage.value) {
  await setLocale(formLanguage.value)
}

watch(formLanguage, (newLanguage) => {
  if (form.value && newLanguage !== locale.value) setLocale(newLanguage)
})

const passwordError = ref(null)
const analyticsScriptRef = ref(null)

const trackFormSubmit = () => {
  analyticsScriptRef.value?.trackFormSubmit()
}

// Back from Cardcom's payment page (`?payment=`), or kept from that return
// in this tab so a reload finds the payment again (see keepPaymentReturn).
const paymentReturn = ref(paymentReturnFromQuery(route.query))
const pageFormForPayment = computed(() => (form.value && !formUnavailable.value && !formNotFound.value ? form.value : null))

onBeforeMount(() => {
  if (!paymentReturn.value) return
  keepPaymentReturn(getStorageArea('session'), slug, paymentReturn.value)
  // The token in the address is the payer's way to their receipt. It is
  // cleaned before the owner's analytics or custom code run and read it.
  try {
    window.history.replaceState(window.history.state, '', addressWithoutPayment(window.location))
  } catch {
    // An address that cannot be replaced keeps its query; nothing else breaks.
  }
})

// An emailed "continue later" link (`#resume=…`). The token is read once and
// taken out of the address before the owner's analytics or custom code run,
// so it is never copied, bookmarked or shared along with the page.
const resumeToken = ref(null)
onBeforeMount(() => {
  const token = resumeTokenFromHash(window.location.hash)
  if (!token) return
  resumeToken.value = token
  try {
    window.history.replaceState(window.history.state, '', addressWithoutResume(window.location))
  } catch {
    // An address that cannot be replaced keeps its fragment; the draft still opens.
  }
})

// The conversion is counted when the payment is verified, not when the form
// was sent. A page opened in a tab of its own by a framed form leaves that to
// the frame, which saw the same payment go through.
const onPaymentReturnPaid = ({ fresh }) => {
  if (fresh && !paymentReturn.value?.newTab) trackFormSubmit()
}

const leavePaymentReturn = () => {
  dropPaymentReturn(getStorageArea('session'), slug)
  paymentReturn.value = null
  trackFormView()
}

// The form changed under the respondent (signing evidence moved, or its author
// saved a change): reload it. The form manager keeps their answers.
const handleEvidenceFormChanged = () => {
  refetchForm()
}

const clearHiddenHtmlClass = () => {
  if (!import.meta.client) return
  // Neither class is rendered any more: `hidden` and then the awaiting class
  // concealed forms that follow the device until the app booted. Both are
  // still removed, so HTML rendered before that changed is never left hidden.
  window.document.documentElement.classList.remove('hidden', AWAITING_COLOR_SCHEME_CLASS)
}

// Provide password error state for child component
provide('passwordError', passwordError)

const passwordEntered = function (password) {
  const cookie = useCookie(
    'password-' + slug,
    getCurrentFormPasswordCookieOptions(60 * 60 * 7),
  )
  cookie.value = sha256(password)
  
  // Clear any previous error
  passwordError.value = null
  
  nextTick(() => {
    refetchForm().then(() => {
      if (form.value?.is_password_protected) {
        // Set error message - child component will pick it up
        passwordError.value = t('forms.invalid_password')
      } else {
        trackFormView()
      }
    })
  })
}

// Preserve real 404s while exposing transient failures as retryable 503s. A
// crawler that hits us mid-blip must be told to come back, not to forget the
// URL — and the subdomain redirect only makes sense for a form that is truly
// not here.
if (import.meta.server && formError.value) {
  const event = useRequestEvent()
  const responseStatus = getPublicFormResponseStatus(formError.value)
  retainedFormErrorStatus.value = responseStatus
  retainedFormNotPublished.value = getPublicFormNotPublished(formError.value)

  if (retainedFormNotPublished.value) {
    // The form exists; sending its visitors off to the subdomain redirect
    // would hide that it simply is not open yet.
    setResponseStatus(event, 404, 'Not Found')
  } else if (responseStatus === 404) {
    console.error(`Error loading form [${slug}]:`, formError.value)
    await performRedirect({ skipIfIframe: true })
    setResponseStatus(event, 404, 'Not Found')
  } else {
    console.error(`Error loading form [${slug}]:`, formError.value)
    // Without Retry-After a crawler picks its own backoff, which can keep a
    // live form out of results for days over an outage that lasted seconds.
    useResponseHeader('retry-after').value = String(PUBLIC_FORM_RETRY_AFTER_SECONDS)
    useResponseHeader('cache-control').value = 'no-store'
    setResponseStatus(event, 503, 'Service Unavailable')
  }
}

// Adapt page to form: colors, custom code etc when form is loaded
watch(form, (newForm) => {
  if (newForm) {
    retainedFormErrorStatus.value = null
    retainedFormNotPublished.value = null
    manualRetryCount.value = 0
    handleDarkMode(newForm?.dark_mode)
    handleTransparentMode(newForm?.transparent_background)

    // Remove 'hidden' class from html tag if present
    nextTick(clearHiddenHtmlClass)
  }
}, { immediate: true })

watch(formError, (error) => {
  if (error) {
    retainedFormErrorStatus.value = getPublicFormResponseStatus(error)
    retainedFormNotPublished.value = getPublicFormNotPublished(error)
  }
})

// Handle client-side 404 redirects for forms (subdomain redirect feature).
// Only a genuine 404 may redirect: bouncing someone off the page because the
// network hiccuped loses the form they were sent.
watch([formLoading, formError], async ([loading, error]) => {
  if (import.meta.client && !loading && isPublicFormNotFoundError(error) && !getPublicFormNotPublished(error)) {
    await performRedirect({ skipIfIframe: true })
  }
})

onMounted(() => {
  // Defense-in-depth: ensure a stale html.hidden never leaks from a previous route.
  clearHiddenHtmlClass()

  if (!paymentReturn.value) {
    paymentReturn.value = keptPaymentReturn(getStorageArea('session'), slug)
  }

  crisp.hideChat()
  appStore.hideFeatureBaseButton()
  document.body.classList.add('public-page')
  if (form.value) {
    handleDarkMode(form.value?.dark_mode)
    handleTransparentMode(form.value?.transparent_background)

    // Remove 'hidden' class from html tag if present
    nextTick(clearHiddenHtmlClass)

    if (import.meta.client) {
      const canExecuteCustomCode = ownerScriptsAllowed()

      // Concatenate workspace and form custom code when injecting
      const codeToInject = effectiveCustomCode.value
      if (codeToInject && canExecuteCustomCode && !shouldSkipCustomSurfaceCode(form.value)) {
        const scriptEl = document.createRange().createContextualFragment(codeToInject)
        try {
          document.head.append(scriptEl)
        } catch (e) {
          console.error('Error appending custom code', e)
        }
      }
      // A page opened from a "continue later" link leads with what came of
      // it, and the step it restores is not the first field's.
      if (!isIframe && form.value?.auto_focus && !paymentReturn.value && !resumeToken.value) focusOnFirstFormElement()
    }

    // A payer coming back to pay is not a new view of the form.
    if (!paymentReturn.value) trackFormView()
  }
})

  // Track form view
let hasViewedForm = false
const trackFormView = () => {
  if (import.meta.client && !form.value?.is_password_protected && !hasViewedForm) {
    hasViewedForm = true
    nextTick(() => {
      // Best-effort counter. A page restored from an earlier visit can hydrate a
      // form whose refetch has since come back unavailable; neither that nor a
      // failed request is something to report.
      if (!form.value?.slug || formErrorStatus.value) return
      formsApi.view(form.value.slug).catch(() => {})
    })
  }
}

onBeforeRouteLeave(() => {
  appStore.showFeatureBaseButton()
  document.body.classList.remove('public-page')
  crisp.showChat()
  disableDarkMode()
  clearHiddenHtmlClass()
  if (locale.value !== previousLocale) setLocale(previousLocale)
})

const pageMeta = computed(() => {
  if (form.value?.features?.seo_meta && form.value.seo_meta) {
    return form.value.seo_meta
  }
  return {}
})

const formSeo = computed(() => resolveFormSeo({
  ...form.value,
  seo_meta: pageMeta.value,
}, {
  appUrl: runtimeConfig.public.appUrl,
  appName: runtimeConfig.public.appName || 'Formy',
  defaultImage: runtimeConfig.public.seo?.defaultOgImage,
}))

// First-party font proxy (server/routes/_font-proxy) — keeps the respondent on
// formy.co.il only, so Israeli content filters (NetFree etc.) that block
// fonts.googleapis.com don't degrade the form's brand font.
const getFontUrl = computed(() => formFontStylesheetUrl(form.value?.font_family))

const headLinks = computed(() => {
  const links = []
  if (getFontUrl.value) {
    links.push({
        rel: 'stylesheet',
        href: getFontUrl.value
    })
  }
  links.push(...homeScreenHead.value.link)
  return links
})

/**
 * Saving this page to the home screen makes an icon for *this form*: its own
 * manifest (opening this exact URL, prefill included), title and icons, in
 * place of the site-wide "Formy" ones from app.vue. Only once a form has
 * loaded — a missing or failing page keeps the site-wide tags and says
 * nothing about a form.
 *
 * The favicon is measured in the browser, because Android only installs an
 * icon of a known size of 144px or more; until then, or if it is smaller, the
 * manifest offers Formy's icons. See lib/forms/form-manifest.js.
 */
const faviconIconSize = ref(null)
const measureFavicon = (favicon) => {
  faviconIconSize.value = null
  if (!import.meta.client || !favicon) return
  const image = new Image()
  image.decoding = 'async'
  image.onload = () => {
    if (formCustomFavicon(form.value) !== favicon) return
    const { naturalWidth: width, naturalHeight: height } = image
    faviconIconSize.value = width === height ? parseManifestIconSize(width) : null
  }
  image.src = favicon
}
watch(() => formCustomFavicon(form.value), measureFavicon)
onMounted(() => measureFavicon(formCustomFavicon(form.value)))

const homeScreenHead = computed(() => (form.value
  ? formHomeScreenHead(form.value, { slug, fullPath: route.fullPath, iconSize: faviconIconSize.value })
  : { link: [], meta: [] }))
    
useOpnSeoMeta({
  title: () => {
    if (form.value) {
      return formSeo.value.title
    }
    // The tab title is the one piece of the page a visitor sees while it is
    // still failing, and it is what gets screenshotted into a WhatsApp reply.
    // Marketing copy there reads as if they landed on the wrong site.
    if (formMaintenance.value) {
      return t('forms.maintenance.title')
    }
    if (formUnavailable.value) {
      return 'הטופס לא נטען'
    }
    if (formNotPublished.value) {
      return formNotPublished.value.canEdit ? 'הטופס עדיין בטיוטה' : 'הטופס עוד לא פתוח למילוי'
    }
    if (formNotFound.value) {
      return 'הטופס לא נמצא'
    }
    return 'צרו טפסים מרהיבים'
  },
  // Only a loaded form has a description; the not-found and unavailable
  // states emit none (and never the branding credit, which a white-label
  // custom domain must not show).
  description: () => (form.value ? formSeo.value.description : null) || null,
  canonical: () => form.value ? formSeo.value.shareUrl : false,
  ogLocale: () => resolveFormSeoLocale(documentLanguage.value, form.value?.language),
  ogImage: () => formSeo.value.image,
  robots: () => formSeo.value.indexable ? null : 'noindex, nofollow',
}, true)

/**
 * A form set to dark is themed server-side so the very first paint is already
 * dark. The class goes on <body>, not <html>: plugins/force-light.client.ts
 * strips `dark` off <html> to keep the admin shell light, so server-rendering
 * it there meant the page was dark until hydration and then briefly light
 * again. <body> is what the client themes too, so the markup the server sends
 * is the markup the client keeps.
 *
 * A form that follows the device can only be themed in the browser, and a
 * transparent one is only see-through inside a frame. The server sends those
 * an inline script at the top of <body> that settles both before the first
 * paint (see `publicFormCanvasScript`). It is server-only: in the browser
 * `handleDarkMode` and `handleTransparentMode` already own both.
 */
const getBodyClass = computed(() => ({
  dark: form.value?.dark_mode === 'dark',
}))

const canvasScript = computed(() => (import.meta.server && form.value)
  ? publicFormCanvasScript({
    followsDevice: form.value.dark_mode === 'auto',
    transparent: !!form.value.transparent_background,
  })
  : null)

// A form that offers "continue later" can be opened from an emailed link,
// which only the browser sees: this marks the page before the first paint, so
// the notice that opens the draft has its room from the start
// (`resumeLinkMarkScript`). A form behind a password opens the draft after it.
const resumeLinkScript = computed(() => (import.meta.server
  && form.value?.offers_save_for_later === true && !form.value.is_password_protected)
  ? resumeLinkMarkScript()
  : null)

// Concatenate workspace and form custom code (workspace first, then form)
// Only when actually injecting into head tag
const effectiveCustomCode = computed(() => {
  const workspaceSettings = form.value?.workspace?.settings || {}
  const workspaceCode = workspaceSettings.custom_code || ''
  const formCode = form.value?.custom_code || ''
  
  if (!workspaceCode && !formCode) return null
  
  return (workspaceCode + '\n' + formCode).trim()
})

const effectiveCustomCss = computed(() => {
  const workspaceSettings = form.value?.workspace?.settings || {}
  const workspaceCss = workspaceSettings.custom_css || ''
  const formCss = form.value?.custom_css || ''
  
  if (!workspaceCss && !formCss) return null
  
  return (workspaceCss + '\n' + formCss).trim()
})

const sdkBridgeEnabled = useFeatureFlag('upstream_v2.sdk_bridge', false)
const shouldLoadLocalSdk = computed(() => sdkBridgeEnabled && !!effectiveCustomCode.value && !shouldSkipCustomSurfaceCode(form.value))

useHead({
  htmlAttrs: {
    dir: () => documentDirection.value,
    lang: () => documentLanguage.value
  },
  bodyAttrs: {
    class: () => getBodyClass.value
  },
  titleTemplate: (titleChunk) => {
    if (form.value) {
      return titleChunk
    }
    const appName = runtimeConfig.public.appName || 'Formy'
    return titleChunk ? `${titleChunk} - ${appName}` : appName
  },
  link: headLinks,
  meta: computed(() => homeScreenHead.value.meta),
  script: computed(() => {
    // Deferred: the resizer only answers a parent frame that embeds the form,
    // and that parent re-sends its init once the child reports ready, so it
    // has no reason to hold up the first paint of every form, framed or not.
    const scripts = [{ src: '/widgets/iframeResizer.contentWindow.min.js', defer: true }]
    if (shouldLoadLocalSdk.value) {
      scripts.unshift({ src: '/widgets/formy-local.js' })
    }
    if (canvasScript.value) {
      scripts.push({ key: 'formy-public-canvas', tagPosition: 'bodyOpen', innerHTML: canvasScript.value })
    }
    if (resumeLinkScript.value) {
      scripts.push({ key: 'formy-resume-link', tagPosition: 'bodyOpen', innerHTML: resumeLinkScript.value })
    }
    return scripts
  }),
  style: computed(() => (effectiveCustomCss.value && !shouldSkipCustomSurfaceCode(form.value)) ? [
    { key: 'custom-css', textContent: effectiveCustomCss.value }
  ] : [])
})

definePageMeta({
  layout: 'empty'
})
</script>
