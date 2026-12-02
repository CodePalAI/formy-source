<template>
  <figure
    v-if="message"
    class="wa-preview"
    :class="`wa-preview--${variant}`"
  >
    <!--
      Mini: the message as it lands in the chat list, for the quick modal,
      which has to stay short. The other variants open the chat itself.
    -->
    <div v-if="variant === 'mini'" class="wa-mini" dir="rtl" lang="he">
      <span class="wa-avatar" aria-hidden="true">
        <img src="/img/logo-96.png" alt="" width="16" height="16" decoding="async" loading="lazy">
      </span>
      <span class="wa-mini-text">
        <span class="wa-mini-top">
          <span class="wa-sender" translate="no">{{ WHATSAPP_WELCOME_TEMPLATE.sender }}</span>
          <span v-if="time" class="wa-time" dir="ltr">{{ time }}</span>
        </span>
        <span class="wa-mini-line">
          <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" focusable="false"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h7A1.5 1.5 0 0 1 13 6.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5zm10 2 4-2.25v7.5L13 11.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" /></svg>
          <span class="truncate">{{ message.lines[0] }}</span>
        </span>
      </span>
      <span class="wa-mini-thumb" aria-hidden="true">
        <img v-if="message.posterUrl" :src="message.posterUrl" alt="" width="1280" height="720" decoding="async" loading="lazy">
        <span v-else class="wa-media-fallback" />
        <span class="wa-mini-play">
          <svg viewBox="0 0 24 24" width="12" height="12" focusable="false"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
        </span>
      </span>
    </div>

    <div v-if="variant === 'device'" class="wa-glow" aria-hidden="true" />

    <div v-if="variant !== 'mini'" class="wa-frame">
      <div class="wa-screen" dir="rtl" lang="he">
        <span v-if="variant === 'device'" class="wa-island" aria-hidden="true" />

        <div class="wa-header">
          <span class="wa-avatar" aria-hidden="true">
            <img src="/img/logo-96.png" alt="" width="18" height="18" decoding="async" loading="lazy">
          </span>
          <span class="wa-sender" translate="no">{{ WHATSAPP_WELCOME_TEMPLATE.sender }}</span>
        </div>

        <div class="wa-chat">
          <div class="wa-message">
            <div class="wa-bubble">
              <div class="wa-media">
                <img
                  v-if="message.posterUrl"
                  :src="message.posterUrl"
                  alt=""
                  width="1280"
                  height="720"
                  decoding="async"
                  :loading="variant === 'device' ? 'eager' : 'lazy'"
                  :fetchpriority="variant === 'device' ? 'high' : null"
                >
                <span v-else class="wa-media-fallback" aria-hidden="true">
                  <img src="/img/logo-96.png" alt="" width="28" height="28" decoding="async" loading="lazy">
                </span>
                <span class="wa-play" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22" focusable="false"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
                </span>
              </div>

              <p class="wa-text">
                <template v-for="(line, index) in message.lines" :key="index">
                  {{ line }}<br v-if="index < message.lines.length - 1">
                </template>
              </p>

              <p class="wa-footer">
                <span>{{ message.footer }}</span>
                <span v-if="time" class="wa-time" dir="ltr">{{ time }}</span>
              </p>
            </div>

            <ul class="wa-buttons">
              <li v-for="label in message.buttons" :key="label" class="wa-button">
                <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M11 3h6v6m0-6-8 8M8 5H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
                <span>{{ label }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>

    <figcaption class="wa-caption">
      {{ t('auth.phone_step.preview_label') }}
    </figcaption>
  </figure>
</template>

<script setup>
/**
 * The WhatsApp welcome as it will arrive, drawn from Meta's template and the
 * account's `whatsapp_welcome_preview`. `device` sits on the phone step's desk
 * inside a phone; `compact` is the card under the action on a phone and in
 * the quick modal. Renders nothing when there is no preview to show.
 */
import { WHATSAPP_WELCOME_TEMPLATE, whatsappWelcomeMessage } from '~/lib/messaging/whatsapp-welcome'

const props = defineProps({
  preview: { type: Object, default: null },
  variant: {
    type: String,
    default: 'compact',
    validator: (value) => ['compact', 'device', 'mini'].includes(value),
  },
})

const { t } = useI18n()
const message = computed(() => {
  const built = whatsappWelcomeMessage(props.preview)
  if (!built) return null
  // Wrapping must not strand the closing emoji, or split a prefixed Latin name
  // such as "ל-Formy" at its hyphen (a word joiner holds it together).
  const keep = line => line
    .replace(/ (\p{Extended_Pictographic})$/u, '\u00a0$1')
    .replace(/([\u05D0-\u05EA])-(?=[A-Za-z])/g, '$1-\u2060')
  return { ...built, lines: built.lines.map(keep), buttons: built.buttons.map(keep) }
})

// The message arrives now, so it carries the visitor's clock. Set after mount
// so the server and the browser render the same markup.
const time = ref('')
onMounted(() => {
  time.value = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
})
</script>

<style scoped>
/* WhatsApp's own light theme: these colours belong to the depicted message,
   not to Formy's palette. */
.wa-preview {
  --wa-wallpaper: #efeae2;
  --wa-bar: #f7f8fa;
  --wa-ink: #111b21;
  --wa-muted: #667781;
  --wa-link: #027eb5;
  --wa-lift: 0 1px 0.5px rgb(11 20 26 / 0.13);
  position: relative;
  margin: 0;
}

.wa-frame {
  position: relative;
  z-index: 1;
}

.wa-screen {
  position: relative;
  overflow: hidden;
  background: var(--wa-wallpaper);
  color: var(--wa-ink);
  text-align: start;
}

/* The depicted app speaks in the phone's own type, not in Formy's voice. */
.wa-screen,
.wa-mini {
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Hebrew", Arial, sans-serif;
}

.wa-header {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  border-bottom: 1px solid rgb(11 20 26 / 0.08);
  background: var(--wa-bar);
}

.wa-avatar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: #ffffff;
  box-shadow: 0 0 0 1px rgb(11 20 26 / 0.08) inset;
}

