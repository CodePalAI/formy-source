// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

const media = vi.hoisted(() => {
  const readers: Array<{
    active: boolean
    stream: MediaStream | null
    decodeFromConstraints: ReturnType<typeof vi.fn>
    decodeFromStream: ReturnType<typeof vi.fn>
    reset: ReturnType<typeof vi.fn>
  }> = []
  return {
    getUserMedia: vi.fn(),
    webcamStop: vi.fn(),
    decode: vi.fn(),
    capture: vi.fn(),
    readers,
  }
})
vi.mock('webcam-easy', () => ({
  default: class {
    stop = media.webcamStop
    snap = () => 'data:image/png;base64,ZmFrZSBwaG90bw=='
  },
}))
vi.mock('@zxing/library', () => ({
  DecodeHintType: { POSSIBLE_FORMATS: 'formats' },
  BarcodeFormat: {},
  BrowserMultiFormatReader: class {
    active = false
    stream: MediaStream | null = null
    video: HTMLVideoElement | null = null
    decodeFromConstraints = vi.fn((constraints: MediaStreamConstraints, video: HTMLVideoElement) =>
      navigator.mediaDevices.getUserMedia(constraints).then(stream => this.decodeFromStream(stream, video)))
    decodeFromStream = vi.fn((stream: MediaStream, video: HTMLVideoElement) => {
      this.stream = stream
      this.video = video
      video.srcObject = stream
      return media.decode().then(() => { this.active = true })
    })
    reset = vi.fn(() => {
      this.active = false
      this.stream?.getTracks().forEach(track => track.stop())
      this.stream = null
      if (this.video) this.video.srcObject = null
      this.video = null
    })
    constructor() { media.readers.push(this) }
  },
}))
vi.mock('@sentry/core', () => ({ captureException: media.capture }))
const CameraUpload = (await import('~/components/forms/heavy/components/CameraUpload.vue')).default

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function fakeStream() {
  const track = { stop: vi.fn() }
  return { track, getTracks: () => [track] }
}

function mountCamera(barcode = false) {
  const wrapper = mount(CameraUpload, {
    props: { isBarcodeMode: barcode },
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        Loader: true,
        UButton: { template: '<button type="button"><slot /></button>' },
      },
    },
  })
  const video = wrapper.get('video').element as HTMLVideoElement
  Object.defineProperty(video, 'srcObject', { configurable: true, writable: true, value: null })
  vi.spyOn(video, 'play').mockResolvedValue(undefined)
  return { wrapper, video }
}

async function metadataLoaded(video: HTMLVideoElement) {
  await flushPromises()
  video.dispatchEvent(new Event('loadedmetadata'))
  await flushPromises()
}

