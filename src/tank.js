import * as C from 'cannon-es'
import { DT as dt } from './grid.js'
import { collider, shapes } from './physics.js'

export const spacing = 0.32
export const length = 22 * spacing, width = 10 * spacing, depth = 6 * spacing
export const slope = 0.44, toe = 4 * spacing
export const floor = x => -depth + slope * Math.max(0, toe - x)

// Centre and full extents, in metres. Shared by the renderer and both solvers.
export const reefs = [
  [-2.7, -0.45, -2.3, 3.6, 2.8, 1.15],
  [-0.6, -0.6, -2.3, 0.92, 2.55, 1.15],
  [-2.6, -0.58, 2.28, 2.7, 2.55, 1.15]
]

function insideReef(x, y, z) {
  if (x > 0 || Math.abs(z) < 1.6) return false
  return reefs.some(([cx, cy, cz, w, h, d]) =>
    Math.abs(x - cx) < w / 2 && Math.abs(z - cz) < d / 2 && y < cy + h / 2)
}

// Sample one layer of boundary particles just inside the surface of a solid.
function shell(kind, w, h, d) {
  const points = []
  const n = Math.ceil(w / spacing), m = Math.ceil(h / spacing), l = Math.ceil(d / spacing)

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      for (let k = 0; k < l; k++) {
        const x = w * ((i + 0.5) / n - 0.5)
        const y = h * ((j + 0.5) / m - 0.5)
        const z = d * ((k + 0.5) / l - 0.5)
        const r = Math.hypot(x, kind === 'ball' ? y : 0, z)

        if (kind === 'ball' || kind === 'cylinder') {
          if (r >= w / 2) continue
          if (r < w / 2 - spacing && (kind === 'ball' || (j > 0 && j < m - 1))) continue
        } else if (i && j && k && i < n - 1 && j < m - 1 && k < l - 1) continue
        points.push(new C.Vec3(x, y, z))
      }
    }
  }

  return points
}

function fill() {
  const walls = [], water = []
  const r = spacing / 2

  for (let i = 0; i < 44; i++) {
    const x = -length + r + i * spacing
    const bottom = floor(x)

    for (let j = 0; j < 20; j++) {
      const z = -width + r + j * spacing
      walls.push(x, bottom - r, z)

      for (let k = 0; k < 6; k++) {
        const y = -r - k * spacing
        if (y >= bottom + r * 0.95 && !insideReef(x, y, z)) water.push(x, y, z)
      }
    }

    for (let j = 0; j < 11; j++) {
      const y = -depth + r + j * spacing
      if (y > bottom) walls.push(x, y, -width - r, x, y, width + r)
    }
  }

  for (const [x, y, z, w, h, d] of reefs) {
    for (const p of shell('cube', w, h, d)) {
      if (p.y + y >= floor(p.x + x)) walls.push(p.x + x, p.y + y, p.z + z)
    }
  }

  const paddle = walls.length
  for (let i = 0; i < 20; i++) {
    for (let j = 0; j < 11; j++) {
      walls.push(length + r, -depth + r + j * spacing, -width + r + i * spacing)
    }
  }

  return { walls, water, paddle }
}

const radius = spacing * 0.42

function inTank(x, y, z, wall) {
  return y >= floor(x) + radius && Math.abs(z) <= width - radius &&
    x <= length + (wall - length) * stroke(y) - radius && x >= radius - length
}

