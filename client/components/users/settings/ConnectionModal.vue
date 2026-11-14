<template>
  <UModal
    v-model:open="isOpen"
    @close="closeModal"
  >
    <template #header>
      <div class="flex items-center w-full gap-4 px-2">
        <h2 class="text-lg font-semibold text-ink-900">
          חיבור חשבון
        </h2>
      </div>
    </template>

    <template #body>
      <div v-if="loading" class="surface-panel-soft rounded-xl border border-ink-100/90 py-8 text-center">
        <Loader class="h-8 w-8 mx-auto mb-4" />
        <h3 class="text-lg font-medium text-ink-900 mb-2">
          מחבר את החשבון שלכם...
        </h3>
        <p class="text-sm text-ink-500">
          השלימו את האימות בלשונית החדשה שנפתחה.
        </p>
      <UButton
        color="neutral"
        variant="outline"
        label="ביטול"
        class="mt-4"
        @click="loading = false"
      />
      </div>
      <div
        v-else
        class="flex flex-wrap gap-2"
      >
        <div
          v-for="service in services"
          :key="service.name"
          role="button"
          class="surface-panel-soft border border-ink-100/90 rounded-xl transition-colors p-4 pb-2 items-center justify-center w-[170px] h-[110px] flex flex-col relative"
          :class="{
            'hover:border-brand-300 hover:bg-brand-50/40 group cursor-pointer': service.enabled,
            'cursor-not-allowed opacity-65': !service.enabled,
          }"
          @click="connect(service)"
        >
          <div class="flex justify-center">
            <div class="h-10 w-10 text-ink-500 group-hover:text-brand-600 transition-colors flex items-center">
              <Icon
                :name="service.icon"
                class=""
                size="40px"
              />
            </div>
          </div>

          <div class="flex-grow flex items-center">
            <div class="text-ink-500 font-medium text-sm text-center">
              {{ service.title }}
            </div>
          </div>
        </div>
      </div>
    </template>
  </UModal>

  <!-- Add widget modal -->
  <UsersSettingsProviderWidgetModal
    v-if="showWidgetModal"
    :show="showWidgetModal"
    :service="selectedService"
    @close="showWidgetModal = false"
  />
</template>

<script setup>
import { WindowMessageTypes, useWindowMessage } from '~/composables/useWindowMessage'

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close'])

const oAuth = useOAuth()
// Connectable providers only. `oAuth.services` also carries sign-in-only
// entries (Facebook) so the Connections list can render an icon and a title for
// rows those sign-ins create; offering one as a tile here would post
// `intent: 'integration'` and come straight back as a 400.
const services = oAuth.connectableServices
const loading = ref(false)
const showWidgetModal = ref(false)
const selectedService = ref(null)
const alert = useAlert()
const windowMessage = useWindowMessage(WindowMessageTypes.OAUTH_PROVIDER_CONNECTED)


// Listen for OAuth completion to close modal and refresh
onMounted(() => {  
  windowMessage.listen((_event) => {
    // OAuth connection completed, close modal and refresh
    loading.value = false
    closeModal()
    alert.success('החשבון חובר בהצלחה!')
  }, {
    useMessageChannel: false,
    acknowledge: false
  })
})

// Modal state
const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('close', value)
})

// Methods
const closeModal = () => {
  isOpen.value = false
}

function connect(service) {
  if (!service.enabled) {
    useAlert().error('השירות הזה אינו מופעל. נא לפנות לתמיכה.')
    return
  }

  if (service.auth_type === 'widget') {
    emit('close')
    selectedService.value = service
    showWidgetModal.value = true
  } else {
    // Open OAuth flow in new tab to avoid losing current page
    loading.value = true
    oAuth.connect(service.name, false, true, true)
  }
}
</script>