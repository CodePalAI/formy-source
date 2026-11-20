// Screen recorder for the Hebrew how-to videos (growth board #43).
//
// Records real product flows on a local stack, never production: every frame
// is the running app, driven by Playwright. Frames come from the Chrome
// DevTools screencast rather than Playwright's built-in `recordVideo`, which
// encodes VP8 at 1 Mbps in real time and blurs small Hebrew UI text. Here each
// frame is a high-quality JPEG with its own timestamp, and ffmpeg encodes them
// afterwards at a constant frame rate.
//
// A video is a list of segments (title card, desktop, phone). Each segment is
// encoded to a 1920x1080 clip; the clips are concatenated, and the narration
// cues recorded during the segments become one WebVTT file on the same
// timeline, so captions, transcript and chapters cannot drift apart.

import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const FRAME = { width: 1920, height: 1080 }
export const FPS = 30
export const DESKTOP = { width: 1280, height: 720, deviceScaleFactor: 1.5 }
export const PHONE = { width: 390, height: 844, deviceScaleFactor: 2 }
// A raw phone capture is the page below the status bar, as a phone's browser
// shows it: the video's phone frame draws the status bar and its camera island
// in the top `safeTop` CSS px of the 390x844 screen, so the page is laid out
// (and every box measured) in the 390x797 under it, and nothing on it can sit
// under the island. segments.json carries the screen for post-production.
export const PHONE_SCREEN = { width: 390, height: 844, safeTop: 47 }
const RAW_PHONE = { width: PHONE_SCREEN.width, height: PHONE_SCREEN.height - PHONE_SCREEN.safeTop }
// Raw captures (`record.mjs --raw`) keep the page frames at native size for
// post-production, which zooms into them, so they use a higher device scale.
// 2.5 keeps the busiest editor screens above ~20 fps in the screencast; at 3
// they fall to ~16 fps on an M-series Mac.
export const RAW_DPR = 2.5
// The calm screen every narrated beat gets after its last action in raw mode.
const RAW_CALM_MS = 1200
// After a stepped change (Stepper), how long the page is held still while the
// screencast's late frames of it (stamped up to ~0.2 s after the content they
// show) arrive and are dropped.
const STEP_GUARD_MS = 300
// How many frames a CSS animation or transition a stepped change set off (a
// reveal) may play on, frame by frame, after the change's own frames.
const STEP_DRAIN = 18
// Events that draw on the edit without changing the screen.
const OVERLAY_EVENTS = new Set(['focus', 'signer', 'handover'])
const RAW_TYPE_DELAY = 70

// The pointer arrow's tip, in CSS px from the overlay's top-left corner.
const POINTER_TIP = { x: 5.4, y: 3.2 }
const POINTER_EASE = 'cubic-bezier(.22,1,.36,1)'
// Where the pointer waits before its first move, as a share of the viewport:
// the start (right, RTL) margin, where it covers no content.
export const POINTER_PARK = { x: 0.955, y: 0.6 }
// How long a desktop click's ripple shows before a cut that starts at the press.
const CUT_PRESS_MS = 140
// Its fade in before a move, and out when a tour or a focus needs the screen.
const POINTER_FADE_IN = 180
const POINTER_FADE_OUT = 220

// Where the phone screen sits on the 1920x1080 frame.
const PHONE_ON_FRAME = { width: 462, height: 1000, left: 300 }

const CONSENT_COOKIE = 'formy_cookie_consent'

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const round = (seconds) => Math.round(seconds * 100) / 100
const round3 = (seconds) => Math.round(seconds * 1000) / 1000

// An eased scroll, run in the page: the element into view (`block`), or the
// page by `dy` px, as one glide over `ms` of every box that scrolls. The
// browser works out where its own scroll would end (instantly, put back before
// anything paints), and the boxes then move there on requestAnimationFrame
// with an ease-in-out sine, the calmest in-out curve (its peak speed is 1.6x
// the average), so text stays legible while it moves. Chrome's smooth scroll
// is over in ~0.3 s whatever the distance and leaves the rest of the step a
// still screen. Self-contained (it is serialised into the page); returns
// how far the content moved (CSS px, 0 when nothing could). `stepped` only
// plans the glide (window.__recGlide) for a Stepper to play frame by frame.
export const GLIDE = async (element, { ms = 0, dy = null, block = 'center', inline = 'nearest', stepped = false } = {}) => {
  const root = document.scrollingElement || document.documentElement
  const boxes = [root]
  if (dy === null) {
    for (let n = element.parentElement; n && n !== root; n = n.parentElement) {
      const style = getComputedStyle(n)
      if (/auto|scroll|overlay/.test(`${style.overflowY} ${style.overflowX}`)) boxes.push(n)
    }
  }
  // 'instant' wins over a page's own `scroll-behavior: smooth`
  const at = () => boxes.map((n) => [n.scrollLeft, n.scrollTop])
  const put = (pos) => boxes.forEach((n, i) => n.scrollTo({ left: pos[i][0], top: pos[i][1], behavior: 'instant' }))
  const from = at()
  if (dy === null) element.scrollIntoView({ behavior: 'instant', block, inline })
  else root.scrollBy({ top: dy, behavior: 'instant' })
  const to = at()
  put(from)
  // How far the content moves (CSS px): the box that travels furthest.
  const travel = Math.max(...to.map((p, i) => Math.max(Math.abs(p[0] - from[i][0]), Math.abs(p[1] - from[i][1]))))
  if (travel <= 0.5) return 0
  if (stepped) {
    window.__recGlide = { boxes, from, to }
    return travel
  }
  const start = performance.now()
  await new Promise((resolve) => {
    const frame = (now) => {
      const p = ms > 0 ? Math.min(1, Math.max(0, (now - start) / ms)) : 1
      const e = (1 - Math.cos(Math.PI * p)) / 2
      put(from.map((f, i) => [f[0] + (to[i][0] - f[0]) * e, f[1] + (to[i][1] - f[1]) * e]))
      if (p < 1) requestAnimationFrame(frame)
      else resolve()
    }
    requestAnimationFrame(frame)
  })
  return travel
}

// The eased curves a glide or an `animate` can follow (0..1 -> 0..1): sine
// in-out (GLIDE's), cubic in-out (the PDF viewer's), linear.
export const EASES = {
  sine: (p) => (1 - Math.cos(Math.PI * p)) / 2,
  cubic: (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
  linear: (p) => p,
}
// How many output frames an eased change of `ms` takes.
export const frameCount = (ms) => Math.max(1, Math.round((Math.max(0, Number(ms) || 0) / 1000) * FPS))

// The planned glide (window.__recGlide) at eased point `e`, in the page.
export const GLIDE_TO = (e) => {
  const glide = window.__recGlide
  if (!glide) return
  glide.boxes.forEach((n, i) => n.scrollTo({
    left: glide.from[i][0] + (glide.to[i][0] - glide.from[i][0]) * e,
    top: glide.from[i][1] + (glide.to[i][1] - glide.from[i][1]) * e,
    behavior: 'instant',
  }))
}

// The planned glide played in real time over `ms` on `ease` (outside a raw
// recording), in the page. Self-contained, as GLIDE.
const GLIDE_RUN = ({ ms, ease }) => new Promise((resolve) => {
  const glide = window.__recGlide
  const curves = {
    cubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
    linear: (t) => t,
    sine: (t) => (1 - Math.cos(Math.PI * t)) / 2,
  }
  const curve = curves[ease] || curves.sine
  const start = performance.now()
  const frame = (now) => {
    const p = ms > 0 ? Math.min(1, Math.max(0, (now - start) / ms)) : 1
    const e = curve(p)
    glide.boxes.forEach((n, i) => n.scrollTo({
      left: glide.from[i][0] + (glide.to[i][0] - glide.from[i][0]) * e,
      top: glide.from[i][1] + (glide.to[i][1] - glide.from[i][1]) * e,
      behavior: 'instant',
    }))
    if (p < 1) requestAnimationFrame(frame)
    else resolve()
  }
  requestAnimationFrame(frame)
})

// Plans a glide of one scrolling box (a viewer, a dialog's body, a list) to
// scrollTop `to`, clamped to what it can scroll; returns the signed travel.
const WITHIN_PLAN = (box, to) => {
  const from = [box.scrollLeft, box.scrollTop]
  const top = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, Number(to) || 0))
  window.__recGlide = { boxes: [box], from: [from], to: [[from[0], top]] }
  return top - from[1]
}

// One output frame of a stepped change, in the page: CSS animations and
// transitions advance `dt` ms on the frozen timeline (see Stepper), then it
// resolves once the frame has painted (two animation frames).
const STEP_FRAME = async (dt) => {
  const probe = window.__recProbe
  if (probe) probe.frame(dt)
  else {
    for (const animation of document.getAnimations()) {
      if (animation.playState === 'running') animation.currentTime = (animation.currentTime ?? 0) + dt * (animation.playbackRate || 1)
    }
  }
  const raf = probe?.raf || window.requestAnimationFrame.bind(window)
  await new Promise((resolve) => raf(() => raf(resolve)))
}

// Whether a CSS animation or transition that ends is still running, in the page.
const STEP_BUSY = () => document.getAnimations().some((animation) => animation.playState === 'running'
  && Number.isFinite(Number(animation.effect?.getComputedTiming?.().endTime)))

