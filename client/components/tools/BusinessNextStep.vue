<template>
  <section
    v-if="step"
    :id="sectionId"
    class="scroll-mt-24 px-5 py-12 sm:px-6 sm:py-16 lg:px-10"
    :aria-labelledby="headingId"
  >
    <div class="mx-auto max-w-3xl rounded-2xl border border-brand-100 bg-brand-50/40 p-6 sm:p-8">
      <p class="text-sm font-semibold text-brand-700">
        השלב הבא לעסק שלכם
      </p>
      <h2
        :id="headingId"
        class="mt-2 text-2xl font-bold text-ink-950 sm:text-3xl"
      >
        {{ step.heading }}
      </h2>
      <p class="mt-4 text-base leading-7 text-ink-700">
        {{ step.body }}
      </p>
      <div class="mt-6 flex flex-wrap items-center gap-3">
        <NuxtLink
          v-if="signupCta"
          :to="signupCta.to"
          class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
        >
          {{ signupCta.label }}
          <UIcon
            name="i-lucide-arrow-left"
            class="h-4 w-4"
            aria-hidden="true"
          />
        </NuxtLink>
        <NuxtLink
          :to="step.cta.to"
          class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
        >
          {{ step.cta.label }}
        </NuxtLink>
      </div>
    </div>
  </section>
</template>

<script setup>
import { getToolFunnelStep } from '~/data/seo/tool-funnel'

const props = defineProps({
  slug: { type: String, required: true },
})

const sectionId = 'business-next-step'
const headingId = 'business-next-step-heading'

const step = computed(() => getToolFunnelStep(props.slug))

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)

const signupCta = computed(() => {
  const signup = step.value?.signup
  if (!signup) return null
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: signup.ref } }, label: 'יצירת טופס' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: signup.ref } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: signup.ref } }, label: signup.label }
})
</script>
