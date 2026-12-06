<template>
  <!--
    Mounted on the first show(): the clip's data (its captions and chapters
    ride along with the whole catalogue) loads then, not with the create screen.
  -->
  <UModal
    v-if="video"
    v-model:open="open"
    :title="video.title"
    :description="t('forms.create.video.summary')"
    :close="{ 'aria-label': t('common.close'), class: 'max-sm:size-11 max-sm:justify-center' }"
    :ui="{ content: 'sm:max-w-3xl', title: 'text-lg font-semibold text-ink-900', description: 'text-sm leading-6 text-ink-600' }"
  >
    <template #body>
      <div data-testid="create-onboarding-video">
        <HowToVideoPlayer :video="video" :described-by="disclosureId" @play="played" />
        <p :id="disclosureId" class="mt-3 text-sm leading-6 text-ink-600" data-testid="video-ai-disclosure">{{ videoAiDisclosure(video) }}</p>
        <a
          :href="pageUrl"
          target="_blank"
          rel="noopener"
          class="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800"
          data-testid="create-onboarding-video-page"
        >
          {{ t('forms.create.video.page_link') }}
          <span class="sr-only">{{ t('forms.create.video.new_tab') }}</span>
          <UIcon name="i-heroicons-arrow-top-right-on-square" class="size-4" aria-hidden="true" />
        </a>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { ref, shallowRef } from 'vue'
import HowToVideoPlayer from '~/components/pages/videos/HowToVideoPlayer.vue'
import { videoAiDisclosure } from '~/lib/seo/ai-media.js'

/**
 * The AI onboarding clip, in a dialog over the screens a new account starts on.
 *
 * The screen that opens it owns the link (call `show()`), so the link keeps
 * that screen's own styles. The create flow stays where it was underneath:
 * closing the dialog returns to the same step with nothing lost, and nothing
 * loads or plays until the author asks. The links call the clip "a minute
 * long", which how-to-videos.test.ts holds it to.
 */
const props = defineProps({
  /** Where the link sits, for analytics and the watch page's campaign tag. */
  surface: { type: String, required: true },
})

const SLUG = 'create-form-with-ai'
const pageUrl = `/videos/${SLUG}?utm_source=app&utm_medium=create&utm_content=${props.surface}`
const disclosureId = `onboarding-video-disclosure-${props.surface}`

const { t } = useI18n()
const { logEvent } = useAmplitude()

const video = shallowRef(null)
const open = ref(false)
let playLogged = false

function show() {
  logEvent('how_to_video_opened', { slug: SLUG, surface: props.surface })
  playLogged = false
  if (video.value) {
    open.value = true
    return
  }
  import('~/data/seo/how-to-videos')
    .then(({ getHowToVideo }) => {
      video.value = getHowToVideo(SLUG)
      open.value = Boolean(video.value)
    })
    .catch(() => {
      // A chunk that will not load (a deploy mid-session) still gets the
      // author to the clip, on its own page, without leaving this one.
      window.open(pageUrl, '_blank', 'noopener')
    })
}

function played() {
  if (playLogged) return
  playLogged = true
  logEvent('how_to_video_played', { slug: SLUG, surface: props.surface })
}

defineExpose({ show })
</script>