// Raw recordings: in every document, what a stepped change needs. It
// advances the page's CSS animations one output frame at a time (`frame`),
// and notes which ran and what script set timers or animation frames while
// it stepped (`start`..`stop`): those run on the wall clock, ~4x faster than
// the stepped picture, so a recording names them (glide.anims, glide.js).
function stepProbeInitScript() {
  if (window.__recProbe) return
  const raf = window.requestAnimationFrame.bind(window)
  const timeout = window.setTimeout.bind(window)
  const interval = window.setInterval.bind(window)
  const probe = { stepping: false, anims: new Map(), js: new Map(), raf }
  // The script line that called the wrapper (stack: Error, where, note, wrapper, caller).
  const where = () => {
    const line = String(new Error().stack || '').split('\n')[4] || ''
    return line.trim().replace(/^at\s+/, '').replace(/\?[^:)]*/g, '').slice(-110)
  }
  const note = (kind, delay) => {
    if (!probe.stepping) return
    const key = `${kind}${Number(delay) > 0 ? ` ${Math.round(delay)}ms` : ''} ${where()}`.trim()
    probe.js.set(key, (probe.js.get(key) || 0) + 1)
  }
  window.requestAnimationFrame = function requestAnimationFrame(callback) {
    note('raf')
    return raf(callback)
  }
  window.setTimeout = function setTimeout(handler, delay, ...args) {
    note('timeout', delay)
    return timeout(handler, delay, ...args)
  }
  window.setInterval = function setInterval(handler, delay, ...args) {
    note('interval', delay)
    return interval(handler, delay, ...args)
  }
  const describe = (animation) => {
    const target = animation.effect?.target
    const name = target
      ? `${target.tagName?.toLowerCase() || ''}${target.id ? `#${target.id}` : ''}${[...(target.classList || [])].slice(0, 2).map((c) => `.${c}`).join('')}`
      : ''
    const timing = animation.effect?.getTiming?.() || {}
    const type = animation.constructor?.name === 'CSSTransition' ? 'transition' : animation.constructor?.name === 'CSSAnimation' ? 'animation' : 'waapi'
    const what = animation.animationName || animation.transitionProperty || animation.id || ''
    const length = Number.isFinite(Number(timing.duration)) ? `${Math.round(timing.duration)}ms` : ''
    return [type, what, length, timing.iterations === Infinity ? 'infinite' : '', name].filter(Boolean).join(' ')
  }
  probe.start = () => {
    probe.stepping = true
    probe.anims = new Map()
    probe.js = new Map()
  }
  probe.frame = (dt) => {
    for (const animation of document.getAnimations()) {
      if (animation.playState !== 'running') continue
      if (!probe.anims.has(animation)) {
        probe.anims.set(animation, `${describe(animation)}${probe.stepping && (animation.currentTime ?? 0) < dt ? ' (began)' : ''}`)
      }
      animation.currentTime = (animation.currentTime ?? 0) + dt * (animation.playbackRate || 1)
    }
  }
  probe.stop = () => {
    probe.stepping = false
    const anims = [...new Set(probe.anims.values())].slice(0, 12)
    const js = [...probe.js.entries()].map(([key, count]) => (count > 1 ? `${key} x${count}` : key)).slice(0, 12)
    probe.anims = new Map()
    probe.js = new Map()
    return { anims, js }
  }
  window.__recProbe = probe
}

// How far the page scrolls (px) to show a group of boxes (viewport px) as one:
// centred, or from its top (60 px down) when it is taller than the screen
// leaves room for, or with block 'start'/'end' at that edge. Not at all with
// block 'none', or when a centred group is in view already, 60 px clear of the
// top (room for its label) and 40 px of the bottom: the page above it stays.
export function groupScroll(rects, viewportHeight, block = 'center') {
  const top = Math.min(...rects.map((r) => r.y))
  const bottom = Math.max(...rects.map((r) => r.y + r.height))
  if (block === 'none' || (block === 'center' && top >= 60 && bottom <= viewportHeight - 40)) return 0
  if (block === 'start' || bottom - top > viewportHeight - 120) return Math.round(top - 60)
  if (block === 'end') return Math.round(bottom - (viewportHeight - 40))
  return Math.round((top + bottom) / 2 - viewportHeight / 2)
}

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  if (result.status !== 0) {
    throw new Error(`${cmd} failed (${result.status}): ${String(result.stderr).slice(-2000)}`)
  }
  return String(result.stdout)
}

export function probeDuration(file) {
  return Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).trim())
}

export function encodeStill(still, seconds, file) {
  run('ffmpeg', [
    '-y', '-loop', '1', '-t', String(seconds), '-i', still,
    '-vf', `scale=${FRAME.width}:${FRAME.height},fps=${FPS},format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-tune', 'stillimage', '-r', String(FPS), '-an', file,
  ])
}

// Injected into every document of a recorded page: a visible pointer (headless
// Chrome draws none) that survives navigations, a tap ripple, and the hiding
// of floating chrome that is not part of the job being shown.
function overlayInitScript({ touch, hide, remove, raw, tip, ease, park }) {
  const install = () => {
    if (document.getElementById('__rec_style')) return
    const style = document.createElement('style')
    style.id = '__rec_style'
    style.textContent = `
      #__rec_pointer{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform,opacity;transition:transform var(--rec-move,0ms) ${ease},opacity var(--rec-fade,180ms) cubic-bezier(.23,1,.32,1)}
      #__rec_pointer svg{display:block;overflow:visible;filter:drop-shadow(0 1.5px 2.5px rgba(0,0,0,.32)) drop-shadow(0 0 .5px rgba(0,0,0,.4))}
      .__rec_ripple{position:fixed;z-index:2147483646;pointer-events:none;border-radius:9999px;border:2px solid rgba(37,99,235,.7);background:rgba(37,99,235,.12);transform:translate(-50%,-50%) scale(.5);animation:__rec_ripple .38s cubic-bezier(.22,1,.36,1) forwards}
      @keyframes __rec_ripple{to{transform:translate(-50%,-50%) scale(1.35);opacity:0}}
      ${raw ? '*{scrollbar-width:none !important}::-webkit-scrollbar{display:none !important;width:0 !important;height:0 !important}' : ''}
      ${/* At raw sizes a backdrop blur re-renders the whole screen per frame and
          drops the screencast under 10 fps behind dialogs. */ ''}
      ${raw ? '*,*::before,*::after{backdrop-filter:none !important;-webkit-backdrop-filter:none !important}' : ''}
      ${hide.map((selector) => `${selector}{visibility:hidden !important}`).join('\n')}
      ${remove.map((selector) => `${selector}{display:none !important}`).join('\n')}
    `
    document.documentElement.appendChild(style)
    if (touch) return
    const pointer = document.createElement('div')
    pointer.id = '__rec_pointer'
    // A macOS-style arrow: black with a white outline, tip at `tip`.
    pointer.innerHTML = '<svg width="30" height="30" viewBox="0 0 28 28"><path d="M5 3v19.6l4.9-4.6 3.2 7.3 3.4-1.5-3.2-7.1h6.6z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
    // Hidden until its first move, parked in the start margin; after a
    // navigation it is back where it was, as it was.
    const saved = JSON.parse(sessionStorage.getItem('__rec_pointer_xy') || 'null')
      || { x: window.innerWidth * park.x, y: window.innerHeight * park.y, visible: false }
    pointer.style.transform = `translate(${saved.x - tip.x}px, ${saved.y - tip.y}px)`
    pointer.style.opacity = saved.visible === false ? '0' : '1'
    document.documentElement.appendChild(pointer)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install)
  else install()
}

const r1 = (value) => Math.round(value * 10) / 10
const boxOf = (box) => (box ? { x: r1(box.x), y: r1(box.y), w: r1(box.width), h: r1(box.height) } : null)
// The box (x, y, width, height) around boxes of that shape; null for none.
export function unionBox(boxes) {
  if (!boxes?.length) return null
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y }
}

// What typing goes into. A field that takes text carries its name or id on its own input, but a
// wrapper-style one puts it on a container: the phone number's (a country picker and the number
// box), a picker's, a field block's. Playwright's fill on a container fails ("Element is not an
// <input>"), so typing goes into the input inside it: a phone number box (input[inputmode=tel],
// never the country search), else the first visible input, textarea or editable. An element that
// takes text, or one this can't read, is typed into as it is.
export const TYPABLE = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="image"]):not([type="range"]):not([type="color"]), textarea, [contenteditable]:not([contenteditable="false"])'
export async function typingTarget(locator) {
  const takesText = await locator.evaluate((element, typable) => element.matches(typable) || element.isContentEditable === true, TYPABLE).catch(() => null)
  if (takesText !== false) return locator
  for (const css of ['input[inputmode="tel"]', TYPABLE]) {
    const inner = locator.locator(css)
    const count = await inner.count().catch(() => 0)
    for (let i = 0; i < count; i++) {
      if (await inner.nth(i).isVisible().catch(() => false)) return inner.nth(i)
    }
  }
  return locator
}

// The name a tap label shows for a pressed control: the first of its
// aria-label, own text, <label>, placeholder and title that is one short line
// (1-40 characters; a trailing "*" or ":" of a field label dropped), else null.
export function controlName({ aria, text, labels, placeholder, title } = {}) {
  for (const raw of [aria, text, labels, placeholder, title]) {
    if (raw == null) continue
    const value = String(raw).trim()
    if (!value || /\n/.test(value)) continue
    const name = value.replace(/\s+/g, ' ').replace(/[\s*:]+$/u, '').trim()
    if (name && name.length <= 40) return name
  }
  return null
}

// The strokes of a handwritten-looking signature in a pad's box, as lists of
// [x, y] page points. `hand` picks a family (0 waves: the original hand, 1
// looped cursive, 2 angular, 3 a looped initial and a long line; then round
// again), so a recording's signers never share a hand; `seed` (the signer's
// name) varies the details within the family. Hand 0 without a seed is the
// original path exactly. Every point stays inside the pad.
export function signatureStrokes(box, { hand = 0, seed } = {}) {
  const w = Math.min(box.width * 0.6, 280)
  const h = Math.min(box.height * 0.34, 48)
  const ox = box.x + (box.width - w) / 2
  const oy = box.y + box.height * 0.52
  const random = seed == null && hand === 0 ? () => 0.5 : seededRandom(`${hand}:${seed ?? ''}`)
  // A value around `base`, `spread` either way (exactly base for the original hand).
  const vary = (base, spread) => base + (random() * 2 - 1) * spread
  const range = (count, at) => Array.from({ length: count }, (_, i) => at(i / (count - 1)))
  // A word as a prolate cycloid from x0 to x1: curl > 1 loops at the tops.
  const looped = (x0, x1, base, { humps, amp, curl, drift = 0, lean = 0, points }) => {
    const turn = Math.PI * humps
    const advance = (x1 - x0) / turn
    return range(points, (t) => {
      const phase = -Math.PI / 2 + t * turn
      const y = base - amp * h * Math.cos(phase) - t * drift * h
      return [x0 + advance * (phase + Math.PI / 2) - advance * curl * Math.sin(phase) + lean * (base - y), y]
    })
  }
  // A zigzag whose peaks shrink from `amp` to `amp * tail`.
  const zigzag = (x0, x1, base, { peaks, amp, tail, lean = 0 }) => Array.from({ length: peaks * 2 + 1 }, (_, i) => {
    const k = i / (peaks * 2)
    const up = i % 2 === 1
    const y = base - (up ? amp * h * (1 - (1 - tail) * k) : -amp * h * 0.25)
    return [x0 + (x1 - x0) * k + lean * (base - y), y]
  })
  // Every draw happens before the points are made: a value drawn per point would shake the line.
  let strokes
  switch (hand % 4) {
    case 0: {
      const [f1, a1, rise, f2, a2, mid, end] = [vary(3.2, 0.5), vary(0.55, 0.08), vary(0.15, 0.1), vary(2.4, 0.4), vary(0.4, 0.06), vary(0.52, 0.06), vary(0.45, 0.1)]
      strokes = [
        range(34, (t) => [ox + t * w * 0.55, oy - Math.sin(t * Math.PI * f1) * h * a1 - t * h * rise]),
        range(26, (t) => [ox + w * 0.5 + t * w * 0.5, oy + Math.sin(t * Math.PI * f2) * h * a2 - h * 0.1]),
        [[ox + w * 0.05, oy + h * 0.6], [ox + w * 0.5, oy + h * mid], [ox + w * 0.95, oy + h * end]],
      ]
      break
    }
    case 1: {
      const split = vary(0.56, 0.06)
      const lean = vary(0.2, 0.12)
      const first = { humps: vary(6, 0.8), amp: vary(0.55, 0.08), curl: vary(1.8, 0.25), drift: vary(0.1, 0.1), lean, points: 52 }
      const second = { humps: vary(3.6, 0.5), amp: vary(0.34, 0.06), curl: vary(1.4, 0.2), lean, points: 34 }
      const [reach, sag] = [vary(0.86, 0.06), vary(0.18, 0.06)]
      strokes = [
        looped(ox, ox + w * split, oy, first),
        looped(ox + w * (split + 0.02), ox + w, oy + h * 0.05, second),
        range(9, (t) => [ox + w * (0.98 - t * reach), oy + h * 0.7 + Math.sin(t * Math.PI) * h * sag - t * h * 0.1]),
      ]
      break
    }
    case 2: {
      const lean = vary(-0.25, 0.1)
      const split = vary(0.5, 0.05)
      const first = { peaks: Math.round(vary(4, 1)), amp: vary(0.75, 0.08), tail: vary(0.45, 0.1), lean }
      const second = { peaks: Math.round(vary(6, 1)), amp: vary(0.3, 0.06), tail: 0.7, lean }
      const [from, to] = [vary(0.08, 0.05), vary(0.3, 0.06)]
      strokes = [
        zigzag(ox, ox + w * split, oy, first),
        zigzag(ox + w * (split + 0.05), ox + w, oy + h * 0.15, second),
        [[ox + w * from, oy + h * 0.6], [ox + w * to, oy + h * 0.5]],
      ]
      break
    }
    default: {
      const r = h * vary(0.5, 0.06)
      const cx = ox + r * 1.1
      const [turns, f2, a2, rise, low, tilt] = [vary(1.25, 0.1), vary(7, 1.5), vary(0.16, 0.04), vary(0.12, 0.1), vary(0.66, 0.05), vary(0.1, 0.08)]
      strokes = [
        range(36, (t) => {
          const a = Math.PI / 2 - t * turns * Math.PI * 2
          return [cx + Math.cos(a) * r * 0.8 + t * w * 0.12, oy - h * 0.1 - Math.sin(a) * r]
        }),
        range(40, (t) => [ox + w * (0.24 + t * 0.76), oy + Math.sin(t * Math.PI * f2) * h * a2 - t * h * rise]),
        range(8, (t) => [ox + w * (0.08 + t * 0.9), oy + h * low - Math.sin(t * Math.PI) * h * 0.08 - t * h * tilt]),
      ]
    }
  }
  const mirror = hand > 0 && random() < 0.5
  const margin = 6
  const fit = ([x, y]) => [
    Math.min(Math.max(mirror ? 2 * (ox + w / 2) - x : x, box.x + margin), box.x + box.width - margin),
    Math.min(Math.max(y, box.y + margin), box.y + box.height - margin),
  ]
  // Mirrored, each stroke runs right to left; the words still come before the underline.
  return strokes.map((stroke) => (mirror ? [...stroke].reverse() : stroke).map(fit))
}

// A small deterministic PRNG (FNV-1a seed, mulberry32 steps) over a string.
function seededRandom(seed) {
  let state = 2166136261
  for (const char of seed) state = Math.imul(state ^ char.codePointAt(0), 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Segment {
  // `hands` counts the recording's signatures across its segments, so each
  // signer gets a hand of their own (signatureStrokes).
  constructor({ page, context, kind, raw = false, viewport = kind === 'phone' ? PHONE : DESKTOP, hands = { signed: 0 } }) {
    this.page = page
    this.hands = hands
    this.context = context
    this.kind = kind
    this.raw = raw
    this.viewport = viewport
    this.cues = []
    this.chapters = []
    this.events = []
    this.startedAt = Date.now() / 1000
    this.pointer = null
    this.pointerVisible = false
    // Raw pacing: when the last action finished, and which cues and chapters
    // were opened since then (they move to after the calm hold).
    this.lastActionEnd = null
    this.pendingBeat = []
    // Raw recordings: plays the recorder's own motion frame by frame (set by
    // Recorder.segment while the screencast runs), and how far the clip's
    // clock runs behind the wall clock because of it (s).
    this.stepper = null
    this.debt = 0
    this.frozenAt = null
  }

  get touch() {
    return this.kind === 'phone'
  }

  // A box in viewport CSS px, clipped to the viewport; `clipped` marks a
  // target (such as a whole page) larger than or partly outside the screen.
  vbox(box) {
    if (!box) return null
    const { width: vw, height: vh } = this.viewport
    const clamp = (value, max) => Math.min(max, Math.max(0, value))
    const x0 = clamp(box.x, vw)
    const y0 = clamp(box.y, vh)
    const x1 = clamp(box.x + box.width, vw)
    const y1 = clamp(box.y + box.height, vh)
    const out = boxOf({ x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) })
    if (x0 !== box.x || y0 !== box.y || x1 !== box.x + box.width || y1 !== box.y + box.height) out.clipped = true
    if (x1 <= x0 || y1 <= y0) out.offscreen = true
    return out
  }

  // The element's box once it has stopped moving (smooth scrolling in the
  // page or inside a dialog, opening animations), as the clip shows it.
  async settledBox(locator, { timeout = 3000 } = {}) {
    const deadline = Date.now() + timeout
    let last = await locator.boundingBox()
    let stable = 0
    while (Date.now() < deadline && stable < 3) {
      await wait(60)
      const box = await locator.boundingBox()
      const same = box && last && Math.abs(box.x - last.x) < 0.5 && Math.abs(box.y - last.y) < 0.5
        && Math.abs(box.width - last.width) < 0.5 && Math.abs(box.height - last.height) < 0.5
      stable = same ? stable + 1 : 0
      last = box
    }
    return last
  }

  // The clip's clock (epoch s): the wall clock less the time stepped changes
  // took beyond their frames; during one, the time of the frame it makes.
  clock() {
    return this.frozenAt ?? Date.now() / 1000 - this.debt
  }

  now() {
    return this.clock() - this.startedAt
  }

  // Everything the helpers do lands here, timed on the segment's clip, so
  // post-production can follow the action. Positions are viewport CSS px.
  log(event) {
    const entry = { t: round3(this.now()), ...event }
    this.events.push(entry)
    return entry
  }

  // Called when the screencast starts: nothing before it is on the clip.
  begin(startedAt) {
    this.startedAt = startedAt
    this.debt = 0
    this.frozenAt = null
    this.events = []
    this.cues = []
    this.chapters = []
    this.lastActionEnd = null
    this.pendingBeat = []
    if (!this.touch) {
      const at = this.pointer || this.parked()
      this.log(this.pointerVisible ? { type: 'pointer', x: r1(at.x), y: r1(at.y) } : { type: 'pointer', x: r1(at.x), y: r1(at.y), hidden: true })
    }
  }

  parked() {
    return { x: this.viewport.width * POINTER_PARK.x, y: this.viewport.height * POINTER_PARK.y }
  }

  // Raw mode: before the next action, hold the screen still until the beat
  // that just ended had RAW_CALM_MS of calm, then start the new beat's cues.
  async beforeAction() {
    if (!this.raw) return
    if (this.lastActionEnd !== null && this.pendingBeat.length) {
      const calm = (this.clock() - this.lastActionEnd) * 1000
      if (calm < RAW_CALM_MS) await wait(RAW_CALM_MS - calm)
      // The screen was still from the last action until now, so the new beat
      // may start anywhere after the calm; keep its lead time when it had one.
      const earliest = this.lastActionEnd - this.startedAt + RAW_CALM_MS / 1000
      const first = this.pendingBeat[0].start
      const delta = Math.max(0, earliest - first)
      if (delta > 0) {
        const firstCue = this.pendingBeat.find((item) => 'text' in item)
        const previous = firstCue ? this.cues[this.cues.indexOf(firstCue) - 1] : null
        if (previous && previous.end !== undefined && Math.abs(previous.end - firstCue.start) < 0.001) previous.end += delta
        for (const item of this.pendingBeat) {
          item.start += delta
          if (item.end !== undefined) item.end += delta
        }
        // A focus or marker logged since the line began (a sign step marks its
        // pad before its first tap) is part of the new beat, not of the calm
        // before it: the screen is still, so it moves with the line.
        for (const event of this.events) {
          if (OVERLAY_EVENTS.has(event.type) && event.t >= first - 0.001 && event.t < earliest) event.t = round3(earliest + 0.001)
        }
      }
    }
    this.pendingBeat = []
  }

  afterAction() {
    this.lastActionEnd = this.clock()
  }

  // Raw mode: the calm the last beat of a segment gets before it ends.
  async holdCalm() {
    if (!this.raw || this.lastActionEnd === null) return
    const calm = (this.clock() - this.lastActionEnd) * 1000
    if (calm < RAW_CALM_MS) await wait(RAW_CALM_MS - calm)
  }

  // Narration. A cue lasts until the next one, or until `quiet()`. `id` names
  // the script line a declarative scene marks (steps.mjs); it travels with
  // the cue into segments.json.
  say(text, { id } = {}) {
    this.quiet()
    if (process.env.HOW_TO_DEBUG) console.log('say', this.now().toFixed(2), Date.now() / 1000, text.slice(0, 20))
    const cue = id ? { start: this.now(), text, id } : { start: this.now(), text }
    this.cues.push(cue)
    this.pendingBeat.push(cue)
  }

  quiet() {
    const last = this.cues.at(-1)
    if (last && last.end === undefined) last.end = this.now()
  }

  chapter(title) {
    const chapter = { start: this.now(), title }
    this.chapters.push(chapter)
    this.pendingBeat.push(chapter)
  }

  async pause(ms) {
    await wait(ms)
  }

  async settle(ms = 600) {
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
    await wait(ms)
  }

  async goto(url, { settle = 900 } = {}) {
    await this.beforeAction()
    const event = this.log({ type: 'goto', url })
    await this.page.goto(url, { waitUntil: 'domcontentloaded' })
    await this.settle(settle)
    event.end = round3(this.now())
    this.afterAction()
  }

  async center(locator, { scroll = true } = {}) {
    await locator.waitFor({ state: 'visible', timeout: 20000 })
    if (scroll && this.stepper) {
      // A raw recording glides there frame by frame (the browser's own smooth
      // scroll runs on the wall clock and judders on the screencast).
      const t = round3(this.now())
      const inView = await locator.evaluate((element) => {
        const rect = element.getBoundingClientRect()
        return rect.top >= 60 && rect.bottom <= window.innerHeight - 40
      })
      const px = inView ? 0 : Number(await locator.evaluate(GLIDE, { block: 'center', stepped: true })) || 0
      if (px > 0.5) {
        const event = this.log({ type: 'scroll', auto: true, t })
        const ms = Math.round(Math.min(900, Math.max(450, 300 + px * 0.6)))
        event.glide = await this.stepGlide(px, ms, 'sine')
        event.target = this.vbox(await this.settledBox(locator))
        event.end = round3(this.now())
      }
    } else if (scroll) {
      const t = round3(this.now())
      // A target that cannot move (in a fixed header, or at the end of the
      // page) is no scroll: nothing is logged, nothing waited for. Whether
      // anything scrolled is read off the scrolling boxes, not the target (a
      // sticky one stays put while the page under it moves).
      const moved = await locator.evaluate(async (element) => {
        const rect = element.getBoundingClientRect()
        const inView = rect.top >= 60 && rect.bottom <= window.innerHeight - 40
        if (inView) return false
        const boxes = [document.scrollingElement]
        for (let n = element.parentElement; n; n = n.parentElement) {
          const style = getComputedStyle(n)
          if (/auto|scroll|overlay/.test(`${style.overflowY} ${style.overflowX}`)) boxes.push(n)
        }
        const before = boxes.map((n) => [n.scrollTop, n.scrollLeft])
        element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        await new Promise((resolve) => setTimeout(resolve, 50))
        const now = element.getBoundingClientRect()
        return Math.abs(now.top - rect.top) > 0.5 || Math.abs(now.left - rect.left) > 0.5
          || boxes.some((n, i) => Math.abs(n.scrollTop - before[i][0]) > 0.5 || Math.abs(n.scrollLeft - before[i][1]) > 0.5)
      })
      if (moved) {
        const event = this.log({ type: 'scroll', auto: true, t })
        await wait(300)
        event.target = this.vbox(await this.settledBox(locator))
        event.end = round3(this.now())
      }
    }
    const box = await this.settledBox(locator, { timeout: 1500 })
    if (!box) throw new Error('target has no box')
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
  }

  async movePointer(x, y) {
    if (this.touch) return
    await this.showPointer()
    const from = this.pointer || this.parked()
    const distance = Math.hypot(x - from.x, y - from.y)
    const ms = Math.round(Math.min(900, Math.max(320, distance * 1.1)))
    if (distance > 0.5) this.log({ type: 'move', from: { x: r1(from.x), y: r1(from.y) }, to: { x: r1(x), y: r1(y) }, ms })
    await this.page.evaluate(({ x, y, ms, tip }) => {
      const pointer = document.getElementById('__rec_pointer')
      if (!pointer) return
      pointer.style.setProperty('--rec-move', `${ms}ms`)
      pointer.style.transform = `translate(${x - tip.x}px, ${y - tip.y}px)`
      sessionStorage.setItem('__rec_pointer_xy', JSON.stringify({ x, y, visible: true }))
    }, { x, y, ms, tip: POINTER_TIP })
    await this.page.mouse.move(x, y, { steps: 6 })
    await wait(ms + 80)
    this.pointer = { x, y }
  }

  // The pointer is on screen only while it works: it fades in where it waits
  // before its first move, and out for a guided tour or a focus it would
  // cover. Both are logged (`pointer` events with show/hide).
  async showPointer() {
    if (this.touch || this.pointerVisible) return
    await this.setPointerVisible(true, POINTER_FADE_IN)
  }

  async hidePointer() {
    if (this.touch || !this.pointerVisible) return
    await this.setPointerVisible(false, POINTER_FADE_OUT)
  }

  async setPointerVisible(visible, ms) {
    const at = this.pointer || this.parked()
    await this.page.evaluate(({ visible, ms, at, tip }) => {
      const pointer = document.getElementById('__rec_pointer')
      if (!pointer) return
      pointer.style.setProperty('--rec-move', '0ms')
      pointer.style.setProperty('--rec-fade', `${ms}ms`)
      pointer.style.transform = `translate(${at.x - tip.x}px, ${at.y - tip.y}px)`
      pointer.style.opacity = visible ? '1' : '0'
      sessionStorage.setItem('__rec_pointer_xy', JSON.stringify({ x: at.x, y: at.y, visible }))
    }, { visible, ms, at, tip: POINTER_TIP }).catch(() => {})
    this.pointerVisible = visible
    const event = this.log({ type: 'pointer', x: r1(at.x), y: r1(at.y), [visible ? 'show' : 'hide']: true })
    await wait(ms + 20)
    event.end = round3(this.now())
  }

  // A focus box the pointer sits on: it leaves rather than cover the content.
  async clearPointerFrom(box) {
    if (this.touch || !this.pointerVisible || !box || !this.pointer) return
    const margin = 24
    const { x, y } = this.pointer
    if (x >= box.x - margin && x <= box.x + box.width + margin && y >= box.y - margin && y <= box.y + box.height + margin) {
      await this.hidePointer()
    }
  }

  // Until the element looks as the edit will keep it: fully opaque, itself
  // and every ancestor, at rest for three looks in a row, and no finite
  // animation running in it or around it. A cut that ends here ends on a
  // settled frame, never mid-fade. Returns the time it took (ms).
  async still(locator, { timeout = 6000 } = {}) {
    const started = Date.now()
    const element = locator.first()
    await element.waitFor({ state: 'visible', timeout })
    let last = null
    let calm = 0
    while (calm < 3 && Date.now() - started < timeout) {
      const state = await element.evaluate((node) => {
        const finite = (animation) => animation.playState === 'running'
          && Number.isFinite(animation.effect?.getComputedTiming?.().endTime)
        let opacity = 1
        let moving = node.getAnimations({ subtree: true }).some(finite)
        for (let n = node; n && n.nodeType === 1; n = n.parentElement) {
          opacity *= Number(getComputedStyle(n).opacity)
          if (n !== node && n.getAnimations().some(finite)) moving = true
        }
        const rect = node.getBoundingClientRect()
        return { opacity, moving, box: [rect.x, rect.y, rect.width, rect.height] }
      }).catch(() => null)
      const same = state && last && state.box.every((value, i) => Math.abs(value - last.box[i]) < 0.5)
      calm = state && same && !state.moving && state.opacity >= 0.999 ? calm + 1 : 0
      last = state
      if (calm < 3) await wait(60)
    }
    await wait(50)
    return Date.now() - started
  }

  async ripple(x, y, size = 40) {
    await this.page.evaluate(({ x, y, size }) => {
      const ripple = document.createElement('div')
      ripple.className = '__rec_ripple'
      Object.assign(ripple.style, { left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${size}px` })
      document.documentElement.appendChild(ripple)
      setTimeout(() => ripple.remove(), 500)
    }, { x, y, size }).catch(() => {})
  }

  // Tells post-production where to look while the narration talks about an
  // element that is not clicked. Never moves the pointer or scrolls, and
  // never fails the recording: a missing element is only reported.
  // `kind` tells post-production what the focus is for (a declarative tour
  // stop, a highlight); plain narration focus has none.
  async focus(locator, { label, kind, timeout = 4000 } = {}) {
    try {
      await locator.first().waitFor({ state: 'visible', timeout })
      const box = await this.settledBox(locator.first(), { timeout: 1500 })
      if (box) await this.clearPointerFrom(box)
      if (box) this.log(kind ? { type: 'focus', box: this.vbox(box), label, kind } : { type: 'focus', box: this.vbox(box), label })
    } catch {
      console.warn(`  ! focus target not visible${label ? `: ${label}` : ''}`)
    }
  }

  // A focus on an area that is no single element (a table column: its header
  // and the visible cells), as a box in viewport CSS px.
  async focusBox(box, { label, kind } = {}) {
    if (!box || !(box.width > 0 && box.height > 0)) {
      console.warn(`  ! focus area is empty${label ? `: ${label}` : ''}`)
      return null
    }
    await this.clearPointerFrom(box)
    return this.log(kind ? { type: 'focus', box: this.vbox(box), label, kind } : { type: 'focus', box: this.vbox(box), label })
  }

  // A span post-production removes (a spinner, a server round trip). Call the
  // returned function once the screen is worth watching again, or with the
  // clip time (s) it already was: a moment seen only after it passed (a
  // change the page made on its own) keeps the footage that led into it.
  cut(reason) {
    const event = this.log({ type: 'cut', reason })
    return (at) => {
      const now = this.now()
      event.end = round3(at === undefined ? now : Math.min(now, Math.max(event.t, at)))
    }
  }

  // A marker for post-production with no screen action of its own.
  mark(type, data = {}) {
    return this.log({ type, ...data })
  }

  // After the pointer travelled, the target may have moved (late layout
  // shifts); follow it so the logged and the clicked point are the same.
  async retarget(locator, at) {
    const box = await locator.boundingBox().catch(() => null)
    if (!box) return at
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    if (Math.hypot(x - at.x, y - at.y) > 2) await this.movePointer(x, y)
    return { x, y, box }
  }

  // The pressed control's own name, read from the page (see controlName).
  async controlLabel(locator) {
    const parts = await locator.first().evaluate((element) => {
      const text = (node) => (node ? node.innerText ?? node.textContent ?? '' : '')
      const ids = (element.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
      const field = ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)
      return {
        aria: element.getAttribute('aria-label') || ids.map((id) => text(document.getElementById(id))).join(' ') || null,
        text: field ? null : text(element),
        labels: element.labels?.length ? [...element.labels].map(text).join(' ') : null,
        placeholder: element.getAttribute('placeholder'),
        title: element.getAttribute('title'),
      }
    }).catch(() => null)
    return parts ? controlName(parts) : null
  }

  async hover(locator) {
    await this.beforeAction()
    const target = await this.center(locator)
    await this.movePointer(target.x, target.y)
    const { x, y, box } = await this.retarget(locator, target)
    this.log({ type: 'hover', x: r1(x), y: r1(y), box: this.vbox(box) })
    this.afterAction()
  }

  // `cut` (a reason) starts a cut at the press itself, after the ripple has
  // shown it and before the page can react, so no frame of the reaction (a
  // greyed button, a spinner) is kept however late the call returns; click then
  // returns the function that ends the cut.
  // `label` names the control in the video's tap label: a string, false for
  // none, or (by default) the control's own name (controlName).
  // Raw footage gets its ripple and click sound from the edit, at the logged
  // time, so raw mode draws no ripple in the page, and a raw tap is logged at
  // the touch itself (after its actionability checks), not 0.26 s ahead of it.
  async click(locator, { after = 700, force = false, cut, label } = {}) {
    await this.beforeAction()
    const target = await this.center(locator)
    const name = label === false ? null : typeof label === 'string' && label.trim() ? label.trim() : await this.controlLabel(locator)
    const named = name ? { label: name } : {}
    let end
    if (this.touch) {
      const { x, y, box } = target
      const tap = { type: 'tap', x: r1(x), y: r1(y), box: this.vbox(box), ...named }
      if (this.raw && !cut) {
        await wait(260)
        // The actionability checks of a tap, run as a trial click: a trial tap
        // still touches the screen (its events blocked), so the tap after it
        // is a double tap, which focuses a text box without moving the caret
        // into it, and the keys typed next are lost.
        await locator.click({ force, trial: true })
        this.log(tap)
        await locator.tap({ force: true })
      } else {
        this.log(tap)
        if (!this.raw) await this.ripple(x, y)
        await wait(260)
        if (cut) end = this.cut(cut)
        await locator.tap({ force })
      }
    } else {
      await this.movePointer(target.x, target.y)
      const { x, y, box } = await this.retarget(locator, target)
      this.log({ type: 'click', x: r1(x), y: r1(y), box: this.vbox(box), ...named })
      if (!this.raw) await this.ripple(x, y)
      if (cut) {
        await wait(CUT_PRESS_MS)
        end = this.cut(cut)
      }
      await locator.click({ force })
    }
    this.afterAction()
    await wait(after)
    return end
  }

  // A raw recording types at RAW_TYPE_DELAY ms a key unless the scene sets
  // `rawDelay` (a long sentence its narration has to keep up with).
  async type(target, text, { delay = 55, clear = false, rawDelay = RAW_TYPE_DELAY, settle = 350 } = {}) {
    const locator = await typingTarget(target)
    await this.click(locator, { after: 250 })
    if (clear) {
      await locator.fill('')
      await wait(150)
    }
    const event = this.log({ type: 'type', box: this.vbox(await locator.boundingBox()), text })
    await locator.pressSequentially(text, { delay: this.raw ? rawDelay : delay })
    event.end = round3(this.now())
    this.afterAction()
    await wait(settle)
  }

  // Keyboard-only input, into whatever has focus.
  async press(key, { after = 0 } = {}) {
    await this.beforeAction()
    await this.page.keyboard.press(key)
    this.log({ type: 'key', key, box: this.vbox(await this.activeBox()) })
    this.afterAction()
    if (after) await wait(after)
  }

  async keyboardType(text, { delay = 60, rawDelay = RAW_TYPE_DELAY } = {}) {
    await this.beforeAction()
    const event = this.log({ type: 'type', box: this.vbox(await this.activeBox()), text })
    await this.page.keyboard.type(text, { delay: this.raw ? rawDelay : delay })
    event.end = round3(this.now())
    this.afterAction()
  }

  async activeBox() {
    return this.page.evaluate(() => {
      const element = document.activeElement
      if (!element || element === document.body) return null
      const rect = element.getBoundingClientRect()
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }).catch(() => null)
  }

  async scrollBy(dy, ms = 900) {
    await this.beforeAction()
    const event = this.log({ type: 'scroll', dy })
    event.glide = await this.glide(this.page.locator('html'), { dy, ms })
    event.end = round3(this.now())
    this.afterAction()
  }

  async scrollTo(locator, ms = 900, { block = 'start' } = {}) {
    await this.beforeAction()
    const event = this.log({ type: 'scroll' })
    event.glide = await this.glide(locator, { ms, block })
    event.target = this.vbox(await this.settledBox(locator).catch(() => null))
    event.end = round3(this.now())
    this.afterAction()
  }

  // Several elements (a tour stop of a few fields) scrolled into view as one
  // group (groupScroll); the scroll's target is their union.
  async scrollToAll(locators, ms = 900, { block = 'center' } = {}) {
    const measure = async () => {
      const boxes = (await Promise.all(locators.map((locator) => locator.boundingBox()))).filter(Boolean)
      if (!boxes.length) throw new Error('none of the elements has a box')
      return groupScroll(boxes, this.viewport.height, block)
    }
    // In view already: no scroll, no glide time, nothing logged.
    if ((await measure()) === 0) return
    await this.beforeAction()
    const dy = await measure()
    const event = this.log({ type: 'scroll', dy })
    event.glide = await this.glide(this.page.locator('html'), { dy, ms })
    const after = (await Promise.all(locators.map((locator) => this.settledBox(locator).catch(() => null)))).filter(Boolean)
    event.target = this.vbox(unionBox(after))
    event.end = round3(this.now())
    this.afterAction()
  }

  // One eased scroll (GLIDE) that takes `ms` whether or not the page moves.
  // Logged with the scroll as { ms, px }: the footage check knows from it which
  // frames must change (px 0: the page stayed, and nothing has to). A raw
  // recording plays it frame by frame (stepGlide), so every frame of it moves.
  async glide(locator, { ms, dy = null, block = 'center', inline = 'nearest' }) {
    if (this.stepper) {
      const px = Number(await locator.evaluate(GLIDE, { dy, block, inline, stepped: true })) || 0
      if (px > 0.5) return this.stepGlide(px, ms, 'sine')
      await wait(ms)
      return { ms, px: 0 }
    }
    const started = Date.now()
    const px = await locator.evaluate(GLIDE, { ms, dy, block, inline })
    await wait(Math.max(0, ms - (Date.now() - started)))
    return { ms, px: Math.round(Number(px) || 0) }
  }

  // The planned glide (window.__recGlide, `px` long) played by the Stepper:
  // its log entry { ms, px, ease, stepped, frames } and what the page animated
  // or timed meanwhile (anims, js).
  async stepGlide(px, ms, ease) {
    const curve = EASES[ease]
    const played = await this.stepper.run(frameCount(ms), (k, n) => this.page.evaluate(GLIDE_TO, curve(k / n)))
    return { ms, px: Math.round(px), ease, ...played }
  }

  // A box that scrolls on its own (`selector`: a viewer, a dialog's body, a
  // list) glides to scrollTop `to` (clamped) over `ms` on `ease`, as one
  // action: logged as a scroll `within` it, with its glide. Frame by frame in
  // a raw recording, in real time otherwise. Returns how far it moved (signed
  // CSS px); a box already there logs and waits for nothing.
  async scrollWithin(selector, to, { ms = 900, ease = 'sine', within = 'box' } = {}) {
    if (!EASES[ease]) throw new Error(`scrollWithin: unknown ease "${ease}" (${Object.keys(EASES).join(', ')})`)
    const box = typeof selector === 'string' ? this.page.locator(selector).first() : selector
    if (Math.abs(Number(await box.evaluate(WITHIN_PLAN, to)) || 0) <= 0.5) return 0
    await this.beforeAction()
    const event = this.log({ type: 'scroll', dy: 0, within })
    // Planned again after the calm: the box may have moved meanwhile.
    const dy = Number(await box.evaluate(WITHIN_PLAN, to)) || 0
    event.dy = Math.round(dy)
    if (this.stepper) event.glide = await this.stepGlide(Math.abs(dy), ms, ease)
    else {
      await this.page.evaluate(GLIDE_RUN, { ms, ease })
      event.glide = { ms, px: Math.abs(event.dy), ease }
    }
    event.end = round3(this.now())
    this.afterAction()
    return event.dy
  }

  // A change of the page's own over `ms` that the recording must show
  // smoothly (a custom scroll, a reveal): `apply(e)` sets the state for eased
  // progress e (0 < e <= 1; the last call is 1). In a raw recording each call
  // is one output frame (1/30 s), captured once painted, with the page's CSS
  // animations stepped along; otherwise the calls run in real time. Logs
  // nothing and holds no calm (the step that calls it does); returns
  // { ms, ease, stepped, frames }, plus what ran meanwhile (anims, js).
  async animate({ ms, ease = 'sine', apply }) {
    const curve = EASES[ease]
    if (!curve) throw new Error(`animate: unknown ease "${ease}" (${Object.keys(EASES).join(', ')})`)
    if (typeof apply !== 'function') throw new Error('animate: apply(e) is required')
    if (this.stepper) return { ms, ease, ...(await this.stepper.run(frameCount(ms), (k, n) => apply(curve(k / n)))) }
    const started = Date.now()
    for (;;) {
      const p = ms > 0 ? Math.min(1, (Date.now() - started) / ms) : 1
      await apply(curve(p))
      if (p >= 1) break
      await wait(1000 / 60)
    }
    return { ms, ease, stepped: false }
  }

  // Takes the focus off whatever holds it (a form that focuses its first field
  // as it loads), so a guided look shows no focus ring or caret.
  async blurActive() {
    await this.page.evaluate(() => {
      const element = document.activeElement
      if (element && element !== document.body && typeof element.blur === 'function') element.blur()
    }).catch(() => {})
  }

  // A thumbnail candidate: full device pixels, PNG in raw mode.
  async shot() {
    return this.page.screenshot(this.raw ? { type: 'png' } : { type: 'jpeg', quality: 90 })
  }

  // A handwritten-looking signature, drawn with real pointer events: the
  // recording's n-th signature in hand n, varied by the signer's name.
  async sign(canvas, { signer } = {}) {
    await this.beforeAction()
    const { box } = await this.center(canvas)
    const strokes = signatureStrokes(box, { hand: this.hands.signed++, seed: signer || undefined })
    if (!this.touch) await this.movePointer(strokes[0][0][0], strokes[0][0][1])
    const event = this.log({ type: 'sign', box: this.vbox(box) })
    const touch = this.touch ? await this.context.newCDPSession(this.page) : null
    for (const stroke of strokes) {
      if (touch) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: stroke[0][0], y: stroke[0][1] }] })
        for (const [x, y] of stroke.slice(1)) {
          await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
          await wait(18)
        }
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await wait(120)
        continue
      }
      await this.page.mouse.move(stroke[0][0], stroke[0][1])
      await this.page.mouse.down()
      for (const [x, y] of stroke.slice(1)) {
        await this.page.mouse.move(x, y, { steps: 2 })
        await this.page.evaluate(({ x, y, tip }) => {
          const pointer = document.getElementById('__rec_pointer')
          if (pointer) {
            pointer.style.setProperty('--rec-move', '0ms')
            pointer.style.transform = `translate(${x - tip.x}px, ${y - tip.y}px)`
          }
        }, { x, y, tip: POINTER_TIP })
        await wait(14)
      }
      await this.page.mouse.up()
      await wait(120)
    }
    await touch?.detach()
    const last = strokes.at(-1).at(-1)
    this.pointer = { x: last[0], y: last[1] }
    if (!this.touch) {
      await this.page.evaluate((at) => sessionStorage.setItem('__rec_pointer_xy', JSON.stringify({ ...at, visible: true })), this.pointer).catch(() => {})
    }
    event.end = round3(this.now())
    this.afterAction()
    await wait(400)
  }
}

