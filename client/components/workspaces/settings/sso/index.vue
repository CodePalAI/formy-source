<template>
  <div class="space-y-4">
    <div>
      <h3 class="text-lg font-medium text-neutral-900">SSO</h3>
      <p class="mt-1 text-sm text-neutral-500">
        {{ t('workspaces.settings.sso.description') }}
      </p>
    </div>

    <UAlert
      icon="i-heroicons-information-circle"
      color="info"
      variant="subtle"
      :title="t('plan_limits.scenarios.sso.title')"
      :description="t('plan_limits.scenarios.sso.description')"
      :actions="[{ label: t('plan_limits.scenarios.sso.cta'), onClick: contactTeam }]"
    />
  </div>
</template>

<script setup>
const { t } = useI18n()

const contactTeam = () => {
  useCrisp().openAndShowChat()
}
</script>

