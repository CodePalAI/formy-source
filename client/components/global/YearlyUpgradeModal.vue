<template>
  <UModal
    v-model:open="isModalOpen"
    :close="false"
    :dismissible="false"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div class="text-center py-2">
        <Transition
          appear
          enter-active-class="transition-all duration-500 ease-out"
          enter-from-class="opacity-0 scale-75 -translate-y-4"
          enter-to-class="opacity-100 scale-100 translate-y-0"
        >
          <div
            class="inline-flex items-center gap-1.5 bg-gradient-to-r from-green-100 to-emerald-100 text-green-700 px-4 py-1.5 rounded-full text-xs font-semibold mb-6 shadow-sm border border-green-200/50 animate-pulse-subtle"
          >
            <Icon name="heroicons:gift" class="w-4 h-4 animate-bounce-subtle" />
            <span>{{ $t('yearly_upgrade.special_offer') }}</span>
          </div>
        </Transition>

        <Transition
          appear
          enter-active-class="transition-all duration-600 ease-out delay-100"
          enter-from-class="opacity-0 translate-y-4"
          enter-to-class="opacity-100 translate-y-0"
        >
          <h2
            class="text-3xl font-bold text-neutral-900 mb-3"
          >
            {{ $t('yearly_upgrade.title_prefix') }}<span class="text-primary bg-gradient-to-r bg-clip-text">{{ $t('yearly_upgrade.title_highlight') }}</span>{{ $t('yearly_upgrade.title_suffix') }}
          </h2>
        </Transition>

        <Transition
          appear
          enter-active-class="transition-all duration-600 ease-out delay-200"
          enter-from-class="opacity-0 translate-y-4"
          enter-to-class="opacity-100 translate-y-0"
        >
          <p
            class="text-sm text-neutral-600 mb-8"
          >
            {{ $t('yearly_upgrade.subtitle_prefix') }}<span class="text-primary font-bold">{{ $t('yearly_upgrade.subtitle_highlight') }}</span>{{ $t('yearly_upgrade.subtitle_suffix') }}
          </p>
        </Transition>

        <Transition
          appear
          enter-active-class="transition-all duration-700 ease-out delay-300"
          enter-from-class="opacity-0 scale-95"
          enter-to-class="opacity-100 scale-100"
        >
          <div
            class="flex items-center justify-center gap-8 mb-8 pb-8 border-b border-neutral-200"
          >
            <div class="text-center transform transition-all duration-300 hover:scale-105">
              <p class="text-neutral-500 mb-2 text-sm">{{ $t('yearly_upgrade.monthly') }}</p>
              <p class="text-3xl font-semibold text-neutral-900">{{ proMonthlyLabel }}<span class="text-lg">{{ $t('yearly_upgrade.per_month') }}</span></p>
            </div>

            <div class="h-16 w-px bg-gradient-to-b from-transparent via-neutral-200 to-transparent"></div>
            
            <div class="text-center transform transition-all duration-300 hover:scale-105 relative">
              <div class="absolute -top-4 -end-2 bg-green-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full animate-bounce-subtle">
                {{ $t('yearly_upgrade.best_badge') }}
              </div>
              <p class="text-primary mb-2 text-sm font-medium">{{ $t('yearly_upgrade.yearly') }}</p>
              <p class="text-4xl font-bold text-primary bg-gradient-to-r bg-clip-text">{{ proYearlyLabel }}<span class="text-lg">{{ $t('yearly_upgrade.per_month') }}</span></p>
              <p class="text-xs text-neutral-500 mt-1">{{ $t('yearly_upgrade.billed_annually', { amount: proYearlyTotalLabel }) }}</p>
            </div>
          </div>
        </Transition>

        <div class="w-1/2 mx-auto">
          <div class="space-y-3 mb-8 text-start max-w-md mx-auto">
            <TransitionGroup
              appear
              enter-active-class="transition-all duration-500 ease-out"
              enter-from-class="opacity-0 ltr:translate-x-[-20px] rtl:translate-x-[20px]"
              enter-to-class="opacity-100 translate-x-0"
              tag="div"
            >
              <div
                v-for="(benefit, index) in benefits"
                :key="benefit"
                :style="{ transitionDelay: `${400 + index * 100}ms` }"
                class="flex items-center gap-3 group"
              >
                <div class="relative">
                  <Icon
                    name="heroicons:check-circle"
                    class="w-5 h-5 text-primary flex-shrink-0 transform transition-all duration-300 group-hover:scale-110"
                  />
                  <div class="absolute inset-0 bg-primary/20 rounded-full blur-md opacity-0 group-hover:opacity-50 transition-opacity duration-300"></div>
                </div>
                <span class="text-sm text-neutral-700 font-medium">{{ benefit }}</span>
              </div>
            </TransitionGroup>
          </div>

          <Transition
            appear
            enter-active-class="transition-all duration-600 ease-out delay-700"
            enter-from-class="opacity-0 translate-y-6 scale-95"
            enter-to-class="opacity-100 translate-y-0 scale-100"
          >
            <div class="mb-2">
              <UButton
                color="primary"
                size="lg"
                class="transform transition-all duration-300 hover:scale-105 hover:shadow-lg shadow-md"
                :trailing-icon="forwardIcon"
                :loading="loading"
                @click="handleUpgrade"
              >
                {{ $t('yearly_upgrade.upgrade_now') }}
              </UButton>
            </div>
          </Transition>

          <Transition
            appear
            enter-active-class="transition-all duration-500 ease-out delay-800"
            enter-from-class="opacity-0"
            enter-to-class="opacity-100"
          >
            <p
              class="text-xs text-neutral-500 mb-2"
            >
              {{ $t('yearly_upgrade.charge_notice_prefix') }}<span class="font-bold">{{ $t('yearly_upgrade.charge_notice_amount', { amount: proYearlyTotalLabel }) }}</span>{{ $t('yearly_upgrade.charge_notice_suffix') }}
            </p>
          </Transition>
        </div>
      </div>
    </template>
    <template #footer>
      <Transition
        appear
        enter-active-class="transition-all duration-400 ease-out delay-900"
        enter-from-class="opacity-0"
        enter-to-class="opacity-100"
      >
        <div class="flex justify-end w-full">
          <UButton
            color="neutral"
            variant="link"
            class="underline transition-colors duration-200 hover:text-neutral-700"
            :loading="loading"
            @click="closeModal"
          >
            {{ $t('yearly_upgrade.no_thanks') }}
          </UButton>
        </div>
      </Transition>
    </template>
  </UModal>