// Raw recordings: the motion the recorder makes itself (glides, `animate`) is
// captured frame by frame rather than by the screencast, which under load
// repeats frames and stamps them up to ~0.2 s late, so a scroll judders. For
// each output frame (1/30 s) the page is set to that frame's state, its CSS
// animations and transitions advance exactly 1/30 s (the document timeline is
// frozen meanwhile, so a reveal that starts during a glide plays at its own
// speed rather than ~4x fast), and the frame is captured once painted. A step
// takes ~120 ms at DPR 2.5, so the clip's clock falls behind the wall clock by
// the difference (Segment.debt): events, cues and the screencast frames after
// it move back by it, and the screencast's own frames from the change (and
// STEP_GUARD_MS after it) are dropped. Script timers and animation frames
// keep the wall clock: the ones a page sets meanwhile are logged (`js`).
export class Stepper {
  constructor({ cdp, framesDir, writes }) {
    this.cdp = cdp
    this.framesDir = framesDir
    this.writes = writes
    this.segment = null
    // Its frames ({ name, size, at: clip clock, stepped }), and the wall-clock
    // windows whose screencast frames are dropped, with the debt after each.
    this.frames = []
    this.windows = []
    this.count = 0
    this.active = false
    this.wallSeconds = 0
  }

  // Plays `n` output frames: `apply(k, n)` sets frame k's state (k = 1..n).
  // A CSS animation or transition still running after the last one (a reveal
  // the change set off) plays on, frame by frame, for up to STEP_DRAIN frames.
  // The timeline stays frozen through the guard after it, so the page holds
  // the state the clip holds; it runs again only once the screencast resumes.
  async run(n, apply) {
    const segment = this.segment
    const page = segment.page
    const w0 = Date.now() / 1000
    // Frame k shows the state k/30 s after the first output frame at or after now.
    const o0 = segment.startedAt + Math.ceil((segment.clock() - segment.startedAt) * FPS - 1e-6) / FPS
    const id = (this.count += 1)
    let done = 0
    let drained = 0
    let report = null
    const frame = async (k) => {
      await page.evaluate(STEP_FRAME, 1000 / FPS)
      const { data } = await this.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true })
      const buffer = Buffer.from(data, 'base64')
      const name = `g${String(id).padStart(3, '0')}-${String(k).padStart(3, '0')}.jpg`
      // Just before its output frame's time, so that frame shows it.
      this.frames.push({ name, size: buffer.length, at: o0 + k / FPS - 1e-4, stepped: id })
      this.writes.push(writeFile(join(this.framesDir, name), buffer))
      done = k
    }
    this.active = true
    let frozen = false
    try {
      frozen = await this.cdp.send('Animation.setPlaybackRate', { playbackRate: 0 }).then(() => true, () => false)
      await page.evaluate(() => window.__recProbe?.start()).catch(() => {})
      for (let k = 1; k <= n; k += 1) {
        segment.frozenAt = o0 + k / FPS
        await apply(k, n)
        await frame(k)
      }
      while (drained < STEP_DRAIN && await page.evaluate(STEP_BUSY).catch(() => false)) {
        drained += 1
        segment.frozenAt = o0 + (n + drained) / FPS
        await frame(n + drained)
      }
    } finally {
      segment.frozenAt = null
      report = await page.evaluate(() => window.__recProbe?.stop() ?? null).catch(() => null)
      const w1 = Date.now() / 1000
      segment.debt = w1 - (o0 + done / FPS)
      this.wallSeconds += w1 - w0
      await wait(STEP_GUARD_MS)
      await this.cdp.send('Animation.setPlaybackRate', { playbackRate: 1 }).catch(() => {})
      this.windows.push({ from: w0, to: Date.now() / 1000, debt: segment.debt })
      this.active = false
    }
    return {
      stepped: true,
      frames: n,
      ...(drained ? { drained } : {}),
      // The page's animations ran on the wall clock meanwhile (~4x fast).
      ...(frozen ? {} : { unfrozen: true }),
      ...(report?.anims?.length ? { anims: report.anims } : {}),
      ...(report?.js?.length ? { js: report.js } : {}),
    }
  }
}

