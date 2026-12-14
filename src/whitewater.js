import * as T from 'three'
import { DT } from './grid.js'
import { floor, width } from './tank.js'

// Continue only the render field. Reflect the lateral density profile and
// taper it into the open sea. Salva retains its original solid boundaries.
export function extendField(surface, cell, wall) {
  const { field, size: n, palette, isolation } = surface
  const half = n / 2
  const sea = Math.round(half - surface.position.y / cell)
  const edge = Math.floor(width / cell) - 1
  const end = half - 4
  const paddle = half + (wall - 1.18) / cell

  for (let k = 0; k < n; k++) {
    const dz = Math.abs(k - half)
    const side = Math.max(0, dz - edge)
    const src = dz > edge ? half + Math.sign(k - half) * (edge - Math.floor(0.68 * side)) : k
    const amount = T.MathUtils.smoothstep(dz, edge, end)
    const offset = Math.round(Math.sin(side * 0.24) * 0.23 * side)

    for (let j = 1; j <= sea + 16; j++) {
      const dest = (n * k + j) * n
      const origin = (n * src + j) * n
      const level = T.MathUtils.clamp(isolation + (sea - j) * 1.7, 0, 3.4)

      for (let i = side ? 0 : Math.floor(paddle); i < n; i++) {
        const q = dest + i
        const from = origin + Math.min(n - 1, i + offset)
        const blend = Math.max(amount, T.MathUtils.smoothstep(i, paddle, half + end))
        const water = field[from]
        const beyond = Math.max(water, level * T.MathUtils.smoothstep(i, paddle, paddle + 4))
        field[q] = beyond * (1 - blend) + level * blend
        palette[q * 3] = palette[from * 3] * (1 - blend)
      }
    }
  }
}

export function whitewater(pass) {
  const size = 128
  const wet = new Uint8Array(size * size)
  const trail = new T.DataTexture(wet, size, size, T.RedFormat)
  trail.minFilter = trail.magFilter = T.LinearFilter
  const capacity = 5800
  const xyz = new Float32Array(capacity * 3), velocity = new Float32Array(capacity * 3)
  const life = new Float32Array(capacity)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(xyz, 3).setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('life', new T.BufferAttribute(life, 1).setUsage(T.DynamicDrawUsage))

  const spray = new T.Points(geometry, new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute float life;
      varying float alpha;
      void main(){
        vec4 p = modelViewMatrix*vec4(position,1.);
        gl_Position = projectionMatrix*p;
        float seed = fract(float(gl_VertexID)*0.618);
        gl_PointSize = clamp((5.+seed*seed*29.)/max(0.2,-p.z),1.,11.);
        alpha = smoothstep(0.,0.14,life)*(0.46+0.44*seed);
        if(life<=0.) gl_Position = vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      varying float alpha;
      void main(){
        float d=length(gl_PointCoord-0.5);
        gl_FragColor=vec4(0.94,0.99,1.,alpha*(1.-smoothstep(0.13,0.5,d)));
      }`
  }))

  spray.frustumCulled = false
  pass.add(spray)
  let foam, last, wall, cursor, seed

  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }

  function reset(tank) {
    foam = new Float32Array(tank.count)
    last = new Float32Array(tank.velocities)
    wall = tank.wall
    wet.fill(0)
    life.fill(0)
    cursor = 0
    seed = 3187
  }

  function step(tank) {
    const p = tank.positions, v = tank.velocities
    wall = tank.wall

    for (let i = 0; i < wet.length; i++) if (wet[i]) wet[i]--

    for (let i = 0; i < capacity; i++) {
      if (life[i] <= 0) continue
      const j = 3 * i
      life[i] -= DT
      velocity[j + 1] -= 9.81 * DT
      xyz[j] += velocity[j] * DT
      xyz[j + 1] += velocity[j + 1] * DT
      xyz[j + 2] += velocity[j + 2] * DT
    }

    // Foam rides individual water particles. Velocity changes on impact,
    // aerated lips and shallow, fast return flow feed it independently.
    for (let i = 0; i < tank.count; i++) {
      const j = 3 * i, x = p[j], y = p[j + 1], z = p[j + 2]
      const vx = v[j], vy = v[j + 1], vz = v[j + 2]
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz)
      const shock = Math.abs(vy - last[j + 1] + 9.81 * DT) + Math.abs(vx - last[j]) * 0.55
      const shallow = y - floor(x)
      const lip = Math.max(0, y - 0.32) * Math.max(0, speed - 1.45) * 0.14
      const hit = Math.max(0, shock - 0.38) * 0.48 * Math.min(1, speed / 3)
      const wash = Math.max(0, 0.55 - shallow) * speed * 0.54
      const exposure = T.MathUtils.smoothstep(y, -0.55, 0.04)
      const source = Math.min(1, Math.max(lip, hit, wash)) * exposure
      foam[i] = Math.min(1, foam[i] * 0.982 + source * (hit > 0.25 ? 0.61 : 0.105))

      if (shallow < 0.38) {
        const u = Math.floor((x + 8) * 8), w = Math.floor((z + 8) * 8)
        for (let a = -2; a <= 2; a++) {
          for (let b = -2; b <= 2; b++) {
            const q = (w + a) * size + u + b
            wet[q] = Math.max(wet[q], 255 - (a * a + b * b) * 32)
          }
        }
      }

      if (y < -0.25 || speed < 2.25 || x > wall - 0.75 || random() > 0.74 * source) continue
      const count = Math.min(10, Math.ceil(1.7 * speed * source))
      for (let k = 0; k < count; k++) {
        const q = cursor * 3
        life[cursor] = 0.22 + random() * 0.49
        const energy = Math.min(5, speed) * 0.44
        for (let d = 0; d < 3; d++) {
          xyz[q + d] = p[j + d] + (random() - 0.5) * 0.34
          velocity[q + d] = v[j + d] * 0.76 + energy * (random() - (d === 1 ? 0.02 : 0.5))
        }
        cursor = (cursor + 1) % capacity
      }
    }

    last.set(v)
  }

  return {
    reset, step, trail,
    get foam() { return foam },
    extend(surface, cell) { extendField(surface, cell, wall) },
    update() {
      trail.needsUpdate = true
      geometry.attributes.position.needsUpdate = geometry.attributes.life.needsUpdate = true
    }
  }
}
