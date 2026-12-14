import * as T from 'three'

// Ballistic spray and a short-lived corrugated sheet of water around the impact.
export function splashes(scene) {
  const live = []
  const count = 920, segments = 96
  const sheet = new T.MeshBasicMaterial({
    color: 0xcefff9, side: T.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false
  })

  const droplets = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float size;
      varying float fade;
      void main() {
        vec4 view = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(size*1850./-view.z,1.,24.);
        fade = smoothstep(-0.1,0.35,position.y);
      }`,
    fragmentShader: `
      varying float fade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(0.89,1.,1., fade * (1.-smoothstep(0.22,0.5,d)));
      }`
  })

  function emit(x, y, z, radius, speed) {
    const positions = new T.BufferAttribute(new Float32Array(count * 3), 3)
    const size = new T.BufferAttribute(new Float32Array(count), 1)
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', positions)
    geo.setAttribute('size', size)
    const spray = new T.Points(geo, droplets)
    spray.frustumCulled = false
    const crown = new T.Mesh(new T.PlaneGeometry(1, 1, segments, 5), sheet.clone())
    crown.frustumCulled = false
    const force = Math.min(11, speed * 0.63 * Math.sqrt(radius))
    const particles = []

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2
      const magnitude = 0.24 + Math.random() ** 1.75 * 0.9
      const vy = force * magnitude * (0.82 + 0.18 * Math.sin(7 * angle))
      const vr = force * (0.12 + Math.random() * 0.47)
      particles.push([Math.cos(angle), Math.sin(angle), vr, vy])
      size.setX(i, radius * (0.024 + Math.random() ** 3 * 0.11))
    }

    scene.add(spray, crown)
    live.push({ x, y, z, radius, age: 0, force, particles, positions, spray, crown })
  }

  function step(dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const event = live[i]
      const { x, y, z, radius, force, positions, particles, spray, crown } = event
      const t = event.age += dt

      if (t > 2.2) {
        scene.remove(spray, crown)
        spray.geometry.dispose()
        crown.geometry.dispose()
        crown.material.dispose()
        live.splice(i, 1)
        continue
      }

      for (let k = 0; k < count; k++) {
        const [a, b, vr, vy] = particles[k]
        const r = radius * 0.81 + vr * t / (1 + t * 0.55)
        positions.setXYZ(k, x + r * a, y + vy * t - 4.905 * t * t, z + r * b)
      }

      positions.needsUpdate = true
      crown.visible = t < 0.77
      if (!crown.visible) continue
      const p = crown.geometry.attributes.position
      crown.material.opacity = Math.max(0, 0.62 - t * 0.88)

      for (let j = 0; j <= segments; j++) {
        const angle = j * Math.PI * 2 / segments
        const v = force * (0.62 + 0.13 * Math.sin(7 * angle) + 0.13 * Math.sin(19 * angle + 2) + 0.08 * Math.sin(31 * angle))
        const height = Math.max(0, v * t - 5.8 * t * t)
        for (let k = 0; k <= 5; k++) {
          const f = k / 5
          const r = radius * (0.86 + 0.06 * Math.sin(9 * angle)) + force * t * (0.16 + 0.19 * f * f)
          p.setXYZ(j + k * (segments + 1), x + Math.cos(angle) * r, y - 0.17 + f * height, z + Math.sin(angle) * r)
        }
      }

      p.needsUpdate = true
    }
  }

  return { emit, step, clear: () => step(3), get active() { return live.length > 0 } }
}