// The clip's frames on its own clock: the screencast's (wall clock, those in
// a stepped window dropped, the rest moved back by the debt before them) and
// the Stepper's, in time order.
export function mergeFrames(frames, stepper) {
  if (!stepper?.windows?.length && !stepper?.frames?.length) return frames
  const { windows = [], frames: stepped = [] } = stepper
  const out = []
  let w = 0
  let debt = 0
  for (const frame of frames) {
    while (w < windows.length && frame.at > windows[w].to) {
      debt = windows[w].debt
      w += 1
    }
    if (w < windows.length && frame.at >= windows[w].from) continue
    out.push(debt ? { ...frame, at: frame.at - debt } : frame)
  }
  return [...out, ...stepped].sort((a, b) => a.at - b.at)
}

export class Recorder {
  // `raw: { dpr }` records native-size page frames for post-production
  // instead of the finished 1080p video: no cards, no phone stage, one MP4
  // per segment plus the action events (see README.md).
  // `workDir` holds the frames while a segment records (default: outDir); a
  // directory Spotlight does not index (*.noindex) keeps macOS from reading
  // every frame while the screencast writes it.
  constructor({ browser, baseUrl, outDir, workDir = outDir, storageState, hide = [], remove = [], raw = null }) {
    this.browser = browser
    this.raw = raw
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.outDir = outDir
    this.workDir = workDir
    this.storageState = storageState
    this.hide = hide
    this.remove = remove
    this.clips = []
    this.hands = { signed: 0 }
    mkdirSync(outDir, { recursive: true })
    mkdirSync(workDir, { recursive: true })
  }

