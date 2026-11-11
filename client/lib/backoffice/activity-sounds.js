/**
 * Synthesised alert tones for the backoffice activity feed.
 *
 * Deliberately generated rather than shipped as audio files: three short cues
 * would be three network requests and ~100 KB of assets for sounds that must be
 * instantly distinguishable from each other and from every other chime an
 * operator hears all day. Synthesis also keeps them tweakable — the "different
 * sound per event" requirement is a two-number change here.
 *
 * Each cue is a small sequence of `{ frequency, start, duration }` steps played
 * on one shared AudioContext.
 */

const CUES = {
  // New sign-up: a rising major third, the most "arrival"-sounding of the set.
  user_registered: {
    type: 'sine',
    gain: 0.16,
    steps: [
      { frequency: 587.33, start: 0, duration: 0.12 },
      { frequency: 880, start: 0.11, duration: 0.2 },
    ],
  },
  // New form: a lower, rounder two-step that reads as "built something".
  form_created: {
    type: 'triangle',
    gain: 0.18,
    steps: [
      { frequency: 392, start: 0, duration: 0.14 },
      { frequency: 523.25, start: 0.13, duration: 0.14 },
      { frequency: 392, start: 0.26, duration: 0.16 },
    ],
  },
  // Email confirmed: a short, bright double blip — a confirmation, not news.
  email_verified: {
    type: 'square',
    gain: 0.07,
    steps: [
      { frequency: 1046.5, start: 0, duration: 0.07 },
      { frequency: 1318.51, start: 0.09, duration: 0.1 },
    ],
  },
}

export const SOUND_EVENT_TYPES = Object.keys(CUES)

let context = null

function audioContext() {
  if (!import.meta.client) return null
  if (context) return context

  const Ctor = window.AudioContext || window.webkitAudioContext
  if (!Ctor) return null

  try {
    context = new Ctor()
  } catch {
    context = null
  }

  return context
}

/**
 * Play the cue for an event type. Never throws: a browser that blocks audio
 * until the page has been interacted with must not take the toast down with it.
 *
 * Returns true when a cue was actually scheduled, which is what the tests and
 * the "sound is working" affordance read.
 */
export function playActivityCue(type) {
  const cue = CUES[type]
  if (!cue) return false

  const ctx = audioContext()
  if (!ctx) return false

  try {
    // Autoplay policies suspend a context created before the first gesture;
    // resuming is a no-op once it is already running. iOS rejects the resume
    // with "Failed to start the audio device" when it keeps the audio session.
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      Promise.resolve(ctx.resume()).catch(() => {})
    }

    const now = ctx.currentTime

    for (const step of cue.steps) {
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()

      oscillator.type = cue.type
      oscillator.frequency.value = step.frequency

      const start = now + step.start
      const end = start + step.duration

      // A hard start/stop on a raw oscillator clicks; ramp both edges.
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(cue.gain, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, end)

      oscillator.connect(gain)
      gain.connect(ctx.destination)
      oscillator.start(start)
      oscillator.stop(end + 0.02)
    }

    return true
  } catch {
    return false
  }
}
