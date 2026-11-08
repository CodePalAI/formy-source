<template>
  <!--
    Bot protection, shown to the author as a block.

    It is stored as a form setting rather than as an entry in `properties` (see
    `~/lib/forms/bot-protection`), so it cannot go through OpenFormField. What
    it can do is behave the same: the same hover ring, the same toolbar, the
    same reach for the bin. Before this, the only way to remove it was to
    remember it lived in a settings tab.

    Two actions, not three. There is no drag grip, because the check has to run
    last, and no "add field after", because there is no after.
  -->
  <div
    v-if="isAdminPreview && isBlockVisible"
    :id="`block-${BOT_PROTECTION_TYPE}`"
    data-testid="bot-protection-block"
    class="nffield-wrap group/nffield relative box-border rounded-lg border border-transparent px-2 transition-[box-shadow,background-color,border-color] duration-200 ease-out hover:z-10 hover:bg-blue-50/30 hover:ring-1 hover:ring-inset hover:ring-blue-200/70 focus-within:z-10 focus-within:bg-blue-50/30 focus-within:ring-1 focus-within:ring-inset focus-within:ring-blue-200/70 dark:hover:bg-blue-950/40 dark:hover:ring-blue-900/60 dark:focus-within:bg-blue-950/40 dark:focus-within:ring-blue-900/60"
  >
    <div class="relative mx-auto -m-[1px] w-full max-w-full">
      <div
        class="nffield-toolbar absolute -bottom-1 start-1/2 z-10 translate-y-full opacity-0 pointer-events-none transition-opacity duration-200 ease-out ltr:-translate-x-1/2 rtl:translate-x-1/2 group-hover/nffield:opacity-100 group-hover/nffield:pointer-events-auto group-focus-within/nffield:opacity-100 group-focus-within/nffield:pointer-events-auto lg:bottom-0 lg:top-1 lg:-start-1 lg:translate-y-0 ltr:lg:-translate-x-full rtl:lg:translate-x-full"
      >
        <div
          class="flex items-center gap-0.5 rounded-xl bg-white/95 p-1 shadow-md ring-1 ring-black/5 backdrop-blur-sm lg:flex-col dark:bg-neutral-900/90 dark:ring-white/10"
        >
          <button
            type="button"
            data-testid="bot-protection-settings"
            class="nffield-action group/btn relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 dark:text-neutral-300 transition-[color,background-color,transform] duration-150 ease-out hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60 dark:hover:text-blue-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-neutral-900"
            :aria-label="$t('editor.bot_protection.settings')"
            @click.stop.prevent="openBotProtectionSettings"
          >
            <UTooltip
              arrow
              :text="$t('editor.bot_protection.settings')"
              :content="{ side: tooltipSide }"
              :ui="{ container: 'z-50' }"
            >
              <Icon
                name="heroicons:cog-8-tooth-20-solid"
                class="h-[18px] w-[18px] transition-transform duration-300 ease-out group-hover/btn:rotate-45"
              />
            </UTooltip>
          </button>
          <button
            type="button"
            data-testid="bot-protection-remove"
            class="nffield-action group/btn relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 dark:text-rose-400 transition-[color,background-color,transform] duration-150 ease-out hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-neutral-900"
            :aria-label="$t('editor.bot_protection.remove')"
            @click.stop.prevent="removeBotProtection"
          >
            <UTooltip
              arrow
              :text="$t('editor.bot_protection.remove')"
              :content="{ side: tooltipSide }"
              :ui="{ container: 'z-50' }"
            >
              <Icon
                name="heroicons:trash-20-solid"
                class="h-[18px] w-[18px] transition-transform duration-200 ease-out group-hover/btn:-translate-y-0.5 group-hover/btn:-rotate-6"
              />
            </UTooltip>
          </button>
        </div>
      </div>
      <CaptchaWrapper :form-manager="formManager" />
    </div>
  </div>
  <CaptchaWrapper
    v-else
    :form-manager="formManager"
  />
</template>

<script setup>
import CaptchaWrapper from '~/components/forms/heavy/components/CaptchaWrapper.vue'
import { BOT_PROTECTION_TYPE } from '~/lib/forms/bot-protection'
import { FormMode, createFormModeStrategy } from '~/lib/forms/FormModeStrategy.js'
import { useAppDirection } from '~/composables/useAppDirection'
import { useWorkingFormStore } from '~/stores/working_form'

const props = defineProps({
  formManager: {
    type: Object,
    required: true,
  },
})

const workingFormStore = useWorkingFormStore()

const strategy = computed(
  () => props.formManager?.strategy?.value || createFormModeStrategy(FormMode.LIVE),
)
const isAdminPreview = computed(() => strategy.value?.admin?.showAdminControls || false)

// CaptchaWrapper hides itself on any page that is not the last one — the check
// guards the submission, and only the last page has one. The chrome has to
// follow it: wrapping a widget that rendered nothing leaves an empty box that
// lights up with a cog and a bin on hover, on a page with no captcha in it.
const isBlockVisible = computed(() => {
  if (!props.formManager?.config?.value?.use_captcha) return false
  return props.formManager?.structure?.value?.isLastPage?.value ?? true
})

// Toolbar tooltip points outward from the form area, matching OpenFormField.
const { isRtl } = useAppDirection()
const tooltipSide = computed(() => (isRtl.value ? 'right' : 'left'))

// Provided by FormEditor; absent on any surface that is not the editor, which
// is also where `isAdminPreview` is false, so the button is never reachable.
const openSettings = inject('formy:editor:openSettings', null)

function openBotProtectionSettings() {
  openSettings?.('security')
}

function removeBotProtection() {
  workingFormStore.setBotProtection(false)
}
</script>
