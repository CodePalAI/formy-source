/**
 * The Formy asterisk as a lit object, for the AI generation wait.
 *
 * Loaded only by `AiGenerationMark.vue`, and only through a dynamic import once
 * the overlay is already on screen, so three.js never reaches the main bundle
 * and never delays the first frame of the wait. The 2D mark stays up until this
 * module has rendered its first frame, and comes back if the context is lost.
 *
 * What it shows, and why:
 * - The mark is extruded from the brand's own outline (`mark-path.js`), with a
 *   clearcoat and a thin-film iridescence, lit by an environment built from
 *   the brand's cyan, blue and white rather than a stock studio HDR.
 * - It turns one sixth of a revolution each time a phase begins. The mark has
 *   six arms, so every turn lands on an identical silhouette: a dial clicking
 *   forward, not a loader spinning in place.
 * - One card per phase rides an orbit around it. Each lights while its phase
 *   runs and is checked once it is done, and the orbit's arc fills with the
 *   same honest, never-arriving progress the rail reports.
 * - On a real result the accent turns emerald, the cards close ranks and the
 *   mark settles with a final turn. Nothing here marks completion early.
 */
import {
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Scene,
  Shape,
  Vector3,
  WebGLRenderer,
} from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MARK_CENTER, MARK_SIZE, parseMarkPath } from './mark-path.js'

// Brand values, mirrored from `css/tokens.css` (accent-400/300, brand-300/400,
// brand-950) and the overlay's emerald completion pair.
const RUN_ACCENT = new Color('#22d3ee')
const RUN_ACCENT_BRIGHT = new Color('#67e8f9')
const DONE_ACCENT = new Color('#34d399')
const DONE_ACCENT_BRIGHT = new Color('#6ee7b7')
const BRAND_BLUE = new Color('#4f98ff')
const BRAND_SKY = new Color('#82bbff')
const BRAND_DEEP = new Color('#0b1230')
const WHITE = new Color('#ffffff')
const MARK_CROWN = new Color('#a5f3fc')
const MARK_FOOT = new Color('#4f6fd8')

const MARK_UNITS = 2
const MARK_DEPTH = 0.3
const ORBIT_RADIUS = 1.66
const ORBIT_RADIUS_DONE = 1.5
const ORBIT_ELEVATION = 0.3
const ORBIT_ROLL = -0.16
const ARC_SEGMENTS = 192
const TUBE_SIDES = 6
const FRAMING = 4.5
const FOV = 28
const TICK = Math.PI / 3

function damp(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt))
}

function markShape() {
  const scale = MARK_UNITS / MARK_SIZE
  const point = (x, y) => [(x - MARK_CENTER.x) * scale, (MARK_CENTER.y - y) * scale]
  const shape = new Shape()
  for (const { type, args } of parseMarkPath()) {
    if (type === 'M') shape.moveTo(...point(args[0], args[1]))
    else if (type === 'L') shape.lineTo(...point(args[0], args[1]))
    else if (type === 'C') {
      shape.bezierCurveTo(
        ...point(args[0], args[1]),
        ...point(args[2], args[3]),
        ...point(args[4], args[5]),
      )
    } else if (type === 'Z') shape.closePath()
  }
  return shape
}

/**
 * Extruded with a generous bevel, then welded and re-normalled, so the rim
 * reads as one rounded, poured edge instead of a cap glued to a wall — the
 * difference between a glass object and an extruded logo.
 */
