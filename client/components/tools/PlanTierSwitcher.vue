<template>
  <UDropdownMenu
    v-if="isAdmin"
    :items="items"
    :content="{ side: compact ? 'bottom' : 'top', align: 'start' }"
    :ui="{ content: 'w-44' }"
  >
    <UButton
      size="sm"
      :color="isPaid ? 'primary' : 'neutral'"
      variant="outline"
      :icon="tierIcon(currentTier)"
      :loading="isLoading"
      :label="compact ? undefined : label"
      :class="{ 'size-11 justify-center p-0': compact }"
      :trailing-icon="compact ? undefined : 'i-heroicons-chevron-up-down-20-solid'"
      :aria-label="compact ? `${label} - מסלול לבדיקה (מנהל)` : undefined"
      title="מסלול לבדיקה (מנהל)"
    />
  </UDropdownMenu>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { adminApi } from '~/api/admin'

defineProps({
  compact: { type: Boolean, default: false },
})

// Admin-only, on-demand plan switcher for testing plan-gated UX on a real
// account. Backend (`POST /moderator/self/plan-tier`) only ever touches the
// synthetic "manual" grant — real subscriptions/licenses are untouched.
const { user: userQuery, invalidateUser } = useAuth()
const { data: user } = userQuery()
const queryClient = useQueryClient()
const alert = useAlert()
const { t, te } = useI18n()
const { tierOrder } = usePlanMatrix()

const isLoading = ref(false)

// One icon per rung of the ladder so the button reads at a glance which tier
// the account is currently pinned to.
const TIER_ICONS = {
  free: 'i-heroicons-user',
  lite: 'i-heroicons-bolt',
  basic: 'i-heroicons-squares-2x2',
  pro: 'i-heroicons-sparkles',
  enterprise: 'i-heroicons-rocket-launch',
}

const isAdmin = computed(() => Boolean(user.value?.admin))
const currentTier = computed(() => user.value?.plan_tier ?? 'free')
const isPaid = computed(() => currentTier.value !== 'free')
const label = computed(() => tierLabel(currentTier.value))

function tierLabel(tier) {
  const key = `dashboard.workspace.plan_badge.${tier}`
  return te(key) ? t(key) : tier
}

function tierIcon(tier) {
  return TIER_ICONS[tier] || 'i-heroicons-user'
}

async function setTier(tier) {
  if (isLoading.value || tier === currentTier.value) return

  isLoading.value = true
  try {
    const response = await adminApi.setSelfPlanTier({ tier })
    // Refresh the user (plan_tier / is_pro) and workspaces (plan_tier /
    // features) so every plan-gated surface reflects the switch immediately.
    await Promise.all([
      invalidateUser(),
      queryClient.invalidateQueries({ queryKey: ['workspaces'] })
    ])
    alert.success(response?.message || 'המסלול עודכן.')
  } catch (error) {
    alert.error(error?.data?.message || 'לא הצלחנו לעדכן את המסלול.')
  } finally {
    isLoading.value = false
  }
}

const items = computed(() => [
  tierOrder.value.map((tier) => ({
    label: tierLabel(tier),
    icon: tierIcon(tier),
    // Marks where the account currently sits without swapping the item to a
    // checkbox type (which would drop the per-tier leading icon).
    trailingIcon: tier === currentTier.value ? 'i-heroicons-check-20-solid' : undefined,
    onSelect: () => setTier(tier)
  }))
])
</script>
