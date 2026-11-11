<template>
  <section>
    <h2 class="text-lg font-semibold text-ink-950">{{ t('mcp.connections_title') }}</h2>
    <!-- The read-only intro stays true whether or not draft authoring is live; /settings/mcp says which applies. -->
    <p class="mt-2 text-sm leading-relaxed text-ink-600">{{ t('mcp.connections_intro_read') }}</p>
    <UButton to="/settings/mcp" external class="mt-5 min-h-11" :label="t('mcp.manage_connections')" />
    <p class="mt-3 text-sm leading-relaxed text-ink-600">{{ t('mcp.plan_limits') }}</p>
  </section>
</template>

<script setup>
const { t } = useI18n()
</script>