function freeSide(arm, body, kind, a, b, c, inv, wall) {
  const local = new C.Vec3(), point = new C.Vec3()
  const delta = new C.Vec3()

  for (let r = spacing / 4; r < 8; r += spacing / 4) {
    for (let i = 0; i < 9; i++) {
      const angle = i * Math.PI / 4
      if (i === 8) delta.set(0, r, 0)
      else delta.set(r * Math.cos(angle), 0, r * Math.sin(angle))
      arm.vadd(delta, point)
      inv.vmult(point, local)
      const { x, y, z } = local
      if (kind === 'ball' && local.lengthSquared() < a * a) continue
      if (kind === 'cylinder' && x * x + z * z < a * a && Math.abs(y) < b) continue
      if (kind !== 'ball' && kind !== 'cylinder' && Math.abs(x) < a && Math.abs(y) < b && Math.abs(z) < c) continue
      body.position.vadd(point, point)
      const bottom = floor(point.x) + radius
      if (bottom > point.y + 0.001) continue
      if (inTank(point.x, Math.max(bottom, point.y), point.z, wall) && !insideReef(point.x, point.y, point.z)) return delta
    }
  }

  return new C.Vec3()
}

// Boundary samples resolve pressure over a finite radius. Enforce the exact
// solid surface too, so a fast corner cannot trap water inside a hollow shell.
function exclude(p, v, { body, kind, w, h, d }, edge) {
  const centre = body.position
  const inv = body.quaternion.conjugate()
  const limit = (body.shapes[0].boundingSphereRadius + 0.05) ** 2
  const local = new C.Vec3(), normal = new C.Vec3(), arm = new C.Vec3(), velocity = new C.Vec3()
  const a = w / 2 + 0.025, b = h / 2 + 0.025, c = d / 2 + 0.025

  for (let i = 0; i < p.length; i += 3) {
    arm.set(p[i] - centre.x, p[i + 1] - centre.y, p[i + 2] - centre.z)
    if (arm.lengthSquared() > limit) continue
    inv.vmult(arm, local)
    const { x, y, z } = local
    const dx = a - Math.abs(x), dy = b - Math.abs(y), dz = c - Math.abs(z)
    if (dx <= 0 || dy <= 0 || dz <= 0) continue
    let push

    if (kind === 'ball' || kind === 'cylinder') {
      normal.set(x, kind === 'ball' ? y : 0, z)
      const r = normal.normalize()
      push = a - r
      if (push <= 0) continue
      if (!r) normal.set(1, 0, 0)
      if (kind === 'cylinder' && dy < push) {
        normal.set(0, y < 0 ? -1 : 1, 0)
        push = dy
      }
    } else {
      push = Math.min(dx, dy, dz)
      if (push === dx) normal.set(x < 0 ? -1 : 1, 0, 0)
      else if (push === dy) normal.set(0, y < 0 ? -1 : 1, 0)
      else normal.set(0, 0, z < 0 ? -1 : 1)
    }

    body.quaternion.vmult(normal, normal)
    if (body.mass) {
      // If the closest face points into the bed or a wall, squeeze the
      // remaining water out towards a free side instead of clipping it back
      // through the same face on every step.
      const px = p[i] + normal.x * push, py = p[i + 1] + normal.y * push, pz = p[i + 2] + normal.z * push
      if (!inTank(px, py, pz, edge) || insideReef(px, py, pz)) {
        const exit = freeSide(arm, body, kind, a, b, c, inv, edge)
        normal.copy(exit)
        push = normal.normalize()
      }
    }

    p[i] += normal.x * push
    p[i + 1] += normal.y * push
    p[i + 2] += normal.z * push
    body.angularVelocity.cross(arm, velocity)
    velocity.vadd(body.velocity, velocity)
    velocity.x -= v[i]
    velocity.y -= v[i + 1]
    velocity.z -= v[i + 2]
    const delta = normal.dot(velocity)
    if (delta <= 0) continue
    v[i] += normal.x * delta
    v[i + 1] += normal.y * delta
    v[i + 2] += normal.z * delta
    if (body.mass) {
      normal.scale(-delta * 1000 * 0.97 * spacing ** 3, velocity)
      body.applyImpulse(velocity, arm)
    }
  }
}

// A hinged flap drives the surface faster than the bottom current.
function stroke(y) {
  return Math.max(0.42, Math.min(1.6, 0.98 + y * 0.32))
}

export class Tank {
  bodies = []
  time = 0
  wall = length
  pulseTime = 4
  gust = 0

