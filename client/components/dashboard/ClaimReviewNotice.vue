<template>
  <!--
    An OAuth sign-in claimed this account while its address was still
    unverified. The claim cut off what it could not trust (password, other
    sign-in methods, tokens, sessions, invites) but kept what is the owner's
    work: workspace members and the forms', payment and invoicing connections.
    This asks the owner to look at those until they say it is all theirs.
    Not a live region, for the same reason as PastDueBanner.
  -->
  <section
    v-if="show"
    class="mb-6 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-4 sm:px-5"
    aria-labelledby="claim-review-notice-title"
    data-testid="claim-review-notice"
  >
    <div class="flex min-w-0 items-start gap-3">
      <span
        class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800"
        aria-hidden="true"
      >
        <UIcon name="i-heroicons-shield-check" class="h-5 w-5" />
      </span>
      <div class="min-w-0">
        <h2 id="claim-review-notice-title" class="text-sm font-semibold text-amber-950">
          {{ t('dashboard.claim_review.title') }}
        </h2>
        <p class="mt-0.5 max-w-[70ch] text-sm leading-6 text-amber-900">
          {{ t('dashboard.claim_review.body') }}
        </p>
      </div>
    </div>
    <div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:ps-12">
      <UButton
        :to="{ path: '/home', query: { 'workspace-settings': 'members' } }"
        color="neutral"
        variant="outline"
        icon="i-heroicons-user-group"
        class="min-h-11 justify-center"
        data-testid="claim-review-members"
      >
        {{ t('dashboard.claim_review.members') }}
      </UButton>
      <UButton
        :to="{ path: '/home', query: { 'workspace-settings': 'payments' } }"
        color="neutral"
        variant="outline"
        icon="i-heroicons-credit-card"
        class="min-h-11 justify-center"
        data-testid="claim-review-payments"
      >
        {{ t('dashboard.claim_review.payments') }}
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        icon="i-heroicons-check"
        class="min-h-11 justify-center"
        :loading="isPending"
        data-testid="claim-review-dismiss"
        @click="dismiss"
      >
        {{ t('dashboard.claim_review.dismiss') }}
      </UButton>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'

const { t } = useI18n()
const auth = useAuth()
const { data: user } = auth.user()
const { mutate, isPending } = auth.acknowledgeClaimReview()

const show = computed(() => user.value?.claim_review_pending === true)

const dismiss = () => mutate()
</script>
