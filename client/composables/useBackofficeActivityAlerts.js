import { computed, ref } from 'vue'
import { SOUND_EVENT_TYPES, playActivityCue } from '~/lib/backoffice/activity-sounds.js'

/**
 * Sound preferences for the backoffice live activity alerts.
 *
 * An operator watching the users console all day wants the sign-up chime and
 * nothing else; the next one wants silence during a meeting and everything back
 * afterwards. So the preference is per event type *plus* a master mute, and it
 * survives reloads — a mute that has to be re-applied after every refresh is a
 * mute nobody trusts.
 *
 * Only the three noisy events are represented here. New responses are toast-only
 * by design (they are the highest-volume event by an order of magnitude), so
 * there is no sound to mute for them.
 */

const STORAGE_KEY = 'formy:backoffice:activity-alerts'

export const ALERT_SOUND_TYPES = SOUND_EVENT_TYPES

function defaultSounds() {
  return ALERT_SOUND_TYPES.reduce((acc, type) => {
    acc[type] = true
    return acc
  }, {})
}

export function useBackofficeActivityAlerts() {
  const muted = ref(false)
  const sounds = ref(defaultSounds())
  const hydrated = ref(false)

  function load() {
    if (!import.meta.client) return
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (typeof parsed?.muted === 'boolean') muted.value = parsed.muted
        if (parsed?.sounds && typeof parsed.sounds === 'object') {
          const next = defaultSounds()
          for (const type of ALERT_SOUND_TYPES) {
            if (typeof parsed.sounds[type] === 'boolean') next[type] = parsed.sounds[type]
          }
          sounds.value = next
        }
      }
    } catch {
      // A corrupt entry falls back to "everything audible" rather than
      // silently disabling alerts the operator is relying on.
    } finally {
      // Set last: `persist` is gated on it, so flipping earlier would write
      // the defaults straight back over what was just read.
      hydrated.value = true
    }
  }

  function persist() {
    if (!import.meta.client || !hydrated.value) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        version: 1,
        muted: muted.value,
        sounds: sounds.value,
      }))
    } catch {
      // Quota / private mode: keep the choice for this session only.
    }
  }

  function isSoundEnabled(type) {
    // An unknown type has no cue and no checkbox — most importantly
    // `submission_received`, which is toast-only by design. Falling through to
    // "not explicitly disabled, so audible" would give it a sound nobody can
    // turn off.
    if (!ALERT_SOUND_TYPES.includes(type)) return false
    if (muted.value) return false
    return sounds.value[type] !== false
  }

  function setMuted(value) {
    muted.value = Boolean(value)
    persist()
  }

  function toggleMuted() {
    setMuted(!muted.value)
  }

  function setSound(type, value) {
    if (!ALERT_SOUND_TYPES.includes(type)) return
    sounds.value = { ...sounds.value, [type]: Boolean(value) }
    persist()
  }

  function toggleSound(type) {
    setSound(type, !isSoundEnabledRaw(type))
  }

  /** The stored choice, ignoring the master mute — what the checkbox shows. */
  function isSoundEnabledRaw(type) {
    return sounds.value[type] !== false
  }

  /**
   * Play the cue for one event, if it has one and it is not muted.
   *
   * Returns true when something was actually played, which is how the caller
   * throttles: several sign-ups in a single refresh cycle are one chime, not
   * five overlapping ones.
   */
  function play(type) {
    if (!isSoundEnabled(type)) return false
    return playActivityCue(type)
  }

  const activeSoundCount = computed(
    () => (muted.value ? 0 : ALERT_SOUND_TYPES.filter((type) => isSoundEnabledRaw(type)).length),
  )

  const isFullyMuted = computed(() => activeSoundCount.value === 0)

  return {
    muted,
    sounds,
    hydrated,
    load,
    persist,
    isSoundEnabled,
    isSoundEnabledRaw,
    setMuted,
    toggleMuted,
    setSound,
    toggleSound,
    play,
    activeSoundCount,
    isFullyMuted,
  }
}
