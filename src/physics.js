import * as C from 'cannon-es'
import { NX, NZ, X0, Z0, DX, DT } from './sea.js'

export const shapes = {
  cube: [1, 1, 1],
  ball: [1, 1, 1],
  cylinder: [0.92, 1.22, 0.92],
  slab: [1.55, 0.60, 0.85]
}

export function collider(kind, w, h, d) {
  if (kind === 'ball') return new C.Sphere(w / 2)
  if (kind === 'cylinder') return new C.Cylinder(w / 2, w / 2, h, 16)
  return new C.Box(new C.Vec3(w / 2, h / 2, d / 2))
}

// Intersect the vertical line through each cell with the solid in its own
// coordinate system. Only the highest intersection defines the flow barrier.
function project(bed, body, kind, w, h, d) {
  const { x, y, z } = body.position
  const radius = body.shapes[0].boundingSphereRadius
  const left = Math.max(0, Math.floor((x - radius - X0) / DX))
  const right = Math.min(NX - 1, Math.ceil((x + radius - X0) / DX))
  const back = Math.max(0, Math.floor((z - radius - Z0) / DX))
  const front = Math.min(NZ - 1, Math.ceil((z + radius - Z0) / DX))
  const inv = body.quaternion.conjugate()
  const up = inv.vmult(new C.Vec3(0, 1, 0))
  const p = new C.Vec3()

  for (let row = back; row <= front; row++) {
    for (let col = left; col <= right; col++) {
      p.set(X0 + col * DX - x, 0, Z0 + row * DX - z)
      if (p.lengthSquared() >= radius * radius) continue
      let lo = -radius, hi = radius

      if (kind === 'ball') {
        hi = Math.sqrt(radius * radius - p.lengthSquared())
      } else {
        inv.vmult(p, p)
        const ay = (-h * 0.5 - p.y) / (up.y || 1e-10)
        const by = (h * 0.5 - p.y) / (up.y || 1e-10)
        lo = Math.min(ay, by)
        hi = Math.max(ay, by)

        if (kind === 'cylinder') {
          const a = up.x ** 2 + up.z ** 2
          const b = up.x * p.x + up.z * p.z
          const c = p.x ** 2 + p.z ** 2 - w ** 2 / 4
          const det = b * b - a * c
          if (det < 0 || (a < 1e-10 && c > 0)) continue

          if (a >= 1e-10) {
            const root = Math.sqrt(det)
            lo = Math.max(lo, (-b - root) / a)
            hi = Math.min(hi, (-b + root) / a)
          }
        } else {
          const ax = (-w * 0.5 - p.x) / (up.x || 1e-10)
          const bx = (w * 0.5 - p.x) / (up.x || 1e-10)
          const az = (-d * 0.5 - p.z) / (up.z || 1e-10)
          const bz = (d * 0.5 - p.z) / (up.z || 1e-10)
          lo = Math.max(lo, Math.min(ax, bx), Math.min(az, bz))
          hi = Math.min(hi, Math.max(ax, bx), Math.max(az, bz))
        }
      }

      const i = col + row * NX
      if (lo <= hi) bed[i] = Math.max(bed[i], y + hi)
    }
  }
}

function verticalSpan(body, kind, w, h, d) {
  if (kind === 'ball') return h
  const up = new C.Vec3(0, 1, 0)
  body.quaternion.conjugate().vmult(up, up)
  const radial = kind === 'cylinder' ? w * Math.hypot(up.x, up.z) : w * Math.abs(up.x) + d * Math.abs(up.z)
  return radial + h * Math.abs(up.y)
}

export class Physics {
  world = new C.World({ gravity: new C.Vec3(0, -9.81, 0), allowSleep: true })
  bodies = []
  fixed = new Float32Array(NX * NZ)
  nextBed = new Float32Array(NX * NZ)

