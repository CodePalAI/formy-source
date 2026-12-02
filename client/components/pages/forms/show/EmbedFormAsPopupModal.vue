<template>
  <div>
    <TrackClick
      name="share_embed_form_popup_click"
      :properties="{
        form_id: form.id,
        form_slug: form.slug,
      }"
    >
      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-chat-bubble-bottom-center-text"
        @click="onOpenClick"
      >
        הטמעה כ-פופאפ
      </UButton>
    </TrackClick>

    <UModal
      v-model:open="isModalOpen"
      :ui="{ content: 'sm:max-w-2xl' }"
      title="הוספת הפופאפ לאתר שלכם"
      :content="{
        onPointerDownOutside: (event) => { if (event.target?.closest('.nf-main')) {return event.preventDefault()}}
      }"
    >
      <template #body>
        <h3 class="text-xl font-semibold mb-2">
          דמו
        </h3>
        <p class="pb-6">
          תצוגה חיה של הפופאפ לטופס שלכם נוספה לעמוד זה.
          <span
            class="font-semibold text-brand-700"
            data-testid="embed-popup-demo-hint"
          >לחצו על הכפתור {{ positionLabel }} כדי לנסות</span>.
        </p>

        <h3 class="border-t text-xl font-semibold mb-2 pt-6">
          איך זה עובד?
        </h3>
        <p>
          הדביקו את קטע הקוד הבא בחלק <b>&lt;head&gt;</b> של האתר שלכם.
        </p>

        <div class="border border-brand-200 bg-brand-50 dark:bg-notion-dark-light rounded-md p-4 mb-5 w-full mx-auto mt-4 select-all">
          <div class="flex items-center">
            <!-- Code reads left to right. In this rtl window the bidi algorithm
                 carried the "<" of "<script" to the far end of the line. -->
            <p
              dir="ltr"
              class="select-all text-brand-600 flex-grow break-all text-start"
              data-testid="embed-popup-code"
            >
              {{ embedPopupCode }}
            </p>
            <div
              class="hover:bg-brand-100 rounded-sm transition-colors cursor-pointer"
              @click="copyToClipboard"
            >
                <Icon 
                  name="heroicons:clipboard-document" 
                  class="h-6 w-6 text-brand-600" 
                />
            </div>
          </div>
        </div>

        <div class="border-t my-4" />
        <VForm size="sm">
          <h3 class="text-xl font-semibold mb-2">
            התאמה אישית
          </h3>
          
          <ColorInput
            v-model="advancedOptions.bgcolor"
            name="bgcolor"
            label="צבע רקע המעגל"
          />
          <TextInput
            v-model="advancedOptions.emoji"
            name="emoji"
            class="mt-4 max-w-xs"
            label="אימוג'י"
            :max-char-limit="2"
          />
          <FlatSelectInput
            v-model="advancedOptions.position"
            name="position"
            class="mt-4 max-w-xs"
            label="מיקום"
            :options="[
              { name: 'למטה מימין', value: 'right' },
              { name: 'למטה משמאל', value: 'left' },
            ]"
          />
          <TextInput
            v-model="advancedOptions.width"
            name="width"
            class="mt-4 max-w-xs"
            label="רוחב מרבי לטופס (פיקסל)"
            native-type="number"
          />
        </VForm>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { ref, computed } from "vue"
import { appUrl } from "~/lib/utils.js"
import TrackClick from "~/components/global/TrackClick.vue"

const { copy } = useClipboard()
const crisp = useCrisp()
const props = defineProps({
  form: { type: Object, required: true },
})

const embedScriptUrl = "/widgets/embed-min.js"
const showEmbedFormAsPopupModal = ref(false)

// Modal state
const isModalOpen = computed({
  get() {
    return showEmbedFormAsPopupModal.value
  },
  set(value) {
    if (!value) {
      onClose()
    }
  }
})

const advancedOptions = ref({
  emoji: "💬",
  position: "right",
  bgcolor: "#3B82F6",
  width: "500",
})

// The widget's `position` is a value ("right" | "left"), never copy: the
// demo hint says where the button is in Hebrew.
const POSITION_LABELS = Object.freeze({
  right: "בפינה הימנית התחתונה",
  left: "בפינה השמאלית התחתונה",
})
const positionLabel = computed(() => POSITION_LABELS[advancedOptions.value.position] || POSITION_LABELS.right)

const shareUrl = computed(() => {
  return props.form.share_url
})
const embedPopupCode = computed(() => {
  const nfData = {
    formurl: shareUrl.value,
    emoji: advancedOptions.value.emoji,
    position: advancedOptions.value.position,
    bgcolor: advancedOptions.value.bgcolor,
    width: advancedOptions.value.width,
  }
  previewPopup(nfData)
  return (
    "<script async data-nf='" +
    JSON.stringify(nfData) +
    "' src='" +
    appUrl(embedScriptUrl) +
    "'></scrip" +
    "t>"
  )
})

onMounted(() => {
  advancedOptions.value.bgcolor = props.form.color
})

const onClose = () => {
  removePreview()
  crisp.showChat()
  showEmbedFormAsPopupModal.value = false
}
const onOpenClick = () => {
  const style = props.form?.presentation_style || 'classic'
  if (style === 'focused') {
    useAlert().warning('מצב חלון קופץ (Popup) אינו נתמך כעת לטפסים במצב מופע ממוקד.')
    return
  }
  showEmbedFormAsPopupModal.value = true
}
const copyToClipboard = () => {
  if (import.meta.server) return
  copy(embedPopupCode.value)
  useAlert().success("הועתק!")
}
const removePreview = () => {
  if (import.meta.server) return
  const oldP = document.head.querySelector("#nf-popup-preview")
  if (oldP) {
    oldP.remove()
  }
  const oldM = document.body.querySelector(".nf-main")
  if (oldM) {
    oldM.remove()
  }
}
const previewPopup = (nfData) => {
  if (import.meta.server) return
  if (!showEmbedFormAsPopupModal.value) {
    return
  }

  // Remove old preview, if there
  removePreview()

  // Hide crisp
  crisp.hideChat()

  // Add new preview
  const el = document.createElement("script")
  el.id = "nf-popup-preview"
  el.async = true
  el.src = embedScriptUrl
  el.setAttribute("data-nf", JSON.stringify(nfData))
  document.head.appendChild(el)
}
</script>
