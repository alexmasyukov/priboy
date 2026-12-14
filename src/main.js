import { controls } from './ui.js'
import { rollers } from './roller.js'
import { splashes } from './splash.js'
import { soundscape } from './audio.js'
import * as T from 'three'
import { Sea, DT } from './sea.js'
import { Physics } from './physics.js'
import { makeNoise } from './textures.js'
import { buildShingle } from './shingle.js'
import { buildBeach } from './beach.js'
import { ocean } from './ocean.js'
import { labScene } from './lab.js'
import { floor } from './tank.js'

const selected = new URLSearchParams(location.search).get('scene')
const realistic = selected === 'realism'
const lab = selected === 'lab' || realistic
document.body.classList.toggle('realism', realistic)
const openCoast = !lab && selected !== 'bay'
document.body.classList.toggle('lab', lab)
document.body.classList.toggle('coast', openCoast)
const canvas = document.querySelector('#view')
const renderer = new T.WebGLRenderer({ canvas, alpha: true, powerPreference: 'high-performance' })
renderer.setClearColor(0x000000, 0)
renderer.shadowMap.enabled = !lab || realistic
renderer.shadowMap.type = T.PCFShadowMap
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(40, innerWidth / innerHeight, realistic ? 0.12 : 0.16, openCoast || realistic ? 1200 : 140)
const audio = soundscape()

function classicScene() {
  const sun = new T.DirectionalLight(openCoast ? 0xe2ecff : 0xfff1d7, openCoast ? 0.86 : 2.45)
  sun.position.set(9, 15, -10)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 19, bottom: -19, near: 0.5, far: 60 })
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.normalBias = 0.015
  sun.shadow.bias = -0.00008
  sun.shadow.radius = 3

  scene.add(sun, openCoast
    ? new T.HemisphereLight(0xe5efff, 0x736f68, 2.15)
    : new T.HemisphereLight(0xe2f3ff, 0xffdfbb, 1.48)
  )

  const sea = new Sea(openCoast)

  const physics = new Physics(sea, (x, y, z, radius, speed) => {
    spray.emit(x, y, z, radius, speed)
    audio.splash(speed)
  })

  const uniforms = {
    time: { value: 0 },
    wind: { value: 8 },
    noiseMap: { value: makeNoise() }
  }

  const makeObject = buildBeach(scene, physics, uniforms)

  if (openCoast) {
    buildShingle(scene, uniforms.noiseMap)
  }

  const { draw, overlay } = ocean(renderer, scene, camera, sea, uniforms)
  // The fine shingle is visible to the main camera only.
  camera.layers.enable(1)
  const updateRollers = openCoast ? rollers(overlay, sea, uniforms) : null
  const spray = splashes(overlay, openCoast ? uniforms.noiseMap : null)

  return {
    makeObject, overlay, sea,
    drop: physics.drop.bind(physics),
    reset(wind) {
      physics.reset(wind)
      spray.clear()
    },
    step(wind) {
      physics.step()
      sea.step(wind)
      if (spray.active) spray.step(DT)
    },
    draw(changed) {
      const moving = physics.bodies.some(({ body }) => body.sleepState !== 2)
      if (changed) updateRollers?.()
      draw(changed, shadows || moving, moving)
    }
  }
}

const simulation = lab ? await labScene(renderer, scene, camera, audio, realistic) : classicScene()
const { makeObject, overlay } = simulation

const state = { wind: lab ? 15 : 8, height: 8, size: 1.6, rate: 1, paused: false, shape: 'cube' }
const target = new T.Vector3()
const lastDrop = new T.Vector3()
const focus = new T.Vector3()
const ray = new T.Raycaster()
const plane = new T.Plane(new T.Vector3(0, 1, 0), 0)
const cursor = new T.Vector3()
const marker = new T.Group()
const white = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false })
const outline = new T.MeshBasicMaterial({ color: 0x063b43, transparent: true, opacity: 0.34, depthTest: false })
const tau = 2 * Math.PI

for (const [material, width] of [[outline, 0.085], [white, 0.038]]) {
  for (let i = 0; i < 12; i++) {
    const arc = new T.RingGeometry(1 - width, 1, 8, 1, i * tau / 12, 0.34)
    const mesh = new T.Mesh(arc, material)
    mesh.renderOrder = material === white ? 2 : 1
    marker.add(mesh)
  }
}

