import { NX, NZ, DX, DT, X0, Z0 } from './grid.js'

const clamp = value => Math.min(1, Math.max(0, value))
const column = x => Math.round((x - X0) / DX)

// Each cross-section follows a resolved incoming wave. The free edge leaves
// the height field and falls under gravity until it hits the water in front.
export class Breakers {
  fronts = Array.from({ length: NZ }, (_, j) => {
    const z = Z0 + j * DX

    return {
      z, x: 0, rise: 0, age: 0, active: false, landed: false, cooldown: 0,
      threshold: 2.68 + 0.24 * Math.sin(0.78 * z) + 0.055 * Math.cos(z * 2.05)
    }
  })

  reset() {
    for (const f of this.fronts) {
      f.active = false
      f.cooldown = 0
      f.landed = false
      f.spray = 0
    }
  }

  step(sea) {
    const { level, bed, base, foam, qx } = sea

    for (let j = 18; j < NZ - 18; j++) {
      const f = this.fronts[j]
      const row = j * NX
      f.cooldown -= DT
      f.spray = Math.max(0, f.spray - DT)
      if (!f.active && f.cooldown > 0) continue
      let peak = 0, k = 0
      const min = column(f.active ? f.x - 0.48 : 1.42)
      const max = column(f.active ? f.x + 0.32 : 4.4)

      for (let i = row + min; i <= row + max; i++) {
        const slope = level[i + 1] - level[i - 1]
        if (slope <= peak || level[i] - bed[i] < 0.085 || qx[i] > 0.18) continue
        if (bed[i] !== base[i] || bed[i + 1] !== base[i + 1] || bed[i - 1] !== base[i - 1]) continue
        peak = slope
        k = i
      }

      // Subcell peak estimate avoids stepping by a whole grid interval.
      if (!k && !f.active) continue
      if (!k) k = row + column(f.x)
      const a = level[k] - level[k - 2], b = level[k + 2] - level[k]
      const shift = peak ? clamp(0.5 + 0.5 * (b - a) / Math.max(0.0001, 2 * peak - a - b)) - 0.5 : 0
      const x = X0 + (k - row + shift) * DX

      if (!f.active) {
        if (peak < 0.074 || x > f.threshold + 1.12) continue
        f.active = true
        f.landed = false
        f.x = x
        f.age = -Math.max(0.24, (x - f.threshold) / 1.65)
        f.rise = 0
        f.top = level[k + 3]
        f.trough = level[k - 3]
      }

      f.age += DT
      const speed = 1.14 + 0.95 * clamp((f.x - 0.6) / 3.2)
      f.x -= speed * DT

      if (peak > 0.035 && !f.landed) {
        f.x += (x - f.x) * 0.17
        f.top += (level[k + 3] - f.top) * 0.23
        f.trough += (level[k - 3] - f.trough) * 0.23
        const target = Math.max(0, Math.min(0.41, 0.73 * (f.top - f.trough)))
        f.rise += (target - f.rise) * 0.13
      }

      const elapsed = Math.max(0, f.age)
      const launch = Math.sqrt(9.81 * f.rise)
      const growth = clamp(1 + f.age / 0.46)
      const lift = f.rise * growth
      f.reach = growth * (0.16 + elapsed * (0.93 + 0.72 * launch))
      f.lip = f.top + lift + elapsed * (0.62 * launch - 4.905 * elapsed)
      const hit = row + column(f.x - f.reach)
      const surface = level[hit]

      if (!f.landed && elapsed > 0.14 && (f.lip <= surface || elapsed > 0.65)) {
        f.landed = true
        f.spray = 0.68
        f.hitX = f.x - f.reach
        f.hitY = surface
        f.collapse = 0

        // Redirect a fraction of the plunging jet into the onshore bore.
        for (let n = -2; n <= 3; n++) {
          const i = hit + n
          const h = level[i] - bed[i]
          if (h < 0.008) continue
          const weight = 1 - Math.abs(n) / 4
          qx[i] -= Math.min(0.42, h) * weight * launch
          foam[i] = Math.max(foam[i], 1.36 * weight)
        }
      }

      if (f.landed) {
        f.collapse += DT / 0.42
        f.reach = f.x - f.hitX + 0.58 * f.collapse
        f.lip = f.hitY - 0.04
        if (f.collapse >= 1) {
          f.active = false
          f.cooldown = 1.05
        }
      }

      f.growth = growth * (f.landed ? 1 - f.collapse : 1)
    }
  }
}
