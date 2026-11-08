<template>
  <section class="min-w-0" :aria-label="t('mcp.client_identity')">
    <div class="flex flex-wrap items-start gap-3">
      <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700" aria-hidden="true">
        <Icon name="i-heroicons-puzzle-piece" class="size-6" />
      </span>
      <div class="min-w-0 flex-1">
        <h2 class="break-words text-lg font-semibold text-ink-950"><bdi>{{ client.name }}</bdi></h2>
        <p class="mt-1 text-sm text-ink-600">{{ t('mcp.unverified_client') }}</p>
      </div>
    </div>
    <dl class="mt-4 space-y-3 text-sm">
      <div>
        <dt class="text-ink-500">{{ t('mcp.client_id') }}</dt>
        <dd class="mt-1 break-all font-mono text-xs text-ink-800"><bdi dir="ltr">{{ client.id }}</bdi></dd>
      </div>
      <div v-if="actor">
        <dt class="text-ink-500">{{ t('mcp.acting_as') }}</dt>
        <dd class="mt-1 break-words text-ink-900"><bdi>{{ actor.name }}</bdi> <span class="text-ink-500">(#{{ actor.id }})</span></dd>
      </div>
      <div v-if="resource">
        <dt class="text-ink-500">{{ t('mcp.resource') }}</dt>
        <dd class="mt-1 break-all text-ink-800"><bdi dir="ltr">{{ resource }}</bdi></dd>
      </div>
      <div v-if="callback">
        <dt class="text-ink-500">{{ t('mcp.callback') }}</dt>
        <dd class="mt-1 break-all text-ink-800"><bdi dir="ltr">{{ callback }}</bdi></dd>
      </div>
      <div v-if="client.token_endpoint_auth_method">
        <dt class="text-ink-500">{{ t('mcp.client_type') }}</dt>
        <dd class="mt-1 text-ink-800">
          {{ t(client.token_endpoint_auth_method === 'none' ? 'mcp.public_client' : 'mcp.confidential_client') }}
          <bdi dir="ltr" class="ms-1 font-mono text-xs">({{ client.token_endpoint_auth_method }})</bdi>
        </dd>
      </div>
    </dl>
  </section>
</template>

<script setup>
defineProps({
  client: { type: Object, required: true },
  actor: { type: Object, default: null },
  resource: { type: String, default: '' },
  callback: { type: String, default: '' },
})
const { t } = useI18n()
</script>