  segmentDir() {
    const dir = join(this.workDir, `seg-${String(this.clips.length).padStart(2, '0')}`)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    return dir
  }

  viewport(kind) {
    if (!this.raw) return kind === 'phone' ? PHONE : DESKTOP
    return kind === 'phone'
      ? { ...RAW_PHONE, deviceScaleFactor: this.raw.dpr, screen: PHONE_SCREEN }
      : { ...DESKTOP, deviceScaleFactor: this.raw.dpr }
  }

  async newContext(kind, { storageState } = {}) {
    const viewport = this.viewport(kind)
    const context = await this.browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.deviceScaleFactor,
      isMobile: kind === 'phone',
      hasTouch: kind === 'phone',
      locale: 'he-IL',
      timezoneId: 'Asia/Jerusalem',
      colorScheme: 'light',
      storageState: storageState || undefined,
      userAgent: kind === 'phone'
        ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
        : undefined,
    })
    await context.addCookies([{
      name: CONSENT_COOKIE,
      value: encodeURIComponent(JSON.stringify({ version: 1, analytics: false, marketing: false, updated_at: new Date().toISOString() })),
      url: this.baseUrl,
    }])
    await context.addInitScript(overlayInitScript, {
      touch: kind === 'phone', hide: this.hide, remove: this.remove, raw: Boolean(this.raw), tip: POINTER_TIP, ease: POINTER_EASE, park: POINTER_PARK,
    })
    if (this.raw) await context.addInitScript(stepProbeInitScript)
    return context
  }

  // Records one segment. `prepare` runs before the screencast starts (to reach
  // the first screen); `body` is what the viewer sees. `storageState: null`
  // records a signed-out visitor, such as a customer opening a shared link.
  async segment(kind, { prepare, body, storageState = this.storageState, label } = {}) {
    const dir = this.segmentDir()
    const framesDir = join(dir, 'frames')
    mkdirSync(framesDir, { recursive: true })
    const context = await this.newContext(kind, { storageState })
    const page = await context.newPage()
    const viewport = this.viewport(kind)
    const segment = new Segment({ page, context, kind, raw: Boolean(this.raw), viewport, hands: this.hands })
    // Frames go to disk as they arrive: native-size raw frames would not fit
    // in memory for a whole segment.
    let frames = []
    const writes = []
    let endedAt
    let finalShot = null
    let stepper = null
    try {
      if (prepare) await prepare(segment)
      if (this.raw) {
        // Nothing half-loaded on the first frame: fonts, images and requests settle.
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
        await page.evaluate(() => document.fonts.ready).catch(() => {})
        await wait(900)
      }

      const cdp = await context.newCDPSession(page)
      if (this.raw) stepper = new Stepper({ cdp, framesDir, writes })
      cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
        // Ack first: Chrome sends the next frame only once this one is acked,
        // so a busy disk must not hold the screencast back.
        cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
        // A stepped change makes its own frames.
        if (stepper?.active) return
        const name = `f${String(frames.length).padStart(5, '0')}.jpg`
        const buffer = Buffer.from(data, 'base64')
        frames.push({ name, size: buffer.length, at: metadata.timestamp })
        writes.push(writeFile(join(framesDir, name), buffer))
      })
      await cdp.send('Page.startScreencast', {
        format: 'jpeg',
        quality: this.raw ? 95 : 92,
        maxWidth: Math.round(viewport.width * viewport.deviceScaleFactor),
        maxHeight: Math.round(viewport.height * viewport.deviceScaleFactor),
        everyNthFrame: 1,
      })
      for (let i = 0; i < 40 && frames.length === 0; i += 1) await wait(50)
      segment.begin(frames[0]?.at ?? Date.now() / 1000)
      if (stepper) {
        stepper.segment = segment
        segment.stepper = stepper
      }
      if (process.env.HOW_TO_DEBUG) console.log('start', segment.startedAt, Date.now() / 1000, frames.slice(0, 3).map((f) => f.at))

      try {
        await body(segment)
        await segment.holdCalm()
      } catch (error) {
        await page.screenshot({ path: join(dir, 'error.png') }).catch(() => {})
        throw error
      }
      segment.quiet()
      // On the clip's clock: a stepped change's extra wall time is not on it.
      endedAt = segment.clock()
      segment.stepper = null
      await cdp.send('Page.stopScreencast').catch(() => {})
      if (this.raw) finalShot = await page.screenshot({ type: 'png' })
    } finally {
      await context.close()
      await Promise.all(writes)
    }

    if (this.raw) {
      const shot = mergeFrames(frames, stepper)
      const clip = await encodeFrames({ kind, dir, framesDir, frames: shot, startedAt: segment.startedAt, endedAt, raw: true })
      const index = this.clips.length + 1
      const name = `seg-${String(index).padStart(2, '0')}`
      const root = dirname(this.outDir)
      renameSync(clip.file, join(root, `${name}.mp4`))
      writeFileSync(join(root, `${name}.png`), finalShot)
      rmSync(dir, { recursive: true, force: true })
      const duration = clip.duration
      const cues = segment.cues.map((cue, i) => ({
        start: round3(Math.max(0, cue.start)),
        end: round3(Math.min(cue.end ?? segment.cues[i + 1]?.start ?? duration, duration)),
        text: cue.text,
        ...(cue.id ? { id: cue.id } : {}),
      }))
      const events = [
        ...segment.events,
        ...cues.map((cue) => ({ t: cue.start, type: 'say', text: cue.text, end: cue.end, ...(cue.id ? { id: cue.id } : {}) })),
      ].sort((a, b) => a.t - b.t)
      this.clips.push({
        file: `${name}.mp4`,
        kind,
        label: label || null,
        viewport: { width: viewport.width, height: viewport.height },
        ...(viewport.screen ? { screen: viewport.screen } : {}),
        dpr: viewport.deviceScaleFactor,
        width: clip.width,
        height: clip.height,
        duration,
        // Where the recording ends on the clip (the edit uses nothing after it).
        recorded: round3(endedAt - segment.startedAt),
        capture: {
          ...captureStats(shot, segment.startedAt, segment.events),
          ...(stepper?.count ? { stepped: { changes: stepper.count, frames: stepper.frames.length, wallSeconds: round(stepper.wallSeconds) } } : {}),
          ...(clip.blended ? { blended: clip.blended } : {}),
        },
        cues,
        chapters: segment.chapters.map((chapter) => ({ start: round3(Math.max(0, chapter.start)), title: chapter.title })),
        events,
      })
      frames = null
      return segment
    }

    const stage = kind === 'phone' ? await this.renderHtml(join(dir, 'stage.png'), phoneStageHtml({ label, baseUrl: this.baseUrl })) : null
    const clip = await encodeFrames({ kind, dir, framesDir, frames, startedAt: segment.startedAt, endedAt, stage })
    frames = null
    this.clips.push({ file: clip.file, duration: clip.duration, cues: segment.cues, chapters: segment.chapters })
    return segment
  }

  async renderHtml(file, html, { width = FRAME.width, height = FRAME.height, type = 'png' } = {}) {
    const context = await this.browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'he-IL' })
    try {
      const page = await context.newPage()
      await page.route(`${this.baseUrl}/__how_to_video_card__`, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }))
      await page.goto(`${this.baseUrl}/__how_to_video_card__`)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForLoadState('networkidle').catch(() => {})
      await wait(200)
      await page.screenshot({ path: file, type, ...(type === 'jpeg' ? { quality: 90 } : {}) })
    } finally {
      await context.close()
    }
    return file
  }

  // A still card (title or closing) held for `seconds`, with optional cues
  // spread evenly across it.
  async card({ html, seconds, cues = [], chapter }) {
    const dir = this.segmentDir()
    const still = await this.renderHtml(join(dir, 'card.png'), html)
    const file = join(dir, 'clip.mp4')
    encodeStill(still, seconds, file)
    this.clips.push({
      file,
      duration: probeDuration(file),
      cues: cues.map((text, i) => ({ start: (seconds / cues.length) * i, end: (seconds / cues.length) * (i + 1), text })),
      chapters: chapter ? [{ start: 0, title: chapter }] : [],
    })
  }

  // Joins the clips and returns the timeline: cues and chapters shifted onto
  // the final video.
  finish(file) {
    const list = join(this.outDir, 'clips.ffconcat')
    writeFileSync(list, `ffconcat version 1.0\n${this.clips.map((clip) => `file '${clip.file}'`).join('\n')}\n`)
    run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', file])

    let offset = 0
    const cues = []
    const chapters = []
    for (const clip of this.clips) {
      clip.cues.forEach((cue, i) => {
        const next = clip.cues[i + 1]
        const start = Math.max(0, cue.start)
        const end = Math.min(cue.end ?? next?.start ?? clip.duration, clip.duration)
        if (end - start < 0.6) return
        cues.push({ start: round(offset + start), end: round(offset + end), text: cue.text })
      })
      for (const chapter of clip.chapters) chapters.push({ start: round(offset + Math.max(0, chapter.start)), title: chapter.title })
      offset += clip.duration
    }
    // YouTube only accepts a chapter list that starts at 00:00, so the opening
    // card belongs to the first chapter.
    if (chapters.length) chapters[0].start = 0
    return { duration: round(probeDuration(file)), cues, chapters }
  }
}

