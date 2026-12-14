import * as T from 'three'
import { NZ } from './sea.js'

// A closed fold along each crest. The upper and lower skins share the lip,
// allowing a cavity under it that cannot be represented by one height per cell.
export function rollers(overlay, sea, uniforms) {
  const segments = 36, stride = segments + 1
  const geo = new T.BufferGeometry()
  const positions = new T.BufferAttribute(new Float32Array(stride * NZ * 3), 3)
  const params = new T.BufferAttribute(new Float32Array(stride * NZ * 3), 3)
  const indices = new T.BufferAttribute(new Uint16Array(6 * segments * NZ), 1)
  geo.setAttribute('position', positions)
  geo.setAttribute('profile', params)
  geo.setIndex(indices)

  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms,
    vertexShader: `
      attribute vec3 profile;
      varying vec3 shape, p;
      void main() {
        shape=profile;
        p=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform sampler2D noiseMap;
      uniform float time;
      varying vec3 shape,p;
      void main() {
        vec2 uv = vec2(p.z,shape.x-0.48*time);
        vec4 grains = texture2D(noiseMap,uv*vec2(0.51,0.97));
        vec4 patches = texture2D(noiseMap,uv*vec2(0.18,0.23)+grains.rr*0.025);
        vec3 N = normalize(cross(dFdx(p),dFdy(p)) + 0.32*length(dFdx(p))*length(dFdy(p))*(grains.rgb-0.5));
        vec3 V = normalize(cameraPosition-p);
        float F = pow(1.-abs(dot(V,N)),3.);
        float sky = smoothstep(-0.05,0.8,reflect(-V,N).y);
        vec3 body = mix(vec3(0.013,0.034,0.043),vec3(0.048,0.113,0.128),0.5+0.5*N.y);
        body += vec3(0.37,0.44,0.51)*(0.09+0.62*F)*sky;
        body *= 0.67 + 0.45*patches.r + 0.28*grains.g;
        vec4 froth = texture2D(noiseMap,uv*vec2(1.1,1.82)+patches.rr*0.034);
        float lip = 1.-smoothstep(0.025,0.27,abs(shape.x-0.64));
        float white = smoothstep(0.94,1.46,patches.r+grains.g*0.32+grains.b*0.19+0.25*froth.g+lip*shape.y*0.78+shape.z*0.51);
        vec3 foam = vec3(0.59,0.68,0.74)*(0.54+0.31*grains.r+0.25*patches.g+0.24*froth.g);
        gl_FragColor=vec4(mix(body,foam,white),1.);
        #include <colorspace_fragment>
      }`
  })

  const mesh = new T.Mesh(geo, material)
  mesh.frustumCulled = false
  overlay.add(mesh)

  // Reuse ballistic droplets along the line where the plunging edge lands.
  const perRow = 48
  const drops = new T.BufferGeometry()
  const spray = new T.BufferAttribute(new Float32Array(NZ * perRow * 3), 3)
  drops.setAttribute('position', spray)
  const seeds = Float32Array.from({ length: NZ * perRow * 3 }, () => Math.random())

  const mist = new T.Points(drops, new T.PointsMaterial({
    size: 0.027, color: 0xdce8ef, transparent: true, opacity: 0.68, depthWrite: false
  }))

  mist.frustumCulled = false
  overlay.add(mist)

  return function update() {
    let index = 0, count = 0
    const fronts = sea.breakers.fronts

    for (let j = 1; j < NZ; j++) {
      const f = fronts[j]
      const { x, z, growth } = f

      if (f.spray > 0) {
        for (let n = 0; n < perRow; n++) {
          const k = 3 * (j * perRow + n)
          const t = 0.68 - f.spray - seeds[k] * 0.15
          const dy = t * (0.55 + 2.26 * seeds[k + 1] - 4.905 * t)
          if (t < 0 || dy <= 0) continue
          spray.setXYZ(count++, f.hitX - t * (0.43 + 1.82 * seeds[k + 2]), f.hitY + dy, z + t * (seeds[k] - 0.5))
        }
      }

      if (!f.active || growth <= 0) continue
      const head = f.top + f.rise
      const bottom = f.trough - 0.08
      const lip = Math.min(f.lip, head + 0.06)
      const reach = f.reach
      const white = Math.min(1, Math.max(0, 0.36 + f.age * 1.9))
      const wash = f.landed ? 1 : Math.min(1, Math.max(0, f.age - 0.21) * 4)
      const fall = Math.max(0.02, head - lip)
      const thickness = 0.043 + 0.18 * f.rise

      for (let n = 0; n <= segments; n++) {
        let dx, y
        if (n <= 12) {
          const u = 1 - n / 12
          dx = u * (0.8 + 1.12 * f.rise)
          y = head - (f.rise + 0.082) * u * u
        } else if (n <= 22) {
          const u = (n - 12) / 10
          dx = -reach * Math.sin(1.48 * u)
          y = head + (lip - head) * u * u + 0.15 * u * (1 - u)
        } else if (n <= 26) {
          const angle = (n - 22) * Math.PI / 4
          dx = -reach + thickness * (1 - Math.cos(angle)) * 0.5
          y = lip - thickness * Math.sin(angle) * 0.5
        } else {
          // The concave underside curves back towards the body of the wave.
          const u = (n - 26) / 10
          const v = 1 - u
          dx = (thickness - reach) * v*v*(1+2*u) + 0.85*v*u*u - 0.36*u*u*u
          y = lip*v*v*v + 3*(lip+fall*0.96-thickness)*u*v*v + 3*(head-thickness)*v*u*u + bottom*u*u*u
        }

        const i = j * stride + n
        const ruffle = Math.sin(z*13.86 + sea.time*6 + n*0.12) + 0.46*Math.sin(z*19.54 - sea.time*4)
        const height = bottom + (y - bottom) * growth
        const turbulence = Math.sin(18.3*z - sea.time*11.6+n*0.83) + 0.53*Math.cos(12.17*z+sea.time*8.2+n*1.34)
        positions.setXYZ(i, x+dx, height + (ruffle*0.011 + turbulence*0.022*white)*growth, z)
        params.setXYZ(i, n / segments, white, wash)
      }

      const prev = fronts[j-1]
      if (!prev.active || prev.growth <= 0 || Math.abs(prev.x-x) > 0.58) continue

      for (let n = 0; n < segments; n++) {
        const i = j * stride + n
        indices.array[index++] = i
        indices.array[index++] = i + 1
        indices.array[index++] = i - stride
        indices.array[index++] = i + 1
        indices.array[index++] = i + 1 - stride
        indices.array[index++] = i - stride
      }
    }

    geo.setDrawRange(0, index)
    drops.setDrawRange(0, count)
    positions.needsUpdate = params.needsUpdate = indices.needsUpdate = true
    spray.needsUpdate = true
  }
}