beforeEach(() => {
  media.getUserMedia.mockReset().mockRejectedValue(new DOMException('Controlled permission denial', 'NotAllowedError'))
  media.webcamStop.mockReset()
  media.decode.mockReset().mockResolvedValue(undefined)
  media.capture.mockReset()
  media.readers.length = 0
  vi.stubGlobal('navigator', {
    userAgent: 'Desktop camera fixture',
    mediaDevices: { getUserMedia: media.getUserMedia },
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('regular camera ownership', () => {
  it('still displays a permission denial without reporting an unexpected exception', async () => {
    const { wrapper } = mountCamera()
    await flushPromises()

    expect(wrapper.vm.cameraPermissionStatus).toBe('blocked')
    expect(wrapper.text()).toContain(translate('forms.cameraUpload.allowCameraPermission'))
    expect(media.capture).not.toHaveBeenCalled()
  })

  it('still stops an active stream when the camera closes', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const { wrapper, video } = mountCamera()
    const stream = fakeStream()
    pending.resolve(stream)
    await metadataLoaded(video)
    expect(wrapper.vm.cameraPermissionStatus).toBe('allowed')
    wrapper.unmount()

    expect(stream.track.stop).toHaveBeenCalled()
    expect(video.srcObject).toBeNull()
  })

  it('stops a stream that is granted after its view was unmounted', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const { wrapper } = mountCamera()
    wrapper.unmount()
    const stream = fakeStream()
    pending.resolve(stream)
    await flushPromises()

    expect(stream.track.stop).toHaveBeenCalledOnce()
    expect(media.capture).not.toHaveBeenCalled()
  })

  it('does not replace a newer camera session with an older permission result', async () => {
    const old = deferred<ReturnType<typeof fakeStream>>()
    const current = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const { wrapper, video } = mountCamera()
    const restarting = wrapper.vm.openCameraUpload()
    const currentStream = fakeStream()
    current.resolve(currentStream)
    await metadataLoaded(video)
    await restarting
    const oldStream = fakeStream()
    old.resolve(oldStream)
    await flushPromises()

    expect(oldStream.track.stop).toHaveBeenCalledOnce()
    expect(video.srcObject).toBe(currentStream)
    expect(currentStream.track.stop).not.toHaveBeenCalled()
  })

  it('stops its stored stream even if the video no longer references it', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const { wrapper, video } = mountCamera()
    const stream = fakeStream()
    pending.resolve(stream)
    await metadataLoaded(video)
    video.srcObject = null
    wrapper.unmount()

    expect(stream.track.stop).toHaveBeenCalledOnce()
  })

  it('ignores a queued video-metadata callback after the view closes', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const { wrapper, video } = mountCamera()
    pending.resolve(fakeStream())
    await flushPromises()
    const loaded = video.onloadedmetadata
    if (!loaded) throw new Error('The camera did not register its metadata handler')
    wrapper.unmount()

    expect(() => loaded.call(video, new Event('loadedmetadata'))).not.toThrow()
  })

  it('reports failed video playback instead of claiming the camera is ready', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const { wrapper, video } = mountCamera()
    vi.mocked(video.play).mockRejectedValue(new DOMException('Controlled playback failure', 'NotSupportedError'))
    const stream = fakeStream()
    pending.resolve(stream)
    await metadataLoaded(video)

    expect(wrapper.vm.cameraPermissionStatus).toBe('unknown')
    expect(stream.track.stop).toHaveBeenCalled()
  })

  it('stops capture immediately after taking a photo without waiting for its parent to unmount', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const { wrapper, video } = mountCamera()
    const stream = fakeStream()
    pending.resolve(stream)
    await metadataLoaded(video)
    wrapper.vm.processCapturedImage()

    expect(wrapper.emitted('uploadImage')).toHaveLength(1)
    expect(stream.track.stop).toHaveBeenCalledOnce()
    expect(wrapper.vm.mediaStream).toBeNull()
  })

  it('offers a close action while permission is pending and stops a subsequent grant', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const { wrapper } = mountCamera()
    const close = wrapper.findAll('button').find(button =>
      button.text() === translate('forms.cameraUpload.closeCamera'))
    expect(close).toBeDefined()
    await close!.trigger('click')
    const stream = fakeStream()
    pending.resolve(stream)
    await flushPromises()

    expect(wrapper.emitted('stopWebcam')).toHaveLength(1)
    expect(stream.track.stop).toHaveBeenCalledOnce()
  })

  it('returns to loading while retrying a denied camera request', async () => {
    const { wrapper, video } = mountCamera()
    await flushPromises()
    expect(wrapper.vm.cameraPermissionStatus).toBe('blocked')
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const retrying = wrapper.vm.openCameraUpload()
    expect(wrapper.vm.cameraPermissionStatus).toBe('loading')
    pending.resolve(fakeStream())
    await metadataLoaded(video)
    await retrying

    expect(wrapper.vm.cameraPermissionStatus).toBe('allowed')
  })

  it('retains the mobile preference fallback when an exact camera is unavailable', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'iPhone',
      mediaDevices: { getUserMedia: media.getUserMedia },
    })
    const facingModes: unknown[] = []
    media.getUserMedia
      .mockImplementationOnce(constraints => {
        facingModes.push(constraints.video.facingMode)
        return Promise.reject(new DOMException('Controlled constraint failure', 'OverconstrainedError'))
      })
      .mockImplementationOnce(constraints => {
        facingModes.push(constraints.video.facingMode)
        return Promise.resolve(fakeStream())
      })
    const { wrapper, video } = mountCamera()
    await metadataLoaded(video)

    expect(facingModes).toEqual([{ exact: 'user' }, 'user'])
    expect(wrapper.vm.cameraPermissionStatus).toBe('allowed')
  })
})

