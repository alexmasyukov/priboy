import * as T from 'three'

// Ballistic spray and a short-lived corrugated sheet of water around the impact.
function spraySheet(noise) {
  const material = new T.MeshBasicMaterial({
    color: 0xb6ccdb, side: T.DoubleSide, transparent: true, depthWrite: false
  })

  material.onBeforeCompile = shader => {
    shader.uniforms.noise = noise
    shader.vertexShader = 'varying vec2 sheetUv;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nsheetUv=vec2(uv.x,1.-uv.y);'
    )

    shader.fragmentShader = 'uniform sampler2D noise; varying vec2 sheetUv;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `
        vec4 n = texture2D(noise,sheetUv*vec2(2.,0.19));
        vec4 spray = texture2D(noise,sheetUv*vec2(4.,0.38)+0.07*n.rr);
        float density = n.r + 0.28*spray.g + 0.15*spray.b - sheetUv.y*0.55;
        diffuseColor.a *= smoothstep(0.12,0.53,density)*(1.-smoothstep(0.42,1.,sheetUv.y));
        diffuseColor.rgb *= 0.68 + 0.83*spray.r;
      `
    )
  }

  return material
}

export function splashes(scene, noise) {
  const openCoast = Boolean(noise)
  const live = []
  const count = openCoast ? 1600 : 920, segments = openCoast ? 192 : 96

  const sheet = new T.MeshBasicMaterial({
    color: 0xcefff9, side: T.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false
  })

  const droplets = new T.ShaderMaterial({
    defines: openCoast ? { OPEN_COAST: 1 } : {},
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float size;
      varying float fade;
      void main() {
        vec4 view = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * view;
        #ifdef OPEN_COAST
          gl_PointSize = clamp(size*540./-view.z,1.,9.);
        #else
          gl_PointSize = clamp(size*1850./-view.z,1.,24.);
        #endif
        fade = smoothstep(-0.1,0.35,position.y);
      }`,
    fragmentShader: `
      varying float fade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        #ifdef OPEN_COAST
          gl_FragColor = vec4(0.83,0.89,0.93, 0.78*fade * (1.-smoothstep(0.1,0.5,d)));
        #else
          gl_FragColor = vec4(0.89,1.,1., fade * (1.-smoothstep(0.22,0.5,d)));
        #endif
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
    const crown = new T.Mesh(new T.PlaneGeometry(1, 1, segments, 5), openCoast ? spraySheet(noise) : sheet.clone())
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
