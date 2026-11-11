// @vitest-environment nuxt
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import NativeAudioPlayer from '~/components/forms/heavy/components/NativeAudioPlayer.vue'
import EmbedMedia from '~/components/forms/heavy/components/EmbedMedia.vue'

const global = {
  mocks: {
    $t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${Object.values(params).join('/')}` : key,
  },
  stubs: { Icon: true },
}

function mountPlayer(props: Record<string, unknown> = {}) {
  return mount(NativeAudioPlayer, {
    props: { src: 'https://example.test/first.mp3', ...props },
    global,
  })
}

describe('NativeAudioPlayer', () => {
  it('unmutes the native audio element when the source changes', async () => {
    const wrapper = mountPlayer()
    const audio = wrapper.get('audio').element as HTMLAudioElement

    audio.muted = true
    await wrapper.setProps({ src: 'https://example.test/second.mp3' })

    expect(audio.muted).toBe(false)
    expect(wrapper.get('button[aria-label="audio_player.mute"]').exists()).toBe(true)
  })

  /**
   * The block wrapper follows the form direction, but the transport itself
   * must not mirror: a seek bar maps elapsed → remaining time, not reading
   * order. Pinning it is what keeps "0:00" on the left and `1:05` from
   * rendering as `05:1` inside a Hebrew form.
   */
  it('pins the transport row to LTR so the seek bar does not mirror in RTL forms', () => {
    const wrapper = mountPlayer()

    expect(wrapper.element.getAttribute('dir')).toBe('ltr')
  })

  it('labels its controls through i18n rather than hardcoded English', () => {
    const wrapper = mountPlayer()
    const labels = wrapper.findAll('[aria-label]').map(el => el.attributes('aria-label'))

    expect(labels).toContain('audio_player.play')
    expect(labels).toContain('audio_player.mute')
    expect(labels).toContain('audio_player.seek')
  })

  it('reports the playback position to screen readers', () => {
    const wrapper = mountPlayer()

    expect(wrapper.get('input[type="range"]').attributes('aria-valuetext'))
      .toBe('audio_player.position:0:00/0:00')
  })

  it('disables seeking until a duration is known', () => {
    const wrapper = mountPlayer()

    expect(wrapper.get('input[type="range"]').attributes('disabled')).toBeDefined()
  })

  it('honours the form border radius injected by the renderer', () => {
    const wrapper = mountPlayer({ borderRadius: 'full' })

    expect(wrapper.element.className).toContain('rounded-[20px]')
  })

  /**
   * The <audio> element is server-rendered and starts fetching immediately, so
   * `loadedmetadata` can fire before hydration attaches the listeners. Without
   * an on-mount sync the duration stays 0:00 and the seek bar never enables —
   * which is exactly what happened on the public form before this was fixed.
   */
  it('adopts metadata that resolved before hydration attached the listeners', async () => {
    const durationSpy = vi
      .spyOn(window.HTMLMediaElement.prototype, 'duration', 'get')
      .mockReturnValue(65)

    try {
      const wrapper = mountPlayer()
      await nextTick()

      expect(wrapper.get('input[type="range"]').attributes('disabled')).toBeUndefined()
      expect(wrapper.text()).toContain('1:05')
      expect(wrapper.get('input[type="range"]').attributes('aria-valuetext'))
        .toBe('audio_player.position:0:00/1:05')
    } finally {
      durationSpy.mockRestore()
    }
  })
})

describe('EmbedMedia audio blocks', () => {
  /**
   * An uploaded asset URL carries no recognisable extension, so embedkit
   * cannot classify it. `force-audio` is what keeps an nf-audio block from
   * falling through to the "unsupported media" placeholder.
   */
  it('renders the native player for a source embedkit cannot classify', () => {
    const wrapper = mount(EmbedMedia, {
      props: { src: 'https://example.test/api/open/forms/assets/lesson_abc', forceAudio: true },
      global,
    })

    expect(wrapper.find('audio').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('forms.embed_media_invalid')
  })

  it('localizes the unsupported-media placeholder instead of hardcoding Hebrew', () => {
    const wrapper = mount(EmbedMedia, {
      props: { src: 'not-a-url' },
      global,
    })

    expect(wrapper.text()).toContain('forms.embed_media_invalid')
  })
})