marker.add(new T.Mesh(new T.CircleGeometry(0.08, 16), white))
marker.rotation.x = -Math.PI / 2
overlay.add(marker)
let yaw, elevation, distance, dirty = true, shadows = true

function updateCamera() {
  if (openCoast) {
    // Keep the entire horizon over the sea, even on ultrawide screens.
    const edge = Math.min(1.35, Math.atan(camera.aspect * Math.tan(camera.fov * Math.PI / 360)) + 0.12)
    yaw = T.MathUtils.clamp(yaw, -Math.PI + edge, -edge)
  }

  const flat = distance * Math.cos(elevation)
  camera.position.set(flat * Math.sin(yaw), distance * Math.sin(elevation), flat * Math.cos(yaw)).add(focus)

  if (realistic) {
    const ground = Math.min(1.9, floor(camera.position.x))
    camera.position.y = Math.max(1.24, ground + 0.64, camera.position.y)
  }

  camera.lookAt(focus)
  camera.updateMatrixWorld()
  dirty = true
}

function aim(x, z) {
  target.set(x, 0, z)
  marker.visible = true
  dirty = true
}

function home() {
  const portrait = innerWidth < innerHeight

  if (realistic) {
    focus.set(0.8, 0.38, 0)
    yaw = portrait ? -1.26 : -1.126
    elevation = portrait ? 0.34 : 0.226
    distance = portrait ? 9.3 : 8.6
    updateCamera()
    aim(1.55, 0)
    lastDrop.copy(target)
    marker.visible = false
    return
  }

  if (lab) {
    focus.set(0, -0.48, 0)
    yaw = portrait ? 0.94 : 0.35
    elevation = portrait ? 0.96 : 0.50
    distance = portrait ? 19 : 18
    updateCamera()
    aim(2.2, 0)
    lastDrop.copy(target)
    marker.visible = false
    return
  }

  if (openCoast) {
    focus.set(1.5, 1.59, 0)
    yaw = -1.17
    elevation = 0.072
    distance = 7.8
    updateCamera()
    aim(4.3, -1.18)
    lastDrop.copy(target)
    marker.visible = false
    return
  }

  focus.set(portrait ? 0.15 : 2.65, 0, 0)
  yaw = portrait ? 0.14 : 0.29
  elevation = portrait ? 0.92 : 0.74
  distance = portrait ? 27 : 24
  updateCamera()
  aim(portrait ? 1.3 : 4.6, 0.6)
  lastDrop.copy(target)
}

function reset() {
  simulation.reset(state.wind)
  shadows = true
  home()
}

function drop() {
  const { shape, size, height } = state
  if (state.paused) ui.pause(false)
  const mesh = makeObject(shape, size)
  scene.add(mesh)
  lastDrop.copy(target)
  simulation.drop(mesh, shape, size, target.x, target.z, height)
  shadows = true
  marker.visible = false
  ui.message('Ещё один бросок — клик по воде')
}

const ui = controls(state, renderer, makeObject, {
  reset, home, sound: audio.toggle, pause: audio.pause,

  mode(value) {
    marker.visible = false
    simulation.mode(value)
    dirty = true
  },

  wave() {
    if (state.paused) ui.pause(false)
    marker.visible = false
    simulation.wave()
  },

  side() {
    if (yaw === 0 && elevation === 0.085) return home()
    focus.set(0, 0.32, 0)
    yaw = 0
    elevation = 0.085
    distance = realistic ? 10.5 : 19
    marker.visible = false
    updateCamera()
  },

  clean(hidden) {
    marker.visible = false
    state.clean = hidden
    dirty = true
  },

  drop() {
    aim(lastDrop.x, lastDrop.z)
    drop()
  }
})

let pixelRatio

function resize() {
  camera.aspect = innerWidth / innerHeight
  if (lab) camera.fov = Math.max(40, 2 * Math.atan(0.46 / camera.aspect) * 180 / Math.PI)
  if (realistic) camera.fov = camera.aspect < 1 ? 68 : 53
  if (openCoast) camera.fov = camera.aspect < 1 ? 69 : 60
  camera.updateProjectionMatrix()
  pixelRatio = Math.min(devicePixelRatio, 1.7, Math.sqrt(3500000 / (innerWidth * innerHeight)))
  renderer.setPixelRatio(pixelRatio)
  renderer.setSize(innerWidth, innerHeight)
  if (distance) updateCamera()
  dirty = true
}

