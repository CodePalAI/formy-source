<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="props.integration"
    :form="form"
  >
    <p class="text-neutral-500 mt-4">
      כל תגובה חדשה לטופס תישלח לתרחיש שלכם ב-Make, ומשם להמשך התהליך.
    </p>

    <text-input
      :form="integrationData"
      name="data.webhook_url"
      class="mt-4"
      native-type="url"
      inputmode="url"
      dir="ltr"
      autocomplete="off"
      autocapitalize="off"
      :spellcheck="false"
      label="כתובת ה-Webhook מ-Make"
      help="הכתובת שמודול Custom webhook מציג ב-Make. היא מתחילה ב-https://hook"
      required
    />

    <div class="mt-6 rounded-lg border border-neutral-200 bg-neutral-50 p-4">
      <h3 class="font-semibold text-sm text-neutral-700">
        איך משיגים את הכתובת?
      </h3>
      <ol class="mt-2 space-y-1.5 list-decimal ps-4 text-xs text-neutral-600">
        <li>
          ב-Make, פתחו תרחיש חדש והוסיפו מודול
          <span
            dir="ltr"
            class="font-mono"
          >Webhooks › Custom webhook</span>.
        </li>
        <li>
          לחצו על
          <span
            dir="ltr"
            class="font-mono"
          >Add</span>, תנו ל-Webhook שם ושמרו.
        </li>
        <li>העתיקו את הכתובת שמוצגת, הדביקו אותה כאן ושמרו.</li>
        <li>
          שלחו תגובת בדיקה לטופס כדי ש-Make ילמד את מבנה הנתונים ויציע את
          השדות למיפוי.
        </li>
      </ol>
    </div>

    <!--
      A row whose data records the flow that created it links out to it.
      Showing it here matters more than it looks: the webhook URL is opaque, so
      an owner staring at an integration they did not set up otherwise has no
      way to find which scenario is sending, short of opening every one.

      Make's own app cannot fill this in — a webhook's attach is handed only
      its own URL and id, with no documented way to learn its scenario — so in
      practice it appears only when something else supplied it on subscribe.
    -->
    <UAlert
      v-if="scenarioUrl"
      class="mt-4"
      color="neutral"
      variant="subtle"
      icon="i-heroicons-link"
      title="החיבור נוצר מתוך Make"
    >
      <template #description>
        <a
          :href="scenarioUrl"
          target="_blank"
          rel="noopener"
          dir="ltr"
          class="text-brand-600 underline break-all"
        >{{ scenarioUrl }}</a>
      </template>
    </UAlert>
  </IntegrationWrapper>
</template>

<script setup>
import IntegrationWrapper from "./components/IntegrationWrapper.vue"

const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  integrationData: { type: Object, required: true },
  formIntegrationId: { type: Number, required: false, default: null },
})

const scenarioUrl = computed(() => {
  const url = props.integrationData?.data?.provider_url
  return typeof url === "string" && url.trim() ? url.trim() : null
})
</script>
