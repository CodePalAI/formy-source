<template>
  <svg
    :viewBox="viewBox"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
    role="presentation"
  >
    <path
      v-for="(d, i) in paths"
      :key="i"
      :d="d"
    />
  </svg>
</template>

<script setup>
import { computed } from 'vue'

/**
 * LandingIcon — the landing page's only icon source.
 *
 * Why this exists: the homepage used to draw its section icons with Unicode
 * dingbats (⌖ ☰ ✦ ⌘ ☺ ▣ ⏱ ✉ ✎ ⌥ ▦ ◉ ⌬ ⇆ 🎉). Every one of those codepoints
 * falls OUTSIDE the `unicode-range` of the preloaded 44 KB
 * `Rubik-Hebrew-Latin-subset.woff2`, so the browser fell through the
 * `--font-sans` stack hunting for them and pulled the full Rubik variable
 * face (110 KB) **and** Heebo (63 KB) onto the LCP critical path — 173 KB of
 * pure decoration on a mobile connection. They also rendered differently on
 * every OS (some as emoji), which is why the cards never looked quite right.
 *
 * These are hand-tuned 24x24 stroked paths instead: ~200 bytes each, inlined
 * in the SSR HTML (zero extra requests), pixel-identical everywhere, and they
 * inherit `currentColor` so a section can re-tint them without a new asset.
 *
 * Decorative by contract — always `aria-hidden`. The adjacent text carries
 * the meaning, so never make one of these the only label for a control.
 */
const props = defineProps({
  name: { type: String, required: true },
  strokeWidth: { type: [Number, String], default: 1.6 },
})

