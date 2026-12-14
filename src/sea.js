import { Breakers } from './breakers.js'

import { NX, NZ, DX, X0, Z0, DT } from './grid.js'

export { NX, NZ, DX, X0, Z0, DT } from './grid.js'

const N = NX * NZ, ratio = DT / DX
const field = () => new Float32Array(N)

function flux(h, q, neighbors, slope, coast) {
  const next = 0.88 * q + 0.06 * neighbors + 9.81 * ratio * h * slope
  const damped = next / (1.001 + (coast ? 0.00115 : 0.003) * Math.abs(next) / (h * h + 0.002))
  return Math.max(-4 * h, Math.min(4 * h, damped))
}

export function coast(z) {
  return -2.55 + 0.84 * Math.sin(0.6 * z + 0.5) + 0.39 * Math.cos(1.4 * z) + 0.14 * Math.sin(3 * z)
}

export function terrain(x, z) {
  const d = x - coast(z)
  const sand = 0.065 * Math.sin(1.4 * x + 0.7 * z) + 0.04 * Math.sin(2 * z - x)
  return Math.max(-3.95, -0.134 * d - 0.042 * Math.max(0, d - 4) + sand)
}

export function shingle(x, z) {
  const d = x - 0.12 * Math.sin(0.63 * z) - 0.06 * Math.sin(1.21 * z)
  const slope = -0.109 * d - 0.066 * Math.max(0, d - 4)
  return Math.max(-3.95, slope + 0.012 * Math.sin(2.5 * x + z) + 0.008 * Math.cos(4 * z - x))
}

export class Sea {
  base = field()
  bed = field()
  level = field()
  foam = field()
  wet = field()
  nextFoam = field()
  qx = field()
  qz = field()
  pixels = new Float32Array(4 * N)
  time = 0
  wind = 8

  constructor(openCoast = false) {
    this.openCoast = openCoast
    this.breakers = openCoast ? new Breakers() : null
    this.terrain = openCoast ? shingle : terrain

    for (let i = 0; i < N; i++) {
      this.base[i] = this.terrain(X0 + (i % NX) * DX, Z0 + Math.floor(i / NX) * DX)
    }
    this.bed.set(this.base)
  }

  reset(wind) {
    this.wind = wind
    this.time = 0
    this.qx.fill(0)
    this.qz.fill(0)
    this.foam.fill(0)
    this.nextFoam.fill(0)
    this.wet.fill(0)
    this.breakers?.reset()

    for (let i = 0; i < N; i++) {
      this.level[i] = Math.max(this.bed[i], 0)
    }

    this.drive(true)
    for (let i = 0; i < 110; i++) this.step(wind)
  }

  sample(x, z) {
    const col = Math.round((x - X0) / DX), row = Math.round((z - Z0) / DX)
    if (col < 0 || col >= NX || row < 0 || row >= NZ) return 0
    const i = col + NX * row
    return this.level[i] > this.bed[i] + 0.01 ? this.level[i] : Math.min(0, this.base[i])
  }

  // Relax the offshore strip towards a train of oblique incoming swells.
  drive(initial = false) {
    const t = this.time, k = this.wind / 8
    const start = initial ? 0 : NX - 41

    for (let row = 1; row < NZ - 1; row++) {
      const z = Z0 + row * DX
      const offset = 0.34 * Math.sin(z * 0.53 - t * 0.81) + 0.14 * Math.cos(z * 1.32 + t)
      for (let col = start; col < NX; col++) {
        const i = row * NX + col
        const x = X0 + col * DX
        const h = Math.max(0, -this.bed[i])

        // For the initial long swell, integrate 1/sqrt(g h) over a sloping beach.
        const phase = this.openCoast
          ? (x >= 26 ? x : 2 * Math.sqrt(26 * Math.max(0, x)) - 26) + offset * 0.42
          : x + offset + Math.max(0, 20 - x) ** 2 * 0.021

        const wave = this.openCoast ? k * (
          0.158 * Math.sin(0.284 * phase + 1.74 * t + 0.022 * z) +
          0.043 * Math.sin(0.335 * phase + 2.08 * t - 0.065 * z + 2.8) +
          0.025 * Math.sin(0.625 * phase + 3.86 * t + 0.12 * z) +
          0.008 * Math.sin(1.17 * phase + 7.21 * t - 0.35 * z)
        ) : k * (
          0.158 * Math.sin(0.56 * phase + 3.42 * t + 0.086 * z) +
          0.092 * Math.sin(0.815 * phase + 5.08 * t - 0.21 * z + 1) +
          0.047 * Math.sin(1.28 * phase + 7.91 * t + 0.45 * z) +
          0.027 * Math.sin(2.23 * phase + 13.52 * t - 0.62 * z)
        )

        const w = initial ? 1 : 0.012 * (col - start)
        const y = wave * Math.min(1, h * (this.openCoast ? 8 : 3))
        this.level[i] += (Math.max(this.bed[i], y) - this.level[i]) * w
        this.qx[i] += (-Math.sqrt(9.81 * h) * y - this.qx[i]) * w
      }
    }
  }