// How many frames the screencast delivered while the pointer travelled or the
// page scrolled, over the whole step windows (kept in segments.json as a rough
// hint: a step that never moved the page counts as slow here, so judge
// smoothness on the encoded file's changing frames instead). A stepped glide's
// frames are the recorder's, not the screencast's: it is left out.
export function captureStats(frames, startedAt, events) {
  const times = frames.filter((frame) => !frame.stepped).map((frame) => frame.at - startedAt)
  const windows = events
    .map((event) => {
      if (event.type === 'move') return [event.t, event.t + event.ms / 1000]
      if (event.type === 'scroll' && event.end && !event.glide?.stepped) return [event.t, event.end]
      return null
    })
    .filter((window) => window && window[1] - window[0] >= 0.25)
  let activeSeconds = 0
  let activeFrames = 0
  for (const [start, end] of windows) {
    activeSeconds += end - start
    activeFrames += times.filter((t) => t >= start && t < end).length
  }
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)
  return {
    frames: times.length,
    activeFps: activeSeconds ? Math.round((activeFrames / activeSeconds) * 10) / 10 : null,
    activeSeconds: Math.round(activeSeconds * 10) / 10,
    medianGapMs: gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)] * 1000) : null,
  }
}

// The screencast frames on a constant 30 fps clock, as an ffconcat list: each
// output frame shows the latest screencast frame captured at or before its
// time. The screencast delivers up to 60 frames a second in bursts, so giving
// every captured frame a minimum display time would stretch busy moments and
// drift the captions. `total` frames cover startedAt..endedAt exactly.
export function frameRuns(frames, { startedAt, endedAt, dir = '.' }) {
  const runs = []
  const total = Math.max(1, Math.ceil((endedAt - startedAt) * FPS - 1e-6))
  let source = 0
  for (let k = 0; k < total; k += 1) {
    const t = startedAt + k / FPS
    while (source + 1 < frames.length && frames[source + 1].at <= t) source += 1
    const last = runs.at(-1)
    if (last && last.source === source) last.count += 1
    else runs.push({ source, count: 1 })
  }
  return { lines: concatLines(runs, frames, { dir }), runs, total }
}

// The runs as an ffconcat list; a run with a blend (holeFills) shows its frame
// once, then the blend for the rest. Each image is read at 30 fps (`option
// framerate`): a still image's own time base is 1/25 s, and on it the 1/30 s
// steps of the list round onto 25 a second, so one frame in six repeated.
export function concatLines(runs, frames, { dir = '.', blends = new Map() } = {}) {
  const lines = ['ffconcat version 1.0']
  const entry = (name, count) => lines.push(`file '${join(dir, name)}'`, `option framerate ${FPS}`, `duration ${(count / FPS).toFixed(6)}`)
  runs.forEach((run, i) => {
    const blend = blends.get(i)
    if (blend && run.count > 1) {
      entry(frames[run.source].name, 1)
      entry(blend, run.count - 1)
    } else {
      entry(frames[run.source].name, run.count)
    }
  })
  // ffconcat ignores the last entry's duration unless the entry is repeated.
  lines.push(...lines.slice(-3, -1))
  return lines
}

// Raw clips: a screencast frame shown twice in the middle of motion (a frame
// a busy screencast did not deliver in time) is a hitch; its
// second showing becomes the halfway blend of it and the next frame. Only a
// run of two between runs of at most two, one of them a single frame: still
// stretches, typing (every frame two or more long), cuts into a still screen
// and stepped frames (Stepper) are left alone. { run, from, to } per blend:
// the run's index, and the frames it blends.
export function holeFills(runs, frames) {
  const fills = []
  for (let i = 1; i + 1 < runs.length; i += 1) {
    const [prev, run, next] = [runs[i - 1], runs[i], runs[i + 1]]
    if (run.count !== 2 || prev.count > 2 || next.count > 2 || (prev.count !== 1 && next.count !== 1)) continue
    if (frames[run.source].stepped || frames[next.source].stepped) continue
    fills.push({ run: i, from: run.source, to: next.source })
  }
  return fills
}