  constructor(wasm, wind) {
    this.wasm = wasm
    this.wind = wind
    const { walls, water, paddle } = fill()
    this.paddle = paddle
    this.count = water.length / 3
    this.fixed = walls.length
    wasm.init(this.count, spacing, this.fixed / 3)
    this.view(0, water.length).set(water)
    this.view(2, walls.length).set(walls)
    this.world = new C.World({ gravity: new C.Vec3(0, -9.81, 0), allowSleep: true })
    this.world.defaultContactMaterial.friction = 0.55

    const box = (x, y, z, w, h, d, angle = 0) => {
      const body = new C.Body({ shape: collider('cube', w, h, d) })
      body.position.set(x, y, z)
      body.quaternion.setFromEuler(0, 0, angle)
      this.world.addBody(body)
      return body
    }

    box(0, -depth - 0.5, 0, 20, 1, 10)
    const a = Math.atan(slope)
    box(toe - Math.sin(a), -depth - Math.cos(a), 0, 26, 2, 10, -a)
    this.barriers = reefs.map(([x, y, z, w, h, d]) => ({
      body: box(x, y, z, w, h, d), w, h, d, kind: 'cube'
    }))

    for (const sign of [-1, 1]) {
      box(0, 0, sign * (width + 0.5), 20, 50, 1)
      box(sign * (length + 0.5), 0, 0, 1, 50, 10)
    }
  }

  view(id, size) {
    return new Float32Array(this.wasm.memory.buffer, this.wasm.buffer(id), size)
  }

  get positions() {
    return this.view(0, this.count * 3)
  }

  get velocities() {
    return this.view(1, this.count * 3)
  }

  sample(x, z) {
    const p = this.positions
    let top = floor(x)
    for (let i = 0; i < p.length; i += 3) {
      if ((p[i] - x) ** 2 + (p[i + 2] - z) ** 2 < spacing ** 2 && p[i + 1] < 2) {
        top = Math.max(top, p[i + 1] + spacing / 2)
      }
    }
    return top
  }

  wave(strength = 0.77) {
    if (this.pulseTime < 2.6) return false
    this.pulseTime = 0
    this.gust = strength
    return true
  }

  drop(kind, size, x, z, height) {
    if (this.bodies.length >= 12) this.world.removeBody(this.bodies.shift().body)
    const [w, h, d] = shapes[kind].map(v => v * size)
    const volume = w * h * d * (kind === 'ball' ? Math.PI / 6 : kind === 'cylinder' ? Math.PI / 4 : 1)
    const body = new C.Body({ mass: 2350 * volume, shape: collider(kind, w, h, d) })
    const margin = body.shapes[0].boundingSphereRadius
    const limit = (v, range) => Math.sign(v) * Math.min(Math.abs(v), Math.max(0, range - margin))
    body.position.set(limit(x, length), height + h / 2, limit(z, width))
    body.quaternion.setFromEuler(0.08, 0.2, 0.12)
    body.angularVelocity.set(0.22, 0.18, -0.24)
    body.angularDamping = 0.3
    this.world.addBody(body)
    this.bodies.push({ body, kind, w, h, d, points: shell(kind, w, h, d), wet: false })
    this.wasm.resize(this.bodies.reduce((n, b) => n + b.points.length, 0))
    return body
  }

  // Prescribe the rigid velocity at each surface sample, then feed the
  // pressure reaction (including its moment) back to Cannon after DFSPH.
  couple(receive) {
    const size = this.bodies.reduce((n, b) => n + b.points.length * 3, 0)
    const points = this.view(4, size)
    const values = this.view(receive ? 6 : 5, size)
    const r = new C.Vec3(), v = new C.Vec3(), torque = new C.Vec3()
    let i = 0

    for (const { body, points: samples } of this.bodies) {
      for (const sample of samples) {
        body.quaternion.vmult(sample, r)
        if (receive) {
          v.set(values[i], values[i + 1], values[i + 2])
          body.force.vadd(v, body.force)
          r.cross(v, torque)
          body.torque.vadd(torque, body.torque)
        } else {
          points[i] = body.position.x + r.x
          points[i + 1] = body.position.y + r.y
          points[i + 2] = body.position.z + r.z
          body.angularVelocity.cross(r, v)
          values[i] = body.velocity.x + v.x
          values[i + 1] = body.velocity.y + v.y
          values[i + 2] = body.velocity.z + v.z
        }
        i += 3
      }
    }
  }