  // Water entering a crater is redirected into a radial rim by the falling body.
  impact(x, z, radius, speed) {
    const a = Math.min(1.6, speed * radius * 0.083)
    const range = Math.ceil(radius * 2.6 / DX)
    const cx = Math.round((x - X0) / DX), cz = Math.round((z - Z0) / DX)

    for (let row = Math.max(1, cz - range); row <= Math.min(NZ - 2, cz + range); row++) {
      for (let col = Math.max(1, cx - range); col <= Math.min(NX - 2, cx + range); col++) {
        const i = row * NX + col
        const u = (X0 + col * DX - x) / radius, v = (Z0 + row * DX - z) / radius
        const r = Math.hypot(u, v)
        const h = Math.min(1, Math.max(0, this.level[i] - this.bed[i]) * 2)
        const rim = Math.exp(-7 * (r - 1) ** 2)
        const strength = a * h

        this.qx[i] += strength * 3.2 * u * rim
        this.qz[i] += strength * 3.2 * v * rim
        this.foam[i] = Math.max(this.foam[i], Math.min(1.6, strength * (2 - r) * 2))
      }
    }
  }

  step(wind) {
    this.time += DT
    this.wind += (wind - this.wind) * 0.018
    const { level: y, bed: b, qx, qz, foam } = this

    // Local inertia approximation. Use the higher sill at each face so water
    // can run up dry sand, but cannot leak through an exposed obstacle.
    for (let i = NX; i < N - NX; i++) {
      const l = y[i], r = y[i + 1], d = y[i + NX]
      const hx = Math.min(4.6, Math.max(l, r) - Math.max(b[i], b[i + 1]))
      const hz = Math.min(4.6, Math.max(l, d) - Math.max(b[i], b[i + NX]))
      qx[i] = hx > 0 && i % NX !== NX - 1 ? flux(hx, qx[i], qx[i - 1] + qx[i + 1], l - r, this.openCoast) : 0
      qz[i] = hz > 0 ? flux(hz, qz[i], qz[i - NX] + qz[i + NX], l - d, this.openCoast) : 0
    }

    // Limit outgoing volume per donor cell, retaining mass at the moving shoreline.
    for (let i = NX; i < N - NX; i++) {
      const h = y[i] - b[i]
      if (h > 2.2) continue
      const out = Math.max(qx[i], 0) - Math.min(qx[i - 1], 0) + Math.max(qz[i], 0) - Math.min(qz[i - NX], 0)

      if (out * ratio > h) {
        const scale = h / (out * ratio)
        if (qx[i] > 0) qx[i] *= scale
        if (qx[i - 1] < 0) qx[i - 1] *= scale
        if (qz[i] > 0) qz[i] *= scale
        if (qz[i - NX] < 0) qz[i - NX] *= scale
      }
    }

    for (let i = NX; i < N - NX; i++) {
      const dh = (qx[i - 1] - qx[i] + qz[i - NX] - qz[i]) * ratio
      const h = Math.max(0, y[i] - b[i] + dh)
      const edge = Math.min(i, N - i) / (NX * 20)
      y[i] = b[i] + h
      if (edge < 1) y[i] += (Math.max(0, b[i]) - y[i]) * 0.13 * (1 - edge)

      if (this.openCoast) {
        // Upwind transport of white water and the wet trace of receding swash.
        const u = 0.5 * ratio * (qx[i] + qx[i - 1]) / (0.04 + h)
        const v = 0.5 * ratio * (qz[i] + qz[i - NX]) / (0.04 + h)
        const along = foam[u < 0 ? i + 1 : i - 1] - foam[i]
        const across = foam[v < 0 ? i + NX : i - NX] - foam[i]
        const transported = foam[i] + Math.min(0.5, Math.abs(u)) * along + Math.min(0.5, Math.abs(v)) * across
        const breaking = Math.max(0, dh - 0.005) * Math.max(0, 1 - 0.86 * h)
        const wash = Math.max(0, -u - 0.031) * Math.max(0, 1 - h * 2.8)
        this.nextFoam[i] = Math.min(1.5, transported * (h < 0.004 ? 0.85 : 0.988) + 8 * breaking + 1.9 * wash)
        this.wet[i] = h > 0.012 ? 1 : this.wet[i] * 0.998
        continue
      }

      const surf = Math.max(0, Math.abs(qx[i]) + Math.abs(qz[i]) - 0.8 * h) / (0.12 + h)
      foam[i] = Math.min(1.4, foam[i] * 0.983 + 0.026 * surf + 0.34 * Math.max(0, dh - 0.026) / (1 + h * h))
    }

    if (this.openCoast) {
      this.foam = this.nextFoam
      this.nextFoam = foam
      this.breakers.step(this)
    }

    this.drive()
  }

  pack() {
    const { level, pixels, base, bed, foam } = this

    for (let i = 0; i < N; i++) {
      const h = level[i] - bed[i]
      pixels[4 * i] = h > 0.001 ? level[i] : Math.min(bed[i] - 0.01, 0.08)
      pixels[4 * i + 1] = foam[i]
      pixels[4 * i + 2] = h
      pixels[4 * i + 3] = this.openCoast ? this.wet[i] : base[i]
    }
  }
}