const runAsync = (cmd, args) => new Promise((resolve, reject) => {
  const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk })
  child.on('error', reject)
  child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} failed (${code}): ${stderr.slice(-500)}`))))
})

// The blends holeFills asks for, a few ffmpeg processes at a time: a Map of run
// index to the blend's file name (a blend that fails is left out).
async function blendFrames(fills, frames, framesDir) {
  const blends = new Map()
  let next = 0
  const worker = async () => {
    while (next < fills.length) {
      const fill = fills[next]
      next += 1
      const name = `b${String(fill.run).padStart(5, '0')}.jpg`
      await runAsync('ffmpeg', [
        '-v', 'error', '-y', '-i', join(framesDir, frames[fill.from].name), '-i', join(framesDir, frames[fill.to].name),
        '-filter_complex', '[0:v][1:v]blend=all_mode=average', '-frames:v', '1', '-q:v', '2', join(framesDir, name),
      ]).then(() => blends.set(fill.run, name), () => {})
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, fills.length) }, worker))
  return blends
}

async function encodeFrames({ kind, dir, framesDir, frames: captured, startedAt, endedAt, stage, raw = false }) {
  if (!captured.length) throw new Error('segment captured no frames')
  // A navigation can hand the screencast one blank frame before the next page
  // paints. A flat frame compresses to a tiny JPEG, so drop those outliers.
  const sizes = captured.map((frame) => frame.size).sort((a, b) => a - b)
  const median = sizes[Math.floor(sizes.length / 2)]
  const frames = captured.filter((frame, i) => i === 0 || frame.size >= median * 0.2)
  const { runs, total } = frameRuns(frames, { startedAt, endedAt, dir: framesDir })
  const blends = raw ? await blendFrames(holeFills(runs, frames), frames, framesDir) : new Map()
  const lines = concatLines(runs, frames, { dir: framesDir, blends })
  writeFileSync(join(dir, 'frames.ffconcat'), `${lines.join('\n')}\n`)

  const file = join(dir, 'clip.mp4')
  const input = ['-y', '-f', 'concat', '-safe', '0', '-i', join(dir, 'frames.ffconcat')]
  let filter
  let codec = ['-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-tune', 'stillimage']
  if (raw) {
    // Native size (even dimensions for yuv420p), nothing composed around it.
    filter = `[0:v]crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0,scale=flags=lanczos:in_color_matrix=bt601:out_color_matrix=bt709:out_range=tv,setsar=1,fps=${FPS},format=yuv420p[v]`
    codec = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '12', '-profile:v', 'high', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart']
  } else if (kind === 'phone') {
    input.push('-loop', '1', '-i', stage)
    const top = (FRAME.height - PHONE_ON_FRAME.height) / 2
    filter = `[0:v]scale=${PHONE_ON_FRAME.width}:${PHONE_ON_FRAME.height}:flags=lanczos,setsar=1[p];`
      + `[1:v][p]overlay=${PHONE_ON_FRAME.left}:${top}:shortest=1,fps=${FPS},format=yuv420p[v]`
  } else {
    filter = `[0:v]scale=${FRAME.width}:${FRAME.height}:flags=lanczos,setsar=1,fps=${FPS},format=yuv420p[v]`
  }
  run('ffmpeg', [
    ...input,
    '-filter_complex', filter, '-map', '[v]',
    ...codec,
    // The concat list repeats its last entry (so that entry keeps its
    // duration), which shows the last still stretch a second time: stop at
    // the recording's end.
    '-frames:v', String(total),
    '-r', String(FPS), '-an', file,
  ])
  rmSync(framesDir, { recursive: true, force: true })
  const [width, height] = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).trim().split(',').map(Number)
  return { file, duration: probeDuration(file), width, height, blended: blends.size }
}

export function vttTimestamp(seconds) {
  const ms = Math.round(seconds * 1000)
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const rest = ms % 1000
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(rest).padStart(3, '0')}`
}

export function toVtt(cues) {
  const body = cues.map((cue, i) => `${i + 1}\n${vttTimestamp(cue.start)} --> ${vttTimestamp(cue.end)}\n${cue.text}`).join('\n\n')
  return `WEBVTT\n\n${body}\n`
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const fontFace = (baseUrl) => `@font-face{font-family:Rubik;src:url(${baseUrl}/fonts/rubik/Rubik-VariableFont_wght.woff2) format('woff2');font-weight:300 900}`

export function phoneStageHtml({ label = {}, baseUrl }) {
  const top = (FRAME.height - PHONE_ON_FRAME.height) / 2
  return `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><style>
    ${fontFace(baseUrl)}
    html,body{margin:0;width:${FRAME.width}px;height:${FRAME.height}px;overflow:hidden;font-family:Rubik,sans-serif}
    body{background:linear-gradient(135deg,#eef4ff 0%,#f8fafc 55%,#e8f6fb 100%);position:relative;overflow:hidden}
    .bezel{position:absolute;left:${PHONE_ON_FRAME.left - 14}px;top:${top - 14}px;width:${PHONE_ON_FRAME.width + 28}px;height:${PHONE_ON_FRAME.height + 28}px;border-radius:40px;background:#0f172a;box-shadow:0 30px 80px rgba(15,23,42,.28)}
    .label{position:absolute;right:200px;top:50%;transform:translateY(-50%);width:860px;color:#0f172a}
    .label p{margin:0;font-size:64px;font-weight:700;line-height:1.22;text-wrap:balance}
    .label span{display:block;margin-top:28px;font-size:36px;font-weight:500;line-height:1.4;color:#1d4ed8}
  </style></head><body><div class="bezel"></div><div class="label"><p>${escapeHtml(label.title)}</p><span>${escapeHtml(label.note)}</span></div></body></html>`
}

export function titleCardHtml({ baseUrl, title, subtitle }) {
  return `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><style>
    ${fontFace(baseUrl)}
    html,body{margin:0;width:${FRAME.width}px;height:${FRAME.height}px;overflow:hidden;font-family:Rubik,sans-serif}
    body{background:#0b1220;color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 170px;box-sizing:border-box;position:relative;overflow:hidden}
    body:before{content:"";position:absolute;left:-260px;bottom:-420px;width:980px;height:980px;border-radius:50%;background:radial-gradient(circle,#2563eb 0%,rgba(37,99,235,0) 68%);opacity:.5}
    h1{margin:0;font-size:92px;line-height:1.15;font-weight:700;max-width:1500px;text-wrap:balance;position:relative}
    p{margin:40px 0 0;font-size:42px;line-height:1.4;color:#cbd5e1;max-width:1400px;position:relative;text-wrap:pretty}
    .brand{position:absolute;bottom:90px;right:170px;display:flex;align-items:center;gap:22px;font-size:38px;font-weight:600;color:#e2e8f0}
    .brand img{height:64px;width:64px;border-radius:16px;background:#fff;padding:8px;box-sizing:border-box}
    .brand bdi{color:#93c5fd}
  </style></head><body><h1>${escapeHtml(title)}</h1>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
  <div class="brand"><img src="${baseUrl}/img/logo-96.png" alt=""><span>Formy · <bdi dir="ltr">formy.co.il</bdi></span></div></body></html>`
}

export function thumbnailHtml({ baseUrl, headline, accent, shot, portrait = false }) {
  return `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><style>
    ${fontFace(baseUrl)}
    html,body{margin:0;width:${FRAME.width}px;height:${FRAME.height}px;overflow:hidden;font-family:Rubik,sans-serif}
    body{background:#0b1220;position:relative;overflow:hidden}
    body:before{content:"";position:absolute;left:-200px;top:-300px;width:1300px;height:1300px;border-radius:50%;background:radial-gradient(circle,#1d4ed8 0%,rgba(29,78,216,0) 65%);opacity:.55}
    .shot{position:absolute;left:-40px;top:170px;width:1120px;border-radius:26px;box-shadow:0 40px 120px rgba(0,0,0,.6);border:6px solid #1e293b}
    .shot.portrait{left:200px;top:70px;width:auto;height:940px;border-radius:44px;border-width:14px;border-color:#0f172a}
    h1{position:absolute;right:100px;top:46%;transform:translateY(-50%);width:760px;margin:0;color:#fff;font-size:112px;line-height:1.08;font-weight:800;text-wrap:balance}
    h1 span{display:block;color:#93c5fd}
    .brand{position:absolute;right:100px;bottom:80px;display:flex;align-items:center;gap:18px;color:#e2e8f0;font-size:42px;font-weight:700}
    .brand img{height:64px;width:64px;border-radius:14px;background:#fff;padding:8px;box-sizing:border-box}
  </style></head><body><img class="shot${portrait ? ' portrait' : ''}" src="${shot}" alt=""><h1>${escapeHtml(headline)}${accent ? `<span>${escapeHtml(accent)}</span>` : ''}</h1>
  <div class="brand"><img src="${baseUrl}/img/logo-96.png" alt=""><span>Formy</span></div></body></html>`
}

export function pdfCardHtml({ baseUrl, image }) {
  return `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><style>
    ${fontFace(baseUrl)}
    html,body{margin:0;width:${FRAME.width}px;height:${FRAME.height}px;overflow:hidden;font-family:Rubik,sans-serif}
    body{background:linear-gradient(135deg,#eef4ff 0%,#f8fafc 55%,#e8f6fb 100%);position:relative}
    img{position:absolute;left:260px;top:40px;height:1000px;box-shadow:0 30px 80px rgba(15,23,42,.25);border-radius:6px;background:#fff}
    .label{position:absolute;right:170px;top:50%;transform:translateY(-50%);width:640px;color:#0f172a}
    .label p{margin:0;font-size:64px;font-weight:700;line-height:1.2}
    .label span{display:block;margin-top:24px;font-size:36px;color:#1d4ed8;font-weight:500;line-height:1.4}
  </style></head><body><img src="${image}" alt=""><div class="label"><p>ה-PDF של התשובה</p><span>הפרטים והחתימה, בעברית</span></div></body></html>`
}
