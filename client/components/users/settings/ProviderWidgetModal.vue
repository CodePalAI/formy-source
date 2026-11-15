<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-md' }"
  >
    <template #header>
      <div class="flex items-center justify-center">
        <Icon
          :name="service.icon"
          class="h-8 w-8 text-brand-600"
        />
        <span class="ms-2 font-medium text-ink-800">{{ service.title }}</span>
      </div>
    </template>

    <template #body>
      <div class="surface-panel-soft flex items-center justify-center rounded-xl border border-ink-100/90 p-3">
        <!-- Dynamic component loading based on service -->
        <Suspense v-if="service?.widget_file">
          <component
            :is="widgetComponent"
            v-if="widgetComponent"
            :service="service"
            @auth-data="handleAuthData"
          />
          <template #fallback>
            <div class="flex w-full items-center justify-center p-8">
              <USkeleton class="h-24 w-full" />
            </div>
          </template>
        </Suspense>
      </div>
    </template>

    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        @click="closeModal"
      >
        סגירה
      </UButton>
    </template>
  </UModal>
</template>

<script setup>
import { useComponentRegistry } from "~/composables/components/useComponentRegistry"
import { readableServerMessage } from '~/lib/server-message.js'

const props = defineProps({
  show: Boolean,
  service: Object
})

const oAuth = useOAuth()
const router = useRouter()
const alert = useAlert()
const { getProviderWidget } = useComponentRegistry()
const emit = defineEmits(['close'])

// Modal state
const isOpen = computed({
  get: () => props.show,
  set: (value) => {
    if (!value) {
      emit('close')
    }
  }
})

const closeModal = () => {
  isOpen.value = false
}

// Dynamically compute which widget component to load
const widgetComponent = computed(() => {
  if (!props.service?.widget_file) return null
  return getProviderWidget(props.service.widget_file)
})

// Widget callback mutation
const widgetCallbackMutation = oAuth.widgetCallback()

const handleAuthData = (data) => {
  if (!data) {
    alert.error('האימות נכשלה.')
    return
  }

  // Ensure intent is provided for widget callbacks
  const payload = { ...data, intent: data?.intent || 'integration' }

  widgetCallbackMutation.mutateAsync({ service: props.service.name, data: payload }).then((response) => {
    if (response.intention) {
      router.push(response.intention)
    } else {
      alert.success('החיבור בוצע בהצלחה.')
      emit('close')
      oAuth.fetchOAuthProviders()
    }
  }).catch((error) => {
    alert.error(readableServerMessage(error) || 'האימות נכשלה.')
    oAuth.fetchOAuthProviders()
  })
}
</script>