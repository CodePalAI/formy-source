<template>
  <section
    class="@container"
    :class="embedded ? null : 'rounded-2xl border border-ink-100/80 bg-white p-5 shadow-sm sm:p-6'"
    :aria-labelledby="embedded ? undefined : 'home-screen-shortcut-title'"
    data-testid="share-home-screen"
  >
    <!--
      Laid out by its own width, not the viewport's: the share page puts it in
      a narrow column on tablets, where a viewport breakpoint would set the QR
      code on top of the tabs.
      Embedded, it sits inside a section that already names and explains it.
    -->
    <template v-if="!embedded">
      <h2
        id="home-screen-shortcut-title"
        class="text-lg font-semibold text-ink-900"
      >
        {{ t('forms.share.home_screen.title') }}
      </h2>
      <p class="mt-1 max-w-2xl text-sm leading-6 text-pretty text-ink-500">
        {{ t('forms.share.home_screen.description') }}
      </p>
    </template>

    <div
      class="flex flex-col gap-6 @xl:flex-row @xl:items-start @xl:justify-between"
      :class="embedded ? null : 'mt-5'"
    >
      <div class="min-w-0 flex-1">
        <!--
          The two phones save an icon in different menus, so the steps are
          tabs rather than one list that mixes both. The reader's own phone is
          picked for them when it can be told; arrows follow reading order.
        -->
        <div
          class="flex w-full gap-1 rounded-xl bg-ink-100 p-1 @sm:inline-flex @sm:w-auto"
          role="tablist"
          :aria-label="t('forms.share.home_screen.platforms_label')"
          @keydown="onTabKeydown"
        >
          <button
            v-for="platform in platforms"
            :id="tabId(platform.key)"
            :key="platform.key"
            :ref="(el) => setTabRef(el, platform.key)"
            type="button"
            role="tab"
            :aria-selected="activePlatform === platform.key"
            :aria-controls="panelId(platform.key)"
            :tabindex="activePlatform === platform.key ? 0 : -1"
            class="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-5 text-sm font-medium t-fast @sm:flex-none"
            :class="activePlatform === platform.key
              ? 'bg-white text-ink-900 shadow-xs'
              : 'text-ink-600 hover:text-ink-900'"
            :data-testid="`home-screen-tab-${platform.key}`"
            @click="chooseTab(platform.key)"
          >
            <UIcon
              :name="platform.icon"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{{ platform.label }}</span>
          </button>
        </div>

        <div
          v-for="platform in platforms"
          v-show="activePlatform === platform.key"
          :id="panelId(platform.key)"
          :key="platform.key"
          role="tabpanel"
          :aria-labelledby="tabId(platform.key)"
          tabindex="0"
          class="mt-4 rounded-lg"
          :data-testid="`home-screen-panel-${platform.key}`"
        >
          <ol
            role="list"
            class="space-y-3"
          >
            <li
              v-for="(step, index) in platform.steps"
              :key="step"
              class="flex items-start gap-3"
            >
              <span
                class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold tabular-nums text-brand-700"
                aria-hidden="true"
              >{{ index + 1 }}</span>
              <span class="min-w-0 text-sm leading-7 text-ink-700">
                <template v-if="step === 'open'">
                  <!-- Before the device is known (server render), the
                       viewport decides; afterwards, the device does. -->
                  <i18n-t
                    v-if="deviceKind !== 'desktop'"
                    keypath="forms.share.home_screen.step_open"
                    tag="span"
                    :class="deviceKind === null ? 'md:hidden' : null"
                  >
                    <template #browser>
                      <bdi
                        dir="ltr"
                        class="font-medium text-ink-900"
                      >{{ platform.browser }}</bdi>
                    </template>
                  </i18n-t>
                  <i18n-t
                    v-if="deviceKind !== 'handheld'"
                    keypath="forms.share.home_screen.step_scan"
                    tag="span"
                    :class="deviceKind === null ? 'hidden md:inline' : null"
                  >
                    <template #browser>
                      <bdi
                        dir="ltr"
                        class="font-medium text-ink-900"
                      >{{ platform.browser }}</bdi>
                    </template>
                  </i18n-t>
                </template>
                <i18n-t
                  v-else
                  :keypath="`forms.share.home_screen.${step}`"
                  tag="span"
                >
                  <template #share>
                    <span class="home-screen-key"><UIcon
                      name="i-lucide-share"
                      class="size-3.5"
                      aria-hidden="true"
                    /></span>
                  </template>
                  <template #more>
                    <span class="home-screen-key"><UIcon
                      name="i-lucide-ellipsis"
                      class="size-3.5"
                      aria-hidden="true"
                    /></span>
                  </template>
                  <template #menu>
                    <span class="home-screen-key"><UIcon
                      name="i-lucide-ellipsis-vertical"
                      class="size-3.5"
                      aria-hidden="true"
                    /><span class="sr-only">{{ t('forms.share.home_screen.menu_label') }}</span></span>
                  </template>
                </i18n-t>
              </span>
            </li>
          </ol>
        </div>

        <p class="mt-4 max-w-xl text-sm leading-6 text-pretty text-ink-600">
          {{ t('forms.share.home_screen.result') }}
        </p>

        <div class="mt-4 flex flex-col gap-2 @sm:flex-row @sm:flex-wrap">
          <UButton
            v-if="deviceKind !== 'desktop'"
            :to="shareUrl"
            target="_blank"
            rel="noopener noreferrer"
            external
            color="primary"
            icon="i-lucide-external-link"
            class="min-h-11 justify-center"
            :class="deviceKind === null ? 'md:hidden' : null"
            data-testid="home-screen-open-form"
            @click="track('open_form')"
          >
            {{ t('forms.share.home_screen.open_form') }}
            <span class="sr-only"> ({{ t('forms.opens_in_new_tab') }})</span>
          </UButton>
          <UButton
            :to="whatsAppUrl"
            target="_blank"
            rel="noopener noreferrer"
            external
            color="neutral"
            variant="outline"
            icon="i-bxl-whatsapp"
            class="min-h-11 justify-center"
            data-testid="home-screen-whatsapp"
            @click="track('whatsapp')"
          >
            {{ t('forms.share.home_screen.whatsapp_cta') }}
            <span class="sr-only"> ({{ t('forms.opens_in_new_tab') }})</span>
          </UButton>
        </div>
      </div>

      <figure
        v-if="deviceKind !== 'handheld'"
        class="shrink-0 flex-col items-center gap-2 self-center @xl:self-start"
        :class="deviceKind === null ? 'hidden md:flex' : 'flex'"
        data-testid="home-screen-qr"
      >
        <div class="rounded-xl bg-ink-50 p-3">
          <img
            v-if="qrDataUrl"
            :src="qrDataUrl"
            :alt="t('forms.share.home_screen.qr_alt')"
            width="152"
            height="152"
            class="block size-38 rounded-lg bg-white"
          >
          <div
            v-else
            class="size-38 rounded-lg bg-white"
            aria-hidden="true"
          />
        </div>
        <figcaption class="text-xs text-ink-500">
          {{ t('forms.share.home_screen.qr_caption') }}
        </figcaption>
      </figure>
    </div>

    <div class="mt-6 space-y-4 border-t border-ink-100 pt-4">
      <div class="flex items-start gap-3">
        <UIcon
          name="i-lucide-user-round-pen"
          class="mt-1 size-5 shrink-0 text-brand-600"
          aria-hidden="true"
        />
        <div class="min-w-0">
          <p class="max-w-2xl text-sm leading-6 text-pretty text-ink-600">
            <strong class="font-semibold text-ink-900">{{ t('forms.share.home_screen.personal_title') }}</strong>
            {{ t('forms.share.home_screen.personal_body') }}
          </p>
          <UButton
            variant="link"
            color="primary"
            class="-ms-2.5 min-h-11 px-2.5 font-semibold"
            icon="i-heroicons-link"
            data-testid="home-screen-personal-link"
            @click="openPrefill"
          >
            {{ t('forms.share.home_screen.personal_cta') }}
          </UButton>
        </div>
      </div>
      <div class="flex items-start gap-3">
        <UIcon
          name="i-lucide-info"
          class="mt-1 size-5 shrink-0 text-ink-500"
          aria-hidden="true"
        />
        <p class="max-w-2xl text-sm leading-6 text-pretty text-ink-600">
          {{ t('forms.share.home_screen.regenerate_note') }}
        </p>
      </div>
    </div>
  </section>
</template>

<script setup>
import QRCode from 'qrcode'
import { buildWhatsAppShareUrl } from '~/lib/forms/share-links.js'
import { detectPhonePlatform, HOME_SCREEN_PLATFORMS } from '~/lib/forms/home-screen-shortcut.js'

const props = defineProps({
  form: { type: Object, required: true },
  // The link as the share card builds it, so the icon keeps the same
  // settings (auto-submit) the owner chose there.
  shareUrl: { type: String, required: true },
  // Inside a share-page disclosure that supplies the heading and the card.
  embedded: { type: Boolean, default: false },
})

const emit = defineEmits(['open-prefill'])

const { t } = useI18n()
const { isRtl } = useAppDirection()
const { logEvent } = useAmplitude()

const STEPS = {
  ios: ['open', 'ios_share', 'ios_add', 'ios_confirm'],
  android: ['open', 'android_menu', 'android_add', 'android_confirm'],
}

const platforms = computed(() => [
  {
    key: 'ios',
    label: t('forms.share.home_screen.platform_ios'),
    icon: 'i-bxl-apple',
    browser: 'Safari',
    steps: STEPS.ios,
  },
  {
    key: 'android',
    label: t('forms.share.home_screen.platform_android'),
    icon: 'i-bxl-android',
    browser: 'Chrome',
    steps: STEPS.android,
  },
])

const activePlatform = ref(HOME_SCREEN_PLATFORMS[0])
// `null` until mounted: the server cannot see the device, so the markup falls
// back to the viewport (QR on wide screens, an "open" button on narrow ones).
const deviceKind = ref(null)

const tabId = key => `home-screen-tab-${key}`
const panelId = key => `home-screen-panel-${key}`

const tabRefs = {}
const setTabRef = (el, key) => {
  if (el) tabRefs[key] = el
}

const track = (action) => {
  logEvent('form_home_screen_click', {
    form_id: props.form.id,
    form_slug: props.form.slug,
    action,
    platform: activePlatform.value,
  })
}

const chooseTab = (key) => {
  if (activePlatform.value === key) return
  activePlatform.value = key
  track('platform_tab')
}

const onTabKeydown = (event) => {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const order = HOME_SCREEN_PLATFORMS
  const index = order.indexOf(activePlatform.value)
  const forward = isRtl.value ? 'ArrowLeft' : 'ArrowRight'
  const next = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? order.length - 1
      : (index + (event.key === forward ? 1 : -1) + order.length) % order.length
  chooseTab(order[next])
  nextTick(() => tabRefs[order[next]]?.focus())
}

const openPrefill = () => {
  track('prefill_tip')
  emit('open-prefill')
}

const whatsAppUrl = computed(() => buildWhatsAppShareUrl(t('forms.share.home_screen.whatsapp_message', {
  title: props.form.title,
  url: props.shareUrl,
})))

const qrDataUrl = ref(null)
let qrFor = null
const renderQr = () => {
  if (deviceKind.value === 'handheld' || !props.shareUrl) return
  const url = props.shareUrl
  qrFor = url
  QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: 'M' })
    .then((dataUrl) => {
      if (qrFor === url) qrDataUrl.value = dataUrl
    })
    .catch(() => {
      if (qrFor === url) qrDataUrl.value = null
    })
}
watch(() => props.shareUrl, renderQr)

onMounted(() => {
  const platform = detectPhonePlatform({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
  })
  if (platform) activePlatform.value = platform
  deviceKind.value = platform ? 'handheld' : 'desktop'
  renderQr()
})
</script>

<style scoped>
/* A drawn key: the button the step names, as it looks in the browser. */
.home-screen-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  margin-inline: 0.125rem;
  vertical-align: middle;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.375rem;
  background: #fff;
  color: var(--color-ink-700);
  translate: 0 -0.0625rem;
}
</style>