.wa-sender {
  font-weight: 600;
  color: var(--wa-ink);
}

.wa-message {
  display: flex;
  width: 82%;
  max-width: 17.5rem;
  flex-direction: column;
  gap: 0.125rem;
}

.wa-bubble {
  position: relative;
  padding: 0.1875rem 0.1875rem 0.375rem;
  border-radius: 0 0.5rem 0.5rem 0.5rem;
  background: #ffffff;
  box-shadow: var(--wa-lift);
}

/* The incoming tail, on the reading side's top corner. */
.wa-bubble::before {
  content: '';
  position: absolute;
  top: 0;
  inset-inline-start: -0.5rem;
  width: 0.5rem;
  height: 0.8125rem;
  background: #ffffff;
  clip-path: polygon(0 0, 100% 0, 100% 100%);
}

[dir="rtl"] .wa-bubble {
  border-radius: 0.5rem 0 0.5rem 0.5rem;
}

[dir="rtl"] .wa-bubble::before {
  clip-path: polygon(0 0, 100% 0, 0 100%);
}

.wa-media {
  position: relative;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border-radius: 0.375rem;
  background: #d1d7db;
}

.wa-media img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.wa-media-fallback {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(120% 90% at 70% 20%, color-mix(in srgb, var(--color-accent-400) 45%, transparent), transparent 60%),
    linear-gradient(135deg, var(--color-brand-600), var(--color-brand-800));
}

.wa-media-fallback img {
  width: 1.75rem;
  height: 1.75rem;
  padding: 0.375rem;
  border-radius: 0.75rem;
  background: #ffffff;
  box-sizing: content-box;
}

.wa-play {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  width: 2.75rem;
  height: 2.75rem;
  align-items: center;
  justify-content: center;
  padding-inline-start: 0.125rem;
  border-radius: 9999px;
  background: rgb(11 20 26 / 0.55);
  color: #ffffff;
  transform: translate(-50%, -50%);
}

.wa-text {
  margin: 0;
  padding: 0.375rem 0.4375rem 0;
  font-size: 0.875rem;
  line-height: 1.3125rem;
  overflow-wrap: anywhere;
}

.wa-footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.5rem;
  margin: 0;
  padding: 0.25rem 0.4375rem 0;
  font-size: 0.75rem;
  line-height: 1rem;
  color: var(--wa-muted);
}

.wa-time {
  flex-shrink: 0;
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
}

