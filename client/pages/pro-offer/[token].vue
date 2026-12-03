<template>
  <div>
    <div class="flex mt-10 mb-16">
      <div class="w-full md:w-2/3 md:mx-auto md:max-w-lg px-4">
        <div
          v-if="loading"
          class="flex justify-center py-16"
        >
          <Loader class="h-6 w-6" />
        </div>

        <!-- Pending offer: invite to accept -->
        <div
          v-else-if="offer && offer.status === 'pending'"
          class="text-center"
          data-testid="plan-offer-pending"
        >
          <div class="mb-4 flex justify-center text-brand-500">
            <LandingIcon
              name="gem"
              class="h-12 w-12"
            />
          </div>
          <h1 class="mb-3">
            {{ $t('pro_offer.title', { plan: planName }) }}
          </h1>
          <p class="text-neutral-600 mb-2">
            {{ $t('pro_offer.body', { plan: planName, duration: durationLabel }) }}
          </p>
          <p
            v-if="offer.offer_expires_at"
            class="text-sm text-neutral-500 mb-8"
          >
            {{ $t('pro_offer.deadline', { date: formatDate(offer.offer_expires_at) }) }}
          </p>

          <UButton
            :loading="accepting"
            size="lg"
            :label="$t('pro_offer.accept')"
            data-testid="plan-offer-accept"
            @click="accept"
          />
          <p class="text-xs text-neutral-400 mt-4">
            {{ $t('pro_offer.no_charge') }}
          </p>
        </div>

        <!-- Accepted: success -->
        <div
          v-else-if="offer && offer.status === 'accepted'"
          class="text-center"
          data-testid="plan-offer-accepted"
        >
          <div class="mb-4 flex justify-center text-brand-500">
            <LandingIcon
              name="sparkles"
              class="h-12 w-12"
            />
          </div>
          <h1 class="mb-3">
            {{ $t('pro_offer.success_title', { plan: planName }) }}
          </h1>
          <p class="text-neutral-600 mb-2">
            {{ successMessage || $t('pro_offer.success_body', {
              plan: planName,
              duration: durationLabel,
              date: formatDate(offer.access_ends_at),
            }) }}
          </p>
          <p class="text-sm text-neutral-500 mb-8">
            {{ $t('pro_offer.success_reminder') }}
          </p>
          <UButton
            size="lg"
            to="/home"
            :label="$t('pro_offer.go_home')"
            data-testid="plan-offer-go-home"
          />
        </div>

        <!-- Expired / not found -->
        <div
          v-else
          class="text-center"
          data-testid="plan-offer-unavailable"
        >
          <div class="mb-4 flex justify-center text-brand-500">
            <LandingIcon
              name="clock"
              class="h-12 w-12"
            />
          </div>
          <h1 class="mb-3">
            {{ $t('pro_offer.unavailable_title') }}
          </h1>
          <p class="text-neutral-600 mb-8">
            {{ errorMessage || $t('pro_offer.unavailable_body') }}
          </p>
          <UButton
            size="lg"
            variant="outline"
            to="/pricing"
            :label="$t('pro_offer.view_plans')"
          />
        </div>
      </div>
    </div>
    <SiteFooter compact />
  </div>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { readableServerMessage } from '~/lib/server-message.js'
import { isLinkToken, linkTokenSegment } from '~/lib/links/link-token.js'
const route = useRoute()
const { t } = useI18n()
const confetti = useConfetti()
// A re-seal's entitlement write freeze: "billing is being updated", with a retry.
const { notify: notifyBillingUpdating } = useBillingUpdating()
const token = route.params.token
// The router hands over a decoded token, so "..%2Fx" arrives as "../x". A
// token the API could not have minted (Str::random(48)) names no offer: the
// page says so, with the 404 the API would answer, without asking it.
const tokenWellFormed = isLinkToken(token)
if (!tokenWellFormed && import.meta.server) {
  setResponseStatus(useRequestEvent(), 404, 'Not Found')
}

const loading = ref(tokenWellFormed)
const accepting = ref(false)
const offer = ref(null)
const errorMessage = ref("")
const successMessage = ref("")

useOpnSeoMeta({
  title: t("pro_offer.title", { plan: t("pricing.plans.tiers.pro.name") }),
})

/**
 * The plan and length come from the server so the page can never advertise
 * something different from what the token will actually redeem. `plan_name`
 * and `duration_label` are already localised server-side; the fallbacks only
 * matter for an offer row written before grants became tier-aware.
 */
const planName = computed(
  () => offer.value?.plan_name || t("pricing.plans.tiers.pro.name"),
)

const durationLabel = computed(
  () =>
    offer.value?.duration_label ||
    t("pro_offer.duration_days", offer.value?.number_of_days ?? 0, {
      count: offer.value?.number_of_days ?? 0,
    }),
)

const formatDate = (value) => {
  if (!value) return ""
  return formatDateTime(value, "he-IL", {
    year: "numeric",
    month: "long",
    day: "numeric",
  })
}

const loadOffer = async () => {
  if (!tokenWellFormed) {
    offer.value = null
    loading.value = false
    return
  }
  loading.value = true
  try {
    const data = await opnFetch(`/pro-offers/${linkTokenSegment(token)}`)
    offer.value = data.offer
  } catch (error) {
    errorMessage.value = readableServerMessage(error) || ""
    offer.value = null
  } finally {
    loading.value = false
  }
}

const accept = async () => {
  accepting.value = true
  try {
    const data = await opnFetch(`/pro-offers/${linkTokenSegment(token)}/accept`, { method: "POST" })
    offer.value = data.offer
    successMessage.value = data.message || ""
    celebrate()
  } catch (error) {
    if (notifyBillingUpdating(error, { retry: accept })) return
    errorMessage.value = readableServerMessage(error) || ""
    if (error.data?.offer) {
      offer.value = error.data.offer
    }
  } finally {
    accepting.value = false
  }
}

/**
 * Confetti is decoration: a failure inside the plugin must never swallow the
 * fact that the plan was actually activated.
 */
const celebrate = () => {
  if (!import.meta.client) return
  try {
    confetti.play(4000)
  } catch {
    // Ignored on purpose.
  }
}

onMounted(loadOffer)
</script>
