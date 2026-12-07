<template>
  <div
    id="widget_login"
    class="flex flex-col gap-4"
  >
    <p class="text-sm text-neutral-500">
      <a
        href="https://telegram.org"
        target="_blank"
        class="text-primary-500 hover:underline"
      >Telegram</a> היא אפליקציית הודעות מאובטחת הפועלת בכל המכשירים והפלטפורמות. 
      חברו את החשבון כדי לקבל התראות מיידיות בכל פעם שמישהו שולח את הטופס הזה.
    </p>
    <div class="flex justify-center">
      <UButton
        :disabled="!botId"
        icon="i-opnform-mdi-telegram"
        @click.prevent="handleAuth"
      >
        התחברות עם Telegram
      </UButton>
    </div>
  </div>
</template>

<script setup>
defineProps({
  service: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['auth-data'])

const botId = useFeatureFlagRef('services.telegram.bot_id')

const loadTelegramWidget = () => {
  if (!botId.value) return

  const script = document.createElement('script')
  script.async = true
  script.src = 'https://telegram.org/js/telegram-widget.js'
  document.head.appendChild(script)
}

const handleAuth = () => {
  if (window.Telegram?.Login) {
    window.Telegram.Login.auth(
      { bot_id: botId.value, request_access: 'write' },
      (data) => {
        // Include intent for integration flow
        emit('auth-data', { ...data, intent: 'integration' })
      }
    )
  } else {
    useAlert().error('ההתחברות עם Telegram אינה זמינה כרגע.')
  }
}

onMounted(() => {
  loadTelegramWidget()
})
</script>