.wa-buttons {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.wa-button {
  display: flex;
  min-height: 2.5rem;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  border-radius: 0.5rem;
  background: #ffffff;
  box-shadow: var(--wa-lift);
  color: var(--wa-link);
  font-size: 0.875rem;
  font-weight: 500;
}

/* ── Compact: a card under the action ──────────────────────────────────── */
.wa-preview--compact .wa-frame {
  overflow: hidden;
  border: 1px solid var(--color-ink-100);
  border-radius: 0.875rem;
}

.wa-preview--compact .wa-header {
  padding: 0.5rem 0.75rem;
  font-size: var(--text-sm);
}

.wa-preview--compact .wa-avatar {
  width: 1.75rem;
  height: 1.75rem;
}

.wa-preview--compact .wa-avatar img {
  width: 1rem;
  height: 1rem;
}

.wa-preview--compact .wa-chat {
  padding: 0.75rem 1.125rem 0.875rem;
}

.wa-preview--compact .wa-message {
  max-width: 18rem;
}

/* ── Mini: one chat-list row ───────────────────────────────────────────── */
.wa-mini {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.625rem 0.75rem;
  border: 1px solid var(--color-ink-100);
  border-radius: 0.875rem;
  background: #ffffff;
  color: var(--wa-ink);
}

.wa-mini .wa-avatar {
  width: 2.5rem;
  height: 2.5rem;
  background: var(--wa-bar);
}

.wa-mini-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 0.125rem;
}

.wa-mini-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.9375rem;
  line-height: 1.25rem;
}

.wa-mini-line {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.8125rem;
  line-height: 1.125rem;
  color: var(--wa-muted);
}

.wa-mini-line svg {
  flex-shrink: 0;
}

.wa-mini-thumb {
  position: relative;
  overflow: hidden;
  width: 4rem;
  flex-shrink: 0;
  aspect-ratio: 16 / 9;
  border-radius: 0.375rem;
  background: #d1d7db;
}

.wa-mini-thumb img,
.wa-mini-thumb .wa-media-fallback {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.wa-mini-play {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  width: 1.375rem;
  height: 1.375rem;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: rgb(11 20 26 / 0.55);
  color: #ffffff;
  transform: translate(-50%, -50%);
}

/* ── Device: the desk's phone, fading into the desk below the message ─── */
.wa-preview--device {
  display: flex;
  width: 18rem;
  flex-direction: column;
  align-items: center;
  gap: 0.875rem;
}

/* Read aloud for every variant; seen only under the desk's phone. */
.wa-caption {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  margin: -1px;
  padding: 0;
  border: 0;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.wa-preview--device .wa-caption {
  position: relative;
  z-index: 1;
  width: auto;
  height: auto;
  overflow: visible;
  margin: 0;
  clip: auto;
  white-space: normal;
  text-align: center;
  font-size: var(--text-xs);
  line-height: 1rem;
  color: var(--color-ink-600);
}

.wa-preview--device .wa-frame {
  width: 100%;
  padding: 0.625rem;
  border-radius: 2.75rem;
  background: var(--color-ink-950);
  box-shadow:
    0 0 0 1px rgb(255 255 255 / 0.06) inset,
    0 50px 80px -40px rgb(22 32 68 / 0.55),
    0 22px 40px -24px rgb(22 32 68 / 0.4);
}

.wa-preview--device .wa-screen {
  border-radius: 2.125rem;
}

.wa-island {
  position: absolute;
  z-index: 2;
  top: 0.625rem;
  left: 50%;
  width: 5.25rem;
  height: 1.375rem;
  border-radius: 9999px;
  background: var(--color-ink-950);
  transform: translateX(-50%);
}

.wa-preview--device .wa-header {
  padding: 2.75rem 1rem 0.625rem;
  font-size: 0.9375rem;
}

.wa-preview--device .wa-avatar {
  width: 2rem;
  height: 2rem;
}

.wa-preview--device .wa-chat {
  padding: 0.875rem 1.125rem 1.5rem;
}

.wa-glow {
  position: absolute;
  z-index: 0;
  top: 40%;
  left: 50%;
  width: 26rem;
  height: 26rem;
  border-radius: 9999px;
  background:
    radial-gradient(closest-side, color-mix(in srgb, var(--color-brand-500) 50%, transparent) 0%, color-mix(in srgb, var(--color-brand-400) 26%, transparent) 52%, transparent 100%),
    radial-gradient(closest-side at 30% 70%, color-mix(in srgb, var(--color-accent-400) 45%, transparent), transparent 70%);
  filter: blur(36px);
  opacity: 0.85;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

/* The message arrives once, a beat after the page settles. CSS only, so it
   finishes without script, and it never hides anything for long. */
@media (prefers-reduced-motion: no-preference) {
  .wa-preview--device .wa-message {
    animation: wa-arrive 520ms cubic-bezier(0.22, 1, 0.36, 1) 600ms both;
  }
}

@keyframes wa-arrive {
  from {
    opacity: 0;
    transform: translateY(0.75rem) scale(0.98);
  }

  to {
    opacity: 1;
    transform: none;
  }
}
</style>