  step(wind) {
    // Bound the travel of a rapidly falling body during water entry.
    const fast = this.bodies.some(({ body, h }) =>
      body.position.y < h / 2 + 2 && body.velocity.lengthSquared() > 90
    )

    const steps = fast ? 2 : 1
    for (let i = 0; i < steps; i++) this.advance(wind, dt / steps)
  }

  advance(wind, interval) {
    this.wind += (wind - this.wind) * 2.4 * interval
    this.time += interval
    this.pulseTime += interval
    if (this.wind > 0.2 && this.pulseTime >= 3.95 - this.wind * 0.06) this.wave(this.wind / 20)

    // A quick inward stroke and a slow return launch a travelling wave.
    const phase = Math.min(1, this.pulseTime / 0.62, Math.max(0, (2.6 - this.pulseTime) / 1.98))
    const travel = this.pulseTime < 0.62 ? phase ** 1.65 : 0.5 - 0.5 * Math.cos(Math.PI * phase)
    const next = length - 2.1 * this.gust * travel
    const speed = (next - this.wall) / interval
    const walls = this.view(2, this.fixed), motion = this.view(3, this.fixed)

    for (let i = this.paddle; i < this.fixed; i += 3) {
      const ratio = stroke(walls[i + 1])
      walls[i] = length + (this.wall - length) * ratio + spacing / 2
      motion[i] = speed * ratio
    }

    this.wall = next
    if (this.bodies.length) this.couple(false)
    this.wasm.step(interval)
    if (this.bodies.length) {
      this.couple(true)
      for (const item of this.bodies) {
        if (!item.wet && item.body.force.y > item.body.mass && item.body.velocity.y < -1) {
          item.wet = true
          this.onImpact?.(-item.body.velocity.y)
        }
      }
      this.world.step(interval)
    }

    const p = this.positions, v = this.velocities
    for (const barrier of this.barriers) exclude(p, v, barrier)

    for (let i = 0; i < p.length; i += 3) {
      // Air drag limits the range of isolated, fast ejected drops.
      if (p[i + 1] > 1.5) {
        const speed2 = v[i] ** 2 + v[i + 1] ** 2 + v[i + 2] ** 2
        const drag = 1 / (1 + 0.08 * interval * Math.sqrt(speed2))
        v[i] *= drag
        v[i + 1] *= drag
        v[i + 2] *= drag
      }

      const ratio = stroke(p[i + 1])
      const edge = length + (next - length) * ratio - radius
      if (p[i] > edge) {
        p[i] = edge
        v[i] = Math.min(v[i], speed * ratio)
      }
      if (p[i] < radius - length) {
        p[i] = radius - length
        v[i] = Math.max(v[i], 0)
      }

      if (Math.abs(p[i + 2]) > width - radius) {
        p[i + 2] = Math.sign(p[i + 2]) * (width - radius)
        v[i + 2] *= -0.1
      }

      const bottom = floor(p[i])
      if (p[i + 1] < bottom + radius) {
        const s = p[i] < toe ? slope : 0
        const vn = Math.min(0, v[i + 1] + s * v[i]) / (1 + s * s)
        p[i + 1] = bottom + radius
        v[i] -= vn * s
        v[i + 1] -= vn
      }

      if (p[i + 1] > -spacing) v[i] -= this.wind ** 2 * 0.0025 * interval
    }

    for (const item of this.bodies) exclude(p, v, item, next)
  }
}