</template>

<script setup>
import { useStorage } from '@vueuse/core'
import { getStorageArea } from '~/lib/browser/safe-storage'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { readableServerMessage } from '~/lib/server-message.js'

const amplitude = useAmplitude()
const auth = useAuth()
const { data: user } = auth.user()
const { current: workspace } = useCurrentWorkspace()
const { forwardIcon } = useAppDirection()

const { pro, formatPlanPrice } = usePlanMatrix()
const proMonthlyLabel = computed(() => formatPlanPrice(pro.value.monthly))
const proYearlyLabel = computed(() => formatPlanPrice(pro.value.yearly))
const proYearlyTotalLabel = computed(() => formatPlanPrice(Math.round(pro.value.yearly * 12)))

const alert = useAlert()
// A re-seal's entitlement write freeze: "billing is being updated", with a retry.
const { notify: notifyBillingUpdating } = useBillingUpdating()
const loading = ref(false)
const upgradeForm = useForm({})

// Use VueUse's useStorage for reactive localStorage
const lastShownDate = useStorage(
  'yearly_upgrade_modal_last_shown',
  null,
  import.meta.server ? undefined : getStorageArea('local')
)

// Check if enough time has passed since last shown (non-reactive check)
const hasEnoughTimePassed = () => {
  if (!import.meta.client) return false
  if (!lastShownDate.value) return true // Never shown before
  
  const lastShown = new Date(lastShownDate.value)
  const now = new Date()
  const daysSinceLastShown = Math.floor((now - lastShown) / (1000 * 60 * 60 * 24))
  
  // Show if 30 days (1 month) have passed
  return daysSinceLastShown >= 30
}

// Helper function to save the current date when modal is shown
const markModalAsShown = () => {
  lastShownDate.value = new Date().toISOString()
}

// Determine if user is eligible for the modal (without time check)
const isSelfHosted = useFeatureFlagRef('self_hosted')
const isEligibleForModal = computed(() => {
  return import.meta.client && 
    !isSelfHosted.value && 
    workspace.value?.is_admin &&
    workspace.value?.is_pro && 
    !workspace.value?.is_yearly_plan
})

// Modal state - controlled internally
const isModalOpen = ref(false)

// Watch for eligibility - check time only once when becoming eligible
watch(isEligibleForModal, (isEligible) => {
  if (isEligible && hasEnoughTimePassed()) {
    isModalOpen.value = true
    markModalAsShown()
    amplitude.logEvent('yearly_upgrade_modal_viewed', {
      user_id: user.value?.id,
    })
  }
}, { immediate: true })

const { t } = useI18n()
const benefits = computed(() => [
  t('yearly_upgrade.benefit_save'),
  t('yearly_upgrade.benefit_lock'),
  t('yearly_upgrade.benefit_features')
])

const closeModal = () => {
  isModalOpen.value = false
}

const handleUpgrade = async () => {
  loading.value = true
  amplitude.logEvent('yearly_upgrade_button_clicked', {
    user_id: user.value?.id,
  })
  // Set workspace_id at call time to ensure it's current
  upgradeForm.workspace_id = workspace.value?.id
  upgradeForm.post('/subscription/upgrade-to-yearly').then(async (response) => {
    alert.success(response.message)

    // Refetch the user
    await auth.invalidateUser()

    loading.value = false
    closeModal()
  }).catch((error) => {
    loading.value = false
    if (notifyBillingUpdating(error, { retry: handleUpgrade })) return
    let message = readableServerMessage(error) || 'השדרוג למסלול השנתי נכשל. נסו שוב מאוחר יותר.'
    let actions = [{
      label: 'ניהול חיוב',
      icon: 'i-heroicons-arrow-top-right-on-square',
      onclick: () => { window.open('/home?user-settings=billing', '_blank') }
    }]
    alert.error(message, 10000, { actions })
  })
}
</script>

<style scoped>
@keyframes pulse-subtle {
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.8;
  }
}

@keyframes bounce-subtle {
  0%, 100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-3px);
  }
}

.animate-pulse-subtle {
  animation: pulse-subtle 2s ease-in-out infinite;
}

.animate-bounce-subtle {
  animation: bounce-subtle 2s ease-in-out infinite;
}
</style>