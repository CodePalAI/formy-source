<template>
  <div :dir="direction">
    <NuxtLayout>
      <div class="flex mt-6">
        <div class="w-full md:w-2/3 md:mx-auto md:max-w-md">
          <img
            :alt="t('errors.illustration_alt')"
            src="/img/icons/plant.png"
            class="w-56 mb-5"
          >

          <h1 class="mb-6 font-semibold text-3xl text-neutral-900">
            {{ errorTitle }}
          </h1>

          <template v-if="isChunkFailure">
            <p class="-mt-3 mb-6 text-base leading-7 text-neutral-600">
              {{ t('errors.chunk_failure_body') }}
            </p>
            <p
              v-if="answersKept"
              class="-mt-3 mb-6 text-base leading-7 text-neutral-600"
              data-testid="chunk-failure-answers-kept"
            >
              {{ t('errors.chunk_failure_answers_kept') }}
            </p>
          </template>
          <p
            v-else-if="isSignedResponseLocked"
            class="-mt-3 mb-6 text-base leading-7 text-neutral-600"
            data-testid="signed-response-locked"
          >
            {{ t('errors.signed_response_locked_body') }}
          </p>
          <template v-else-if="isRetired">
            <p
              class="-mt-3 mb-6 text-base leading-7 text-neutral-600"
              data-testid="retired-page"
            >
              {{ t('errors.retired_body') }}
            </p>
            <div
              v-if="retiredLinks.length"
              class="mb-8"
              data-testid="retired-page-next"
            >
              <p class="mb-2 text-base leading-7 text-neutral-700">
                {{ t('errors.retired_next') }}
              </p>
              <ul class="space-y-1">
                <li
                  v-for="link in retiredLinks"
                  :key="link.href"
                >
                  <a
                    :href="link.href"
                    rel="noopener"
                    class="inline-flex min-h-11 items-center text-base text-blue-700 underline underline-offset-4 hover:text-blue-900"
                  >{{ link.label }}</a>
                </li>
              </ul>
            </div>
          </template>

          <div class="flex flex-col items-start gap-3">
            <UButton
              v-if="!isSupportExcludedRoute(route)"
              variant="outline"
              icon="i-heroicons-chat-bubble-left-right"
              class="min-h-11"
              @click="support.open()"
            >
              {{ t('support.launcher') }}
            </UButton>
            <UButton
              v-if="isChunkFailure"
              size="lg"
              class="min-h-12 w-full justify-center sm:w-auto"
              icon="i-heroicons-arrow-path"
              @click="reloadFromScratch"
            >
              {{ t('errors.chunk_failure_retry') }}
            </UButton>

            <NuxtLink
              :to="{ name: 'index' }"
              class="inline-flex min-h-11 items-center hover:underline text-neutral-700"
            >
              {{ t('errors.go_home') }}
            </NuxtLink>
          </div>
        </div>
      </div>
    </NuxtLayout>
    <ClientOnly>
      <AppProvider>
        <LazySupportWidget />
      </AppProvider>
    </ClientOnly>
  </div>
</template>

<script setup>
import { resolveLocalizedErrorTitle } from '~/lib/mvp-guards.js'
import { isChunkLoadError } from '~/plugins/0.error-handler.client.js'
import { hasKeptAnswers } from '~/lib/forms/typed-before-load.js'
import { isSupportExcludedRoute } from '~/lib/support.js'
import { retiredMarketingPage } from '~/lib/seo/indexability-contract.js'

const props = defineProps({
  error: { type: Object, default: null }
})

const { t } = useI18n()
const { direction } = useAppDirection()
const support = useSupport()
const route = useRoute()

const statusCode = computed(() => String(props.error?.statusCode || 404))

const errorTitle = computed(() => {
  if (isChunkFailure.value) return t('errors.chunk_failure_title')
  if (isSignedResponseLocked.value) return t('errors.signed_response_locked_title')

  return resolveLocalizedErrorTitle(t, statusCode.value)
})

// An old edit link to a response that has since been signed: the server
// refuses the edit, and the page says why instead of a bare "no access".
const isSignedResponseLocked = computed(() => props.error?.data?.code === 'signed_response_locked')

// A page we removed on purpose (RETIRED_MARKETING_PAGES): the server answers
// 410, and the page sends the reader to the authority that does its job. It
// reads the error's own URL, since useRoute() can fall back to "/".
const isRetired = computed(() => statusCode.value === '410')
const retiredLinks = computed(() => {
  if (!isRetired.value) return []
  return retiredMarketingPage(props.error?.url || route.path)?.next || []
})

// A failed chunk is the one error here the visitor can actually fix, and
// "go home" is the wrong offer -- it throws away the form they came to fill.
const isChunkFailure = computed(() => isChunkLoadError(props.error))

// The chunk recovery kept what the respondent typed into the form this page
// replaced (lib/forms/typed-before-load.js); loading again brings it back.
// Read once mounted: it lives in this tab's storage, which the server never sees.
const answersKept = ref(false)
onMounted(() => {
  answersKept.value = isChunkFailure.value && hasKeptAnswers()
})

function reloadFromScratch() {
  // The reload guard exists to stop loops; an explicit tap is not a loop, so
  // clear it and let this attempt through.
  try {
    window.sessionStorage?.removeItem('formy:chunk-recovery')
    window.sessionStorage?.removeItem('nuxt:reload')
  } catch {
    // Storage unavailable; the reload below still works.
  }
  window.location.reload()
}

// Only a response the server sent as an error (a real 4xx/5xx) is kept out of
// the index. The same component also renders when something fails in the
// browser -- a chunk that did not load, a hydration error, a failed fetch --
// on a page the server rendered and answered 200. A crawler's renderer hits
// those too, and a noindex there dropped good pages from Google. The flag is
// set while rendering on the server, travels in the payload, and is cleared
// once the error is dismissed so a later in-browser error starts from false.
const isServerErrorResponse = useState('formy:server-error-response', () => import.meta.server)
onBeforeUnmount(() => {
  isServerErrorResponse.value = false
})

useOpnSeoMeta({
  title: errorTitle,
  // Failed route resolution can leave useRoute() at "/". An error is not a
  // duplicate of the homepage and must not publish that fallback canonical.
  canonical: false,
  noindex: isServerErrorResponse,
})
</script>