describe('barcode camera ownership', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    media.getUserMedia.mockImplementation(() => Promise.resolve(fakeStream()))
  })

  it('still starts the scanner and resets it on close', async () => {
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(media.readers).toHaveLength(1)
    expect(media.readers[0].active).toBe(true)
    wrapper.unmount()

    expect(media.readers[0].active).toBe(false)
    expect(media.capture).not.toHaveBeenCalled()
  })

  it('does not start a delayed scanner after its view was closed', async () => {
    const { wrapper } = mountCamera(true)
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(600)

    expect(media.readers).toHaveLength(0)
    expect(media.decode).not.toHaveBeenCalled()
  })

  it('resets a reader whose pending camera start finishes after closure', async () => {
    const pending = deferred<void>()
    media.decode.mockReturnValue(pending.promise)
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(media.readers).toHaveLength(1)
    const reader = media.readers[0]
    wrapper.unmount()
    pending.resolve()
    await flushPromises()

    expect(reader.active).toBe(false)
    expect(reader.reset).toHaveBeenCalledTimes(2)
  })

  it('actually switches from the rear scanner camera to the front camera on mobile', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'iPhone',
      mediaDevices: { getUserMedia: media.getUserMedia },
    })
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(media.getUserMedia.mock.calls[0][0].video.facingMode).toBe('environment')
    await wrapper.vm.switchCamera()
    await vi.advanceTimersByTimeAsync(500)

    expect(media.getUserMedia.mock.calls[1][0].video.facingMode).toBe('user')
  })

  it('releases a late scanner grant without waiting for video playback or decoder startup', async () => {
    const permission = deferred<ReturnType<typeof fakeStream>>()
    const decoding = deferred<void>()
    media.getUserMedia.mockReturnValue(permission.promise)
    media.decode.mockReturnValue(decoding.promise)
    const { wrapper, video } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)
    const reader = media.readers[0]
    wrapper.unmount()
    const stream = fakeStream()
    permission.resolve(stream)
    await flushPromises()

    try {
      expect(stream.track.stop).toHaveBeenCalledOnce()
      expect(reader.decodeFromStream).not.toHaveBeenCalled()
      expect(video.srcObject).toBeNull()
    } finally {
      decoding.resolve()
      await flushPromises()
    }
  })

  it('does not let a superseded scanner grant replace or clear the newer video source', async () => {
    const permission = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValueOnce(permission.promise)
    const { wrapper, video } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)
    const oldReader = media.readers[0]
    await wrapper.vm.openCameraUpload()
    await vi.advanceTimersByTimeAsync(500)
    const currentReader = media.readers[1]
    const currentStream = video.srcObject
    expect(currentStream).not.toBeNull()
    const oldStream = fakeStream()
    permission.resolve(oldStream)
    await flushPromises()

    expect(oldStream.track.stop).toHaveBeenCalledOnce()
    expect(oldReader.active).toBe(false)
    expect(currentReader.active).toBe(true)
    expect(video.srcObject).toBe(currentStream)
  })

  it('does not retry or report an explicit scanner permission denial', async () => {
    media.getUserMedia.mockRejectedValue(new DOMException('Controlled denial', 'NotAllowedError'))
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)

    expect(media.getUserMedia).toHaveBeenCalledOnce()
    expect(wrapper.vm.cameraPermissionStatus).toBe('blocked')
    expect(wrapper.vm.mediaStream).toBeNull()
    expect(media.capture).not.toHaveBeenCalled()
  })

  it.each(['NotFoundError', 'OverconstrainedError'])('retains the minimal scanner fallback after %s', async name => {
    media.getUserMedia.mockRejectedValueOnce(new DOMException('Controlled constraint failure', name))
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)

    expect(media.getUserMedia).toHaveBeenCalledTimes(2)
    expect(media.getUserMedia.mock.calls[1][0]).toEqual({ audio: false, video: true })
    expect(wrapper.vm.cameraPermissionStatus).toBe('allowed')
    expect(media.readers[0].active).toBe(true)
    expect(media.capture).not.toHaveBeenCalled()
  })

  it('does not make a fallback request after the scanner view has closed', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia.mockReturnValue(pending.promise)
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)
    wrapper.unmount()
    pending.reject(new DOMException('Controlled constraint failure', 'OverconstrainedError'))
    await flushPromises()

    expect(media.getUserMedia).toHaveBeenCalledOnce()
    expect(media.capture).not.toHaveBeenCalled()
  })

  it('releases a fallback permission grant after its scanner view has closed', async () => {
    const pending = deferred<ReturnType<typeof fakeStream>>()
    media.getUserMedia
      .mockRejectedValueOnce(new DOMException('Controlled constraint failure', 'OverconstrainedError'))
      .mockReturnValueOnce(pending.promise)
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(media.getUserMedia).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    const stream = fakeStream()
    pending.resolve(stream)
    await flushPromises()

    expect(stream.track.stop).toHaveBeenCalledOnce()
    expect(media.readers[0].decodeFromStream).not.toHaveBeenCalled()
    expect(media.capture).not.toHaveBeenCalled()
  })

  it('surfaces a denied fallback instead of starting another request', async () => {
    media.getUserMedia
      .mockRejectedValueOnce(new DOMException('Controlled constraint failure', 'NotFoundError'))
      .mockRejectedValueOnce(new DOMException('Controlled denial', 'NotAllowedError'))
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)

    expect(media.getUserMedia).toHaveBeenCalledTimes(2)
    expect(wrapper.vm.cameraPermissionStatus).toBe('blocked')
    expect(media.capture).not.toHaveBeenCalled()
  })

  it('still emits current scans but ignores a result from a superseded reader', async () => {
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)
    const oldCallback = media.readers[0].decodeFromStream.mock.calls[0][2]
    oldCallback({ text: 'first-owned-code' })
    await wrapper.vm.openCameraUpload()
    await vi.advanceTimersByTimeAsync(500)
    oldCallback({ text: 'stale-code' })
    const currentCallback = media.readers[1].decodeFromStream.mock.calls[0][2]
    currentCallback({ text: 'current-owned-code' })

    expect(wrapper.emitted('barcodeDetected')).toEqual([
      ['first-owned-code'], ['current-owned-code'],
    ])
  })

  it('releases media and reports an unexpected decoder failure', async () => {
    const stream = fakeStream()
    const error = new Error('Controlled unexpected decoder failure')
    media.getUserMedia.mockResolvedValue(stream)
    media.decode.mockRejectedValue(error)
    const { wrapper } = mountCamera(true)
    await vi.advanceTimersByTimeAsync(500)

    expect(stream.track.stop).toHaveBeenCalled()
    expect(wrapper.vm.mediaStream).toBeNull()
    expect(wrapper.vm.cameraPermissionStatus).toBe('unknown')
    expect(media.capture).toHaveBeenCalledWith(error, { tags: { feature: 'barcode-scanner' } })
  })
})