  constructor(sea, onSplash) {
    this.sea = sea
    this.onSplash = onSplash
    this.world.broadphase = new C.SAPBroadphase(this.world)
    this.world.defaultContactMaterial.friction = 0.58
    this.world.defaultContactMaterial.restitution = 0.07

    const heights = Array.from({ length: 121 }, (_, i) =>
      Array.from({ length: 161 }, (_, j) => sea.terrain(-16 + i * 0.4, 32 - j * 0.4))
    )

    const ground = new C.Body({ shape: new C.Heightfield(heights, { elementSize: 0.4 }) })
    ground.position.set(-16, 0, 32)
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0)
    this.world.addBody(ground)
    this.fixed.set(sea.base)
  }

  obstacle(mesh, kind, w, h, d) {
    const body = new C.Body({ shape: collider(kind, w, h, d) })
    body.position.copy(mesh.position)
    body.quaternion.copy(mesh.quaternion)
    this.world.addBody(body)
    project(this.fixed, body, kind, w, h, d)
  }

  removeFirst() {
    const { body, mesh } = this.bodies.shift()
    this.world.removeBody(body)
    mesh.removeFromParent()
  }

  reset(wind) {
    while (this.bodies.length) this.removeFirst()
    this.sea.bed.set(this.fixed)
    this.sea.reset(wind)
  }

  drop(mesh, kind, size, x, z, height) {
    if (this.bodies.length >= 32) this.removeFirst()
    const [w, h, d] = shapes[kind].map(n => n * size)
    const factor = kind === 'ball' ? Math.PI / 6 : kind === 'cylinder' ? Math.PI / 4 : 1
    const volume = w * h * d * factor
    const body = new C.Body({ mass: 2350 * volume, shape: collider(kind, w, h, d) })
    body.position.set(x, height + h / 2, z)
    body.quaternion.setFromEuler(0.08, Math.random() * 2, 0.12)
    body.angularVelocity.set(0.22, 0.18, -0.24)
    body.sleepSpeedLimit = 0.16
    body.angularDamping = 0.32
    this.world.addBody(body)
    mesh.position.copy(body.position)
    this.bodies.push({ body, mesh, w, h, d, kind, wet: false, volume })
  }

  step() {
    const { sea } = this

    for (const item of this.bodies) {
      const { body, h, w, d, volume } = item
      if (body.sleepState === C.Body.SLEEPING) continue
      const { x, y, z } = body.position
      const v = body.velocity
      const surface = sea.sample(x, z)
      const span = verticalSpan(body, item.kind, w, h, d)
      const immersion = Math.min(1, (surface - y) / span + 0.5)
      if (immersion <= 0 || surface <= sea.terrain(x, z) + 0.015) continue

      if (!item.wet && v.y < -1) {
        const radius = Math.sqrt(w * d) * 0.66
        const speed = -v.y * Math.min(1, (surface - sea.terrain(x, z)) / (0.5 * h))
        sea.impact(x, z, radius, speed)
        this.onSplash(x, surface, z, radius, speed)
        item.wet = true
      }

      // Archimedes lift and quadratic drag on the immersed part of each face.
      body.force.y += 1000 * immersion * (9.81 * volume - 0.52 * w * d * v.y * Math.abs(v.y))
      body.force.x -= 520 * immersion * h * d * v.x * Math.abs(v.x)
      body.force.z -= 520 * immersion * h * w * v.z * Math.abs(v.z)
      body.angularVelocity.scale(0.97, body.angularVelocity)
      if (item.kind === 'ball') {
        v.x *= 0.98
        v.z *= 0.98
      }
    }

    this.world.step(DT)
    if (!this.bodies.length) return
    this.nextBed.set(this.fixed)

    for (const { body, mesh, w, h, d, kind, wet } of this.bodies) {
      mesh.position.copy(body.position)
      mesh.quaternion.copy(body.quaternion)
      const { x, y, z } = body.position
      const extent = verticalSpan(body, kind, w, h, d)
      if ((!wet && body.velocity.y < -1) || y - extent / 2 > sea.terrain(x, z) + 0.24) continue
      project(this.nextBed, body, kind, w, h, d)
    }

    for (let i = 0; i < sea.bed.length; i++) {
      const before = sea.bed[i], after = this.nextBed[i]
      if (before === after) continue

      // A retreating boundary leaves a void. Keeping its old elevation here
      // would create a column of water as tall as the object at every step.
      sea.level[i] = after < before ? after + (sea.level[i] - before) : Math.max(after, sea.level[i])
      sea.bed[i] = after
    }
  }
}