function markGeometry() {
  let geometry = new ExtrudeGeometry(markShape(), {
    depth: MARK_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.075,
    bevelSegments: 6,
    curveSegments: 14,
  })
  geometry.deleteAttribute('normal')
  geometry.deleteAttribute('uv')
  geometry = mergeVertices(geometry, 1e-4)
  geometry.computeVertexNormals()
  geometry.translate(0, 0, -MARK_DEPTH / 2)
  // The brand mark's own gradient, cyan at the crown to slate-blue at the
  // foot, baked per vertex so it turns with the object instead of the screen.
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox
  const position = geometry.getAttribute('position')
  const colors = new Float32Array(position.count * 3)
  const tint = new Color()
  for (let i = 0; i < position.count; i += 1) {
    const t = (position.getY(i) - min.y) / (max.y - min.y)
    tint.copy(MARK_FOOT).lerp(MARK_CROWN, t * t * (3 - 2 * t))
    tint.toArray(colors, i * 3)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

function roundedRect(width, height, radius) {
  const shape = new Shape()
  const x = -width / 2
  const y = -height / 2
  shape.moveTo(x + radius, y)
  shape.lineTo(x + width - radius, y)
  shape.quadraticCurveTo(x + width, y, x + width, y + radius)
  shape.lineTo(x + width, y + height - radius)
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  shape.lineTo(x + radius, y + height)
  shape.quadraticCurveTo(x, y + height, x, y + height - radius)
  shape.lineTo(x, y + radius)
  shape.quadraticCurveTo(x, y, x + radius, y)
  return shape
}

/**
 * A tube around the orbit whose triangles run in order along it, so the
 * filled arc is a draw range on one static buffer rather than geometry
 * rebuilt every second. Points are in the orbit's own plane (XY).
 */
function orbitTube(radius, thickness) {
  const positions = []
  const indices = []
  const centre = new Vector3()
  const outward = new Vector3()
  const normal = new Vector3(0, 0, 1)
  for (let s = 0; s <= ARC_SEGMENTS; s += 1) {
    // Starts at the front of the orbit and runs toward screen-left, the same
    // direction the right-to-left rail fills in.
    const theta = -Math.PI / 2 - (s / ARC_SEGMENTS) * Math.PI * 2
    centre.set(Math.cos(theta) * radius, Math.sin(theta) * radius, 0)
    outward.copy(centre).normalize()
    for (let k = 0; k < TUBE_SIDES; k += 1) {
      const phi = (k / TUBE_SIDES) * Math.PI * 2
      const r = Math.cos(phi) * thickness
      const z = Math.sin(phi) * thickness
      positions.push(centre.x + outward.x * r + normal.x * z, centre.y + outward.y * r + normal.y * z, z)
    }
  }
  for (let s = 0; s < ARC_SEGMENTS; s += 1) {
    for (let k = 0; k < TUBE_SIDES; k += 1) {
      const a = s * TUBE_SIDES + k
      const b = s * TUBE_SIDES + ((k + 1) % TUBE_SIDES)
      const c = a + TUBE_SIDES
      const d = b + TUBE_SIDES
      indices.push(a, c, b, b, c, d)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  return geometry
}

/**
 * Formy's light, as an environment: a deep navy room with a white softbox
 * overhead, a cyan strip on one side and brand blue on the other. Everything
 * the glass reflects is a brand colour, so the iridescence shifts inside the
 * palette instead of borrowing a photo studio's.
 */
function brandEnvironment(renderer) {
  const room = new Scene()
  const disposables = []
  const add = (geometry, material, position) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(...position)
    mesh.lookAt(0, 0, 0)
    room.add(mesh)
    disposables.push(geometry, material)
  }
  add(new BoxGeometry(12, 12, 12), new MeshBasicMaterial({ color: BRAND_DEEP, side: BackSide }), [0, 0, 0])
  const panel = (w, h, color, strength, position) => add(
    new PlaneGeometry(w, h),
    new MeshBasicMaterial({ color: color.clone().multiplyScalar(strength) }),
    position,
  )
  panel(7, 1.6, WHITE, 4.2, [0, 5.4, 1.2])
  panel(1.1, 7, RUN_ACCENT, 3.2, [-5.4, 0.2, 1.4])
  panel(1.1, 7, BRAND_BLUE, 2.8, [5.4, -0.4, -0.8])
  panel(5, 5, BRAND_SKY, 0.5, [0, -0.6, 5.4])
  panel(3, 0.5, WHITE, 2.4, [1.6, -5.4, 2])

  const pmrem = new PMREMGenerator(renderer)
  const texture = pmrem.fromScene(room, 0.03).texture
  pmrem.dispose()
  disposables.forEach(item => item.dispose())
  return texture
}

function buildCard(index) {
  const group = new Group()
  const slabGeometry = new ExtrudeGeometry(roundedRect(0.8, 0.29, 0.08), {
    depth: 0.03,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 3,
    curveSegments: 6,
  })
  slabGeometry.translate(0, 0, -0.015)
  const slab = new Mesh(slabGeometry, new MeshPhysicalMaterial({
    color: new Color('#eef6ff'),
    metalness: 0.1,
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    transparent: true,
    opacity: 0,
    emissive: RUN_ACCENT.clone(),
    emissiveIntensity: 0,
  }))
  group.add(slab)

  // A field, drawn the way Formy draws one in Hebrew: the box at the right,
  // the label running left from it.
  const face = 0.03
  const box = new Mesh(new PlaneGeometry(0.12, 0.12), new MeshBasicMaterial({ color: WHITE.clone(), transparent: true, opacity: 0 }))
  box.position.set(0.27, 0, face)
  group.add(box)
  const label = new Mesh(new PlaneGeometry(0.34, 0.04), new MeshBasicMaterial({ color: new Color('#1e336f'), transparent: true, opacity: 0 }))
  label.position.set(-0.04, 0.04, face)
  group.add(label)
  const line = new Mesh(new PlaneGeometry(0.22, 0.03), new MeshBasicMaterial({ color: new Color('#1e336f'), transparent: true, opacity: 0 }))
  line.position.set(0.02, -0.042, face)
  group.add(line)

  return {
    group,
    slab,
    box,
    label,
    line,
    index,
    // Animated values, eased toward their targets every frame.
    lit: 0,
    filled: 0,
    presence: 0,
    scale: 0.6,
    arrival: 0,
  }
}

function disposeTree(root) {
  root.traverse((node) => {
    if (node.geometry) node.geometry.dispose()
    if (node.material) [].concat(node.material).forEach(material => material.dispose())
  })
}

/**
 * Builds the scene into `canvas` and starts it. Returns `null` when the
 * browser cannot give a WebGL context, so the caller keeps its 2D mark.
 */
export function createMarkScene(canvas, { reducedMotion = false, onFirstFrame, onLost } = {}) {
  let renderer
  try {
    renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: true,
    })
  } catch {
    return null
  }

  const coarse = window.matchMedia?.('(pointer: coarse)').matches
  const maxRatio = coarse ? 1.75 : 2
  let pixelRatio = Math.min(window.devicePixelRatio || 1, maxRatio)
  renderer.setPixelRatio(pixelRatio)
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = NeutralToneMapping
  renderer.toneMappingExposure = 1

  const scene = new Scene()
  const environment = brandEnvironment(renderer)
  scene.environment = environment
  scene.environmentIntensity = 1.15

  const camera = new PerspectiveCamera(FOV, 1, 0.1, 60)
  camera.position.set(0, 0, 9)

  scene.add(new AmbientLight(BRAND_SKY, 0.25))
  const key = new DirectionalLight(WHITE, 2.1)
  key.position.set(2.6, 4.2, 5)
  scene.add(key)
  const rim = new DirectionalLight(RUN_ACCENT.clone(), 1.8)
  rim.position.set(-4.5, -1.5, -3.5)
  scene.add(rim)
  // The sweep: a small bright light that circles the mark, so a highlight is
  // always travelling across the glass even between phase changes.
  const sweep = new PointLight(RUN_ACCENT_BRIGHT.clone(), 16, 7, 2)
  scene.add(sweep)

  const accent = RUN_ACCENT.clone()
  const accentBright = RUN_ACCENT_BRIGHT.clone()

  const markMaterial = new MeshPhysicalMaterial({
    color: WHITE.clone(),
    vertexColors: true,
    metalness: 0.22,
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    iridescence: 0.7,
    iridescenceIOR: 1.34,
    iridescenceThicknessRange: [180, 620],
    sheen: 0.45,
    sheenRoughness: 0.35,
    sheenColor: accentBright.clone(),
    emissive: accent.clone(),
    emissiveIntensity: 0.04,
  })
  const mark = new Mesh(markGeometry(), markMaterial)
  const markPivot = new Group()
  markPivot.add(mark)
  scene.add(markPivot)

  // The orbit lives in its own plane: tilted toward the camera, rolled a
  // touch off level so the composition is not a flat ring.
  const orbitFrame = new Group()
  orbitFrame.rotation.set(-(Math.PI / 2 - ORBIT_ELEVATION), 0, 0)
  const orbitRoll = new Group()
  orbitRoll.rotation.z = ORBIT_ROLL
  orbitRoll.add(orbitFrame)
  scene.add(orbitRoll)

  const track = new Mesh(orbitTube(ORBIT_RADIUS, 0.006), new MeshBasicMaterial({
    color: BRAND_SKY.clone(),
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  }))
  orbitFrame.add(track)
  const arc = new Mesh(orbitTube(ORBIT_RADIUS, 0.016), new MeshBasicMaterial({
    color: accentBright.clone(),
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  }))
  arc.geometry.setDrawRange(0, 0)
  orbitFrame.add(arc)

  let cards = []
  const cardLayer = new Group()
  scene.add(cardLayer)

  const state = { activeIndex: 0, stepCount: 0, progress: 0, completed: false }
  const motion = {
    time: 0,
    spin: 0,
    spinVelocity: 0,
    spinTarget: 0,
    pulse: 0,
    entrance: 0,
    complete: 0,
    arc: 0,
    radius: ORBIT_RADIUS,
    tiltX: 0,
    tiltY: 0,
    pointerX: 0,
    pointerY: 0,
  }
  let lastActive = -1
  let still = reducedMotion
  let frame = 0
  let running = false
  let disposed = false
  let firstFrameSent = false
  let lastTime = 0
  let frameCost = 16
  let sampleClock = 0

  function rebuildCards(count) {
    cards.forEach(card => disposeTree(card.group))
    cardLayer.clear()
    cards = Array.from({ length: count }, (_, index) => {
      const card = buildCard(index)
      cardLayer.add(card.group)
      return card
    })
  }

  const scratch = new Vector3()

  function place(card, dt) {
    const count = Math.max(cards.length, 1)
    const stateName = state.completed || card.index < state.activeIndex
      ? 'done'
      : card.index === state.activeIndex ? 'active' : 'pending'
    const pulse = 0.5 + 0.5 * Math.sin(motion.time * 3.2)
    const target = {
      done: { lit: 0.16, filled: 1, presence: 0.94, scale: 1 },
      active: { lit: still ? 0.6 : 0.42 + 0.3 * pulse, filled: 0.35, presence: 1, scale: 1.12 },
      pending: { lit: 0, filled: 0, presence: 0.46, scale: 0.88 },
    }[stateName]
    const ease = (current, goal) => (still ? goal : damp(current, goal, 6, dt))
    card.lit = ease(card.lit, target.lit)
    card.filled = ease(card.filled, target.filled)
    card.presence = ease(card.presence, target.presence)
    card.scale = ease(card.scale, target.scale)
    // Each card arrives on its own beat as the scene assembles.
    const delay = 0.18 + card.index * 0.09
    card.arrival = still ? 1 : Math.min(1, Math.max(0, (motion.entrance - delay) / 0.7))
    const arrive = 1 - (1 - card.arrival) ** 3

    // Spread evenly, starting at the front, drifting slowly round.
    const drift = still ? 0 : motion.time * 0.07
    const theta = -Math.PI / 2 - ((card.index + 0.5) / count) * Math.PI * 2 + drift
    const radius = motion.radius + (1 - arrive) * 1.1
    scratch.set(Math.cos(theta) * radius, Math.sin(theta) * radius, 0)
    orbitFrame.localToWorld(scratch)
    card.group.position.copy(scratch)
    // Mostly facing the viewer, turned slightly along the orbit, so they read
    // as cards in space rather than stickers on the screen.
    card.group.rotation.set(0.08, -Math.cos(theta) * 0.42, ORBIT_ROLL * 0.6)
    card.group.scale.setScalar(card.scale * (0.55 + 0.45 * arrive))

    const presence = card.presence * arrive
    card.slab.material.opacity = presence * 0.92
    card.slab.material.emissive.copy(accent)
    card.slab.material.emissiveIntensity = card.lit
    card.box.material.color.copy(WHITE).lerp(accent, card.filled)
    card.box.material.opacity = presence * (0.5 + 0.5 * card.filled)
    card.label.material.opacity = presence * 0.7
    card.line.material.opacity = presence * 0.38
    // Transparent cards sort back to front, each face drawn over its slab.
    const depth = card.group.position.z
    card.slab.renderOrder = depth
    card.box.renderOrder = depth + 0.001
    card.label.renderOrder = depth + 0.001
    card.line.renderOrder = depth + 0.001
  }

  function step(dt, elapsed = dt) {
    motion.time += dt
    // The assembly runs on the wall clock: a slow GPU drops frames of it
    // rather than stretching a one-second entrance across ten.
    motion.entrance += elapsed
    const moving = !still

    // Phase changes turn the dial; the result turns it once more.
    if (state.activeIndex !== lastActive) {
      if (lastActive >= 0 && state.activeIndex > lastActive) {
        motion.spinTarget += TICK * (state.activeIndex - lastActive)
        motion.pulse = 1
      }
      lastActive = state.activeIndex
    }

    const completeTarget = state.completed ? 1 : 0
    motion.complete = moving ? damp(motion.complete, completeTarget, 3.2, dt) : completeTarget
    accent.copy(RUN_ACCENT).lerp(DONE_ACCENT, motion.complete)
    accentBright.copy(RUN_ACCENT_BRIGHT).lerp(DONE_ACCENT_BRIGHT, motion.complete)

    if (moving) {
      // Critically damped: it arrives, it does not wobble about the target.
      const stiffness = 38
      const force = (motion.spinTarget + motion.time * 0.06 - motion.spin) * stiffness - motion.spinVelocity * 2 * Math.sqrt(stiffness)
      motion.spinVelocity += force * dt
      motion.spin += motion.spinVelocity * dt
      motion.pulse = damp(motion.pulse, 0, 2.4, dt)
      motion.tiltX = damp(motion.tiltX, motion.pointerY * 0.16, 3, dt)
      motion.tiltY = damp(motion.tiltY, motion.pointerX * 0.22, 3, dt)
      motion.arc = damp(motion.arc, state.progress / 100, 2.2, dt)
      motion.radius = damp(motion.radius, state.completed ? ORBIT_RADIUS_DONE : ORBIT_RADIUS, 2.6, dt)
    } else {
      motion.spin = motion.spinTarget
      motion.pulse = 0
      motion.arc = state.progress / 100
      motion.radius = state.completed ? ORBIT_RADIUS_DONE : ORBIT_RADIUS
    }

    const t = motion.time
    const enter = still ? 1 : 1 - (1 - Math.min(1, motion.entrance / 1.1)) ** 3
    markPivot.scale.setScalar(0.78 + 0.22 * enter)
    markPivot.rotation.set(
      (still ? 0.3 : 0.26 + Math.sin(t * 0.52) * 0.12) + motion.tiltX,
      (still ? -0.4 : Math.sin(t * 0.37) * 0.42) + motion.tiltY,
      0,
    )
    mark.rotation.z = -motion.spin
    markMaterial.emissive.copy(accent)
    markMaterial.emissiveIntensity = 0.04 + motion.pulse * 0.32 + motion.complete * 0.1
    markMaterial.sheenColor.copy(accentBright)

    const sweepAngle = still ? 0.9 : t * 0.85
    sweep.position.set(Math.cos(sweepAngle) * 2.6, Math.sin(sweepAngle * 0.7) * 1.2 + 0.4, 2.2 + Math.sin(sweepAngle) * 0.8)
    sweep.color.copy(accentBright)
    rim.color.copy(accent)
    scene.environmentRotation.y = still ? 0.4 : Math.sin(t * 0.21) * 0.9

    track.material.opacity = 0.26 * enter
    arc.material.color.copy(accentBright)
    const segments = Math.round(Math.min(1, Math.max(0, motion.arc)) * ARC_SEGMENTS)
    arc.geometry.setDrawRange(0, segments * TUBE_SIDES * 6)
    const orbitScale = motion.radius / ORBIT_RADIUS
    orbitFrame.scale.setScalar(orbitScale)

    cards.forEach(card => place(card, dt))
  }

  function render() {
    renderer.render(scene, camera)
    if (!firstFrameSent) {
      firstFrameSent = true
      onFirstFrame?.()
    }
  }

  /*
    Mid-range phones get a smaller backing store before they get a choppy
    one: if frames keep running long, the pixel ratio steps down toward 1.
  */
  function adapt(cost, dt) {
    frameCost = frameCost * 0.94 + cost * 0.06
    sampleClock += dt
    if (sampleClock < 2.5) return
    sampleClock = 0
    if (frameCost > 22 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.25)
      renderer.setPixelRatio(pixelRatio)
      const { width, height } = canvas.getBoundingClientRect()
      renderer.setSize(width, height, false)
    }
  }

  function loop(now) {
    frame = 0
    if (!running || disposed) return
    const interval = lastTime ? now - lastTime : 16.7
    const dt = Math.min(interval / 1000, 1 / 20)
    lastTime = now
    step(dt, Math.min(interval / 1000, 0.5))
    render()
    // The gap between frames, not the CPU time spent in them: a GPU that is
    // falling behind shows up as late frames, never as a slow render call.
    adapt(interval, dt)
    frame = requestAnimationFrame(loop)
  }

  /*
    Programs compile before the first frame, in parallel where the driver
    offers it, so the overlay's own entrance is not stalled by a shader
    build. Deferred to the first start so the cards are in the scene.
  */
  let warm = false
  let warming = null
  function whenWarm(then) {
    if (warm) return true
    if (!warming) {
      warming = Promise.resolve()
        // Without the extension compileAsync only warns and compiles
        // synchronously anyway, so the first frame may as well do it.
        .then(() => renderer.extensions.has('KHR_parallel_shader_compile') && renderer.compileAsync(scene, camera))
        .catch(() => {})
        .then(() => {
          warm = true
        })
    }
    warming.then(() => {
      if (!disposed) then()
    })
    return false
  }

  function start() {
    if (!whenWarm(start)) return
    if (running || disposed || still || document.hidden) return
    running = true
    lastTime = 0
    frame = requestAnimationFrame(loop)
  }

  function stop() {
    running = false
    if (frame) cancelAnimationFrame(frame)
    frame = 0
  }

  function renderStill() {
    if (disposed || !whenWarm(renderStill)) return
    step(0)
    render()
  }

  function onVisibility() {
    if (document.hidden) stop()
    else if (still) renderStill()
    else start()
  }

  function onPointer(event) {
    motion.pointerX = (event.clientX / window.innerWidth) * 2 - 1
    motion.pointerY = (event.clientY / window.innerHeight) * 2 - 1
  }

  function onContextLost(event) {
    event.preventDefault()
    stop()
    onLost?.()
  }

  document.addEventListener('visibilitychange', onVisibility)
  canvas.addEventListener('webglcontextlost', onContextLost)
  const finePointer = window.matchMedia?.('(pointer: fine)').matches
  if (finePointer) window.addEventListener('pointermove', onPointer, { passive: true })

  return {
    update(next) {
      const count = Math.max(0, next.stepCount | 0)
      if (count !== cards.length) rebuildCards(count)
      Object.assign(state, next)
      if (still) renderStill()
    },
    resize(width, height) {
      if (!width || !height || disposed) return
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      // Frame the orbit across the narrower axis, whichever that is.
      const halfFov = (FOV * Math.PI) / 360
      const fitHeight = FRAMING / (2 * Math.tan(halfFov))
      const fitWidth = FRAMING / (2 * Math.tan(halfFov) * camera.aspect)
      camera.position.z = Math.max(fitHeight, fitWidth)
      camera.updateProjectionMatrix()
      if (still) renderStill()
    },
    setReducedMotion(value) {
      still = value
      if (still) {
        stop()
        renderStill()
      } else {
        start()
      }
    },
    start() {
      if (still) renderStill()
      else start()
    },
    dispose() {
      if (disposed) return
      disposed = true
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      if (finePointer) window.removeEventListener('pointermove', onPointer)
      disposeTree(scene)
      environment.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