// 24x24 grid, stroke-only, optically centred. Keep new entries on the same
// grid so a row of mixed icons reads as one family.
const ICONS = {
  // ── Template categories ─────────────────────────────────────────────
  target: ['M12 3v3M12 18v3M3 12h3M18 12h3', 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0z', 'M13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0z'],
  people: ['M9.5 11a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5z', 'M3 19.5a6.5 6.5 0 0 1 13 0', 'M16.5 5.2a3 3 0 0 1 0 5.6', 'M18 14.2a5.5 5.5 0 0 1 3 4.8'],
  spark: ['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z', 'M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z'],
  calendar: ['M4 6.5h16v14H4z', 'M4 10.5h16', 'M8.5 3.5V7M15.5 3.5V7', 'M8 14.5h3M8 17.5h8'],
  smile: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', 'M8.5 14.2a4.4 4.4 0 0 0 7 0', 'M9 9.5h.01M15 9.5h.01'],
  vendor: ['M3.5 8.5L12 4l8.5 4.5v7L12 20l-8.5-4.5z', 'M3.5 8.5L12 13l8.5-4.5', 'M12 13v7'],
  contract: ['M6 3.5h8l4 4v13H6z', 'M14 3.5V8h4', 'M9 13.5c1.6-2.3 2.4-2.3 3.2 0 .8 2.3 1.6 2.3 3.3-.4', 'M9 17.5h6'],
  mailCheck: ['M3.5 6.5h17v11h-17z', 'M3.5 7l8.5 6 8.5-6', 'M14.5 17.5l2 2 4-4.5'],

  // ── Capabilities ────────────────────────────────────────────────────
  language: ['M3.5 5.5h9M8 3.5v2', 'M10.5 5.5c-.6 4.6-3.2 8-7 9.5', 'M5.5 9.5c1.3 2.7 3.4 4.4 6 5.2', 'M12.5 20.5l4-9.5 4 9.5', 'M14 17h5'],
  pen: ['M16.4 3.9l3.7 3.7', 'M14.6 5.7L5 15.3 3.5 20.5l5.2-1.5 9.6-9.6z', 'M4 20.5h16'],
  branch: ['M8.75 5a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0z', 'M8.75 19a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0z', 'M18.75 12a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0z', 'M7 6.75v10.5', 'M7 12h8.25'],
  chart: ['M4 20h16', 'M7 20V12M12 20V5M17 20v-6'],
  shield: ['M12 3.2l7 2.6v5.6c0 4.2-2.8 7.5-7 9.4-4.2-1.9-7-5.2-7-9.4V5.8z', 'M9 12.2l2.2 2.2 4.3-4.6'],
  building: ['M4 20.5V6.2L13 3.5v17', 'M13 9.5h7v11', 'M3 20.5h18', 'M7.5 8.8v.01M7.5 12.3v.01M9.8 8.8v.01M9.8 12.3v.01M16.2 13.5v.01M16.2 16.8v.01'],

  // ── Flow outputs / integrations ─────────────────────────────────────
  mail: ['M3.5 6.5h17v11h-17z', 'M3.5 7l8.5 6 8.5-6'],
  hash: ['M9.5 4l-1.6 16M16.1 4l-1.6 16', 'M4.5 9h15.5M3.9 15h15.5'],
  webhook: ['M3.5 8.5h11.5a3 3 0 0 1 0 6H9', 'M11.5 12l-2.5 2.5L11.5 17', 'M20.5 15.5H9a3 3 0 0 1 0-6h6', 'M12.5 12L15 9.5 12.5 7'],
  table: ['M3.5 4.5h17v15h-17z', 'M3.5 9.5h17M3.5 14.5h17', 'M9.5 4.5v15M15.5 4.5v15'],

  // ── Contact ─────────────────────────────────────────────────────────
  bolt: ['M13.5 2.5L5 13.5h5.5L10 21.5 19 10.5h-5.7z'],
  gem: ['M7.5 3.5h9l4 5-8.5 12L3.5 8.5z', 'M3.5 8.5h17', 'M7.5 3.5l4.5 17 4.5-17'],
  chat: ['M20.5 12.2c0 4.3-3.8 7.7-8.5 7.7a9.5 9.5 0 0 1-3.1-.5L3.5 21l1.7-4.2a7.3 7.3 0 0 1-1.7-4.6c0-4.3 3.8-7.7 8.5-7.7s8.5 3.4 8.5 7.7z'],

  // ── Form field types (build scene / hero) ───────────────────────────
  text: ['M4 7.5h16', 'M4 12h11', 'M4 16.5h7'],
  at: ['M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z', 'M15.5 8.5V13a2.5 2.5 0 0 0 5 0v-1a8.5 8.5 0 1 0-3.4 6.8'],
  phone: ['M6.5 3.5h3l1.5 4.5-2.4 1.7a12 12 0 0 0 5.7 5.7l1.7-2.4 4.5 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z'],
  select: ['M4 5.5h16v13H4z', 'M8.5 10.5l3.5 3 3.5-3'],
  clock: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', 'M12 7v5.3l3.4 2'],
  check: ['M4.5 12.8l4.7 4.7L19.5 6.7'],
  close: ['M6.5 6.5l11 11', 'M17.5 6.5l-11 11'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  infinity: ['M8.4 8.4a5.1 5.1 0 1 0 0 7.2c1.2-1.2 2.4-3.6 3.6-3.6s2.4 2.4 3.6 3.6a5.1 5.1 0 1 0 0-7.2c-1.2 1.2-2.4 3.6-3.6 3.6s-2.4-2.4-3.6-3.6z'],
  paperclip: ['M20 11.5l-8 8a5 5 0 0 1-7.1-7.1l8.4-8.4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8'],
  palette: ['M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2.2-.9 2.2-2 0-1.2-1-1.7-1-2.7 0-.8.7-1.5 1.6-1.5h1.8a4 4 0 0 0 3.9-4.2c-.3-3.8-4-6.6-8.5-6.6z', 'M7.8 12.2v.01M9.6 8.4v.01M14.2 7.9v.01M17.4 10.6v.01'],
  accessibility: ['M12.9 4.4a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0z', 'M4.8 8.6c2.3.8 4.7 1.2 7.2 1.2s4.9-.4 7.2-1.2', 'M12 9.8v4.4', 'M12 14.2l-2.6 5.6M12 14.2l2.6 5.6'],

  // ── Template categories (types + industries) ────────────────────────
  cart: ['M3 4.5h2.4l2.3 10.4h9.2l2.1-7.4H6.2', 'M10.2 19.2a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0z', 'M17.6 19.2a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0z'],
  star: ['M12 3.6l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 17l-5.3 2.8 1.1-5.9L3.5 9.8l5.9-.8z'],
  briefcase: ['M3.5 8h17v11.5h-17z', 'M9 8V5.5h6V8', 'M3.5 13h17', 'M10.5 12.5h3v2h-3z'],
  lock: ['M5.5 10.5h13v9.5h-13z', 'M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7', 'M12 14v2.6'],
  graduation: ['M2.5 8.8L12 4.5l9.5 4.3L12 13z', 'M6.5 10.6v5.1c0 1.6 2.5 2.8 5.5 2.8s5.5-1.2 5.5-2.8v-5.1', 'M21.5 8.8v5.4'],
  medical: ['M9.4 3.5h5.2v5.9h5.9v5.2h-5.9v5.9H9.4v-5.9H3.5V9.4h5.9z'],
  home: ['M3.5 10.5L12 3.5l8.5 7', 'M5.8 12.4v8.1h12.4v-8.1', 'M10 20.5v-5h4v5'],
  bulb: ['M12 3.5a5.8 5.8 0 0 0-3.4 10.5c.7.5 1.1 1.3 1.1 2.1h4.6c0-.8.4-1.6 1.1-2.1A5.8 5.8 0 0 0 12 3.5z', 'M9.7 18.4h4.6', 'M10.4 20.8h3.2'],
  utensils: ['M6.5 3.5v7a2.2 2.2 0 0 0 4.4 0v-7', 'M8.7 3.5v17', 'M17.5 3.5c-1.6 1.4-2.4 3.4-2.4 5.7 0 1.7.8 2.8 2.4 3.1v8.2', 'M17.5 12.3v-8.8'],
  note: ['M6 3.5h9l3.5 3.5v13.5H6z', 'M14.5 3.5V7h3.5', 'M9 11.5h6M9 15h4'],
  puzzle: ['M9.5 4.5h5v2.2a1.8 1.8 0 1 1 2.8 2.3h2.2v10H4.5V9h2.2a1.8 1.8 0 1 1 2.8-2.3z'],
  steps: ['M3.5 20.5h4v-5h5v-5h5v-5h4', 'M3.5 20.5h17'],
  ban: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', 'M5.6 5.6l12.8 12.8'],
  scales: ['M12 4.2v16.3', 'M6.5 6.1h11', 'M8.5 20.5h7', 'M6.5 6.1L3.2 13.4h6.6z', 'M17.5 6.1l-3.3 7.3h6.6z'],
  cookie: ['M20.4 12.6A8.5 8.5 0 1 1 11.4 3.6a3.4 3.4 0 0 0 4.4 4.4 3.4 3.4 0 0 0 4.6 4.6z', 'M9 10.5v.01M14 14.5v.01M9.5 15.5v.01M13.5 9.5v.01'],
  chevron: ['M6 9.5l6 6 6-6'],
  arrowLeft: ['M20 12H4', 'M10.5 5.5L4 12l6.5 6.5'],
  sparkles: ['M12 3l1.7 4.6L18 9.3l-4.3 1.7L12 15.6l-1.7-4.6L6 9.3l4.3-1.7z', 'M18.2 14.6l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z', 'M5.6 15.4l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z'],
  rocket: ['M12 3.5c3.2 2 5 5.4 5 9.4l-2.6 2.6H9.6L7 12.9c0-4 1.8-7.4 5-9.4z', 'M13.4 10a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0z', 'M9.6 15.5L8 20l3-1.5 3 1.5-1.6-4.5', 'M7 12.9L4.5 14.4M17 12.9l2.5 1.5'],

  // ── Everyday forms (homepage starter grid) ──────────────────────────
  userPlus: ['M9.5 11a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5z', 'M3 19.5a6.5 6.5 0 0 1 13 0', 'M18.5 8v6M15.5 11h6'],
  key: ['M12 15.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', 'M10.8 12.7l8.7-8.7', 'M16.5 7l2.4 2.4', 'M14.2 9.3l1.8 1.8'],
  receipt: ['M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z', 'M9 8h6M9 11.5h6M9 15h3.5'],
  clipboard: ['M8.5 4.5H6v16h12v-16h-2.5', 'M8.5 3.5h7v3h-7z', 'M9 11h6M9 14.5h6M9 18h3.5'],
  wrench: ['M13.7 10.3l-8.4 8.4a1.7 1.7 0 0 0 2.4 2.4l8.4-8.4', 'M13.7 10.3a4.6 4.6 0 0 1 6-6l-3 3 .4 2.2 2.2.4 3-3a4.6 4.6 0 0 1-6 6'],
  checkCircle: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', 'M8 12.3l2.8 2.8 5.2-5.6'],
  bug: ['M8 10a4 4 0 0 1 8 0v4.5a4 4 0 0 1-8 0z', 'M12 10v8.5', 'M10 6.6L8.5 4.5M14 6.6l1.5-2.1', 'M8 12H4M20 12h-4', 'M8 16.5l-3.2 1.8M16 16.5l3.2 1.8', 'M8.3 8.6L5.2 7M15.7 8.6L18.8 7'],
  heart: ['M12 20s-7.5-4.4-7.5-10a4.3 4.3 0 0 1 7.5-2.9A4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z'],
  megaphone: ['M3.5 9.8v4.4h3.2l7.8 4.6V5.2L6.7 9.8z', 'M6.7 14.2l1.1 5.3h2.5l-.9-4.1', 'M17.6 9.2a3.6 3.6 0 0 1 0 5.6', 'M19.8 7a6.7 6.7 0 0 1 0 10'],

  // ── Channels and capabilities (hero row, capability strip) ──────────
  link: ['M10 14a4 4 0 0 0 5.7 0l3.2-3.2a4 4 0 0 0-5.7-5.7l-1.1 1.1', 'M14 10a4 4 0 0 0-5.7 0l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.1-1.1'],
  qr: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h2.5v2.5H14z', 'M17.5 17.5H20V20h-2.5z', 'M20 14h.01M14 20h.01'],
  code: ['M8.5 7.5L4 12l4.5 4.5', 'M15.5 7.5L20 12l-4.5 4.5', 'M13.2 5l-2.4 14'],
  calculator: ['M5.5 3.5h13v17h-13z', 'M8.5 6.5h7v3h-7z', 'M8.5 13h.01M12 13h.01M15.5 13h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01'],
  validate: ['M3.5 7.5h17v9h-17z', 'M7 12h5', 'M14.5 12.2l1.6 1.6 2.8-3'],
  send: ['M20.5 3.5L10 14', 'M20.5 3.5l-6.5 17-4-6.5-6.5-4z'],
}

const paths = computed(() => ICONS[props.name] || ICONS.spark)
const viewBox = computed(() => '0 0 24 24')
</script>