resize()
reset()
window.addEventListener('resize', resize)

function sample(x, z) {
  return simulation.sea.sample(x, z)
}

function point(event) {
  ray.setFromCamera({ x: event.clientX / innerWidth * 2 - 1, y: 1 - event.clientY / innerHeight * 2 }, camera)
  if (lab) {
    if (simulation.pick(ray.ray, cursor)) {
      aim(cursor.x, cursor.z)
      return true
    }
    marker.visible = false
    dirty = true
    return false
  }

  if (!ray.ray.intersectPlane(plane, cursor) || cursor.x < -5 || cursor.x > 21 || Math.abs(cursor.z) > 22) {
    marker.visible = false
    dirty = true
    return false
  }

  plane.constant = -sample(cursor.x, cursor.z)
  ray.ray.intersectPlane(plane, cursor)
  plane.constant = 0
  aim(cursor.x, cursor.z)
  return true
}

const pointers = new Map()
let dragged, spread

function pinch() {
  const [a, b] = pointers.values()
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function zoom(factor) {
  const min = realistic ? 5.4 : lab ? 4 : openCoast ? 4.2 : 9
  const max = realistic ? 17 : openCoast ? 15 : 36
  distance = T.MathUtils.clamp(distance * factor, min, max)
  updateCamera()
}

canvas.onpointerdown = event => {
  const closing = ui.close()
  canvas.setPointerCapture(event.pointerId)
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  dragged = closing || pointers.size > 1
  if (pointers.size > 1) spread = pinch()
}

canvas.onpointermove = event => {
  const old = pointers.get(event.pointerId)
  if (!old) {
    if (!state.clean && event.pointerType === 'mouse') point(event)
    return
  }

  const dx = event.clientX - old.x, dy = event.clientY - old.y
  if (!dragged && Math.hypot(dx, dy) < 5) return
  dragged = true
  old.x = event.clientX
  old.y = event.clientY

  if (pointers.size > 1) {
    const next = pinch()
    if (next && spread) zoom(spread / next)
    spread = next
  } else {
    yaw -= dx * 0.006
    if (!lab) yaw = T.MathUtils.clamp(yaw, openCoast ? -1.98 : -0.95, openCoast ? -0.52 : 1.1)
    elevation = T.MathUtils.clamp(elevation + dy * 0.006, lab ? 0.03 : openCoast ? 0 : 0.65, 1.44)
    updateCamera()
  }
}

canvas.onpointerup = e => {
  pointers.delete(e.pointerId)
  if (dragged || e.button !== 0) return
  if (state.clean) return ui.toggleView()
  if (point(e)) drop()
  else ui.message(realistic ? 'Бросайте в воду рядом с волнорезами' : 'Выберите точку ближе к воде', true)
}

canvas.onpointerleave = () => {
  if (!pointers.size && !state.clean) {
    aim(lastDrop.x, lastDrop.z)
    if (openCoast || lab) marker.visible = false
  }
}

canvas.onpointercancel = e => pointers.delete(e.pointerId)

canvas.onwheel = e => {
  e.preventDefault()
  zoom(Math.exp(e.deltaY * 0.0014))
}

let last = 0, accumulator = 0, frames = 0, measured = 0

function frame(now) {
  const elapsed = Math.min(0.085, (now - last) / 1000)
  last = now
  if (!state.paused) accumulator = Math.min(lab ? DT * 2 : 0.11, accumulator + elapsed * state.rate)
  const update = accumulator >= DT

  while (accumulator >= DT) {
    simulation.step(state.wind)
    accumulator -= DT
  }

  if (update || dirty || state.size * 0.59 !== marker.scale.x) {
    marker.position.set(target.x, sample(target.x, target.z) + 0.055, target.z)
    marker.scale.setScalar(state.size * 0.59)
    simulation.draw(update || shadows)
    audio.update(simulation.sea.time, simulation.sea.wind)
    dirty = false
    shadows = false
  }

  if (!state.paused && state.rate === 1) {
    measured += elapsed
    frames++

    if (frames === 120) {
      if (measured > 2.65 && pixelRatio > 0.85) {
        pixelRatio = Math.max(0.85, pixelRatio * 0.84)
        renderer.setPixelRatio(pixelRatio)
      }

      measured = frames = 0
    }
  }

  requestAnimationFrame(frame)
}

requestAnimationFrame(frame)
