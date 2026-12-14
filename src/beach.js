import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { coast, terrain } from './sea.js'
import { rand, makeStone } from './textures.js'
import { shapes } from './physics.js'

function shore(scene, uniforms) {
  const geo = new T.PlaneGeometry(84, 100, 300, 360)
  geo.rotateX(-Math.PI / 2)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, terrain(p.getX(i), p.getZ(i)))
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i)) > 41.9) p.setX(i, Math.sign(p.getX(i)) * 150)
    if (Math.abs(p.getZ(i)) > 49.9) p.setZ(i, Math.sign(p.getZ(i)) * 150)
  }

  geo.computeVertexNormals()
  const mat = new T.MeshStandardMaterial({ roughness: 0.92 })

  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = 'varying vec3 pos;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      pos = position;
    `)

    shader.fragmentShader = `
      varying vec3 pos;
      uniform sampler2D noiseMap;
      uniform float time;
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      vec2 p = pos.xz;
      vec4 sand = texture2D(noiseMap, p * 0.14);
      vec4 detail = texture2D(noiseMap, p * 0.43);
      float wet = smoothstep(0.02, 0.43, pos.y + 0.21 * (sand.r - 0.5));
      vec3 beach = mix(vec3(0.53,0.335,0.16),vec3(0.98,0.76,0.47), wet);
      beach = mix(beach, vec3(0.83,0.72,0.44),smoothstep(0.03,0.46,-pos.y));
      float ridges = cos(p.x*19.0 + p.y*3.0 + 10.0*sand.r + 1.2*detail.r);
      float grain = 0.52*(sand.a-0.5)+0.36*(detail.a-0.5)+0.34*(sand.r-0.5);
      beach *= 1.0 + grain + 0.046*ridges*(0.3+wet);
      diffuseColor.rgb = beach;
    `)
  }

  const sand = new T.Mesh(geo, mat)
  sand.receiveShadow = true
  scene.add(sand)
}

function tetrapod() {
  const parts = []
  const up = new T.Vector3(0, 1, 0)

  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 2 / 3
    const dir = i === 3 ? up : new T.Vector3(0.943 * Math.sin(a), -1 / 3, 0.943 * Math.cos(a))
    const arm = new T.CylinderGeometry(0.26, 0.43, 1.25, 12)
    arm.translate(0, 0.495, 0)
    arm.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, dir))
    parts.push(arm)
  }

  return mergeGeometries(parts)
}

function boulder() {
  const geo = new T.DodecahedronGeometry(1, 1)
  const p = geo.attributes.position

  for (let i = 0; i < p.count; i++) {
    const v = new T.Vector3().fromBufferAttribute(p, i)
    v.multiplyScalar(1 + 0.12 * Math.sin(7 * v.x + 4 * v.z) * Math.cos(5 * v.y))
    p.setXYZ(i, v.x, v.y, v.z)
  }

  geo.computeVertexNormals()
  return geo
}

function scatter(scene) {
  const dummy = new T.Object3D()
  const stones = new T.InstancedMesh(boulder(), new T.MeshStandardMaterial(), 2600)
  const colors = [0x716559, 0xc09d75, 0xf9ddae, 0xae9980, 0x5b5754, 0xe0b788]

  for (let i = 0; i < stones.count; i++) {
    const z = rand() * 46 - 23
    const x = coast(z) + (rand() < 0.54 ? (rand() - 0.5) * 5 - 1.8 : rand() * 24 - 16)
    const r = 0.012 + rand() ** 5 * (x < -7 ? 0.21 : 0.095)
    dummy.position.set(x, terrain(x, z), z)
    dummy.scale.set(r, r * 0.62, r * 1.34)
    dummy.rotation.set(rand(), rand() * 6, rand() * 0.4)
    dummy.updateMatrix()
    stones.setMatrixAt(i, dummy.matrix)
    stones.setColorAt(i, new T.Color(colors[i % colors.length]))
  }

  stones.castShadow = stones.receiveShadow = true
  scene.add(stones)
  const grass = new T.InstancedMesh(new T.ConeGeometry(0.026, 1, 4).translate(0, 0.5, 0), new T.MeshStandardMaterial(), 1800)

  for (let i = 0; i < grass.count; i++) {
    const cluster = Math.floor(i / 60)
    const z = Math.sin(cluster * 27) * 13 + (rand() - 0.5) * 0.55
    const x = -10.2 + Math.cos(cluster * 13) * 2.8 + (rand() - 0.5) * 0.64
    dummy.position.set(x, terrain(x, z) - 0.05, z)
    dummy.rotation.set(rand() - 0.5, rand() * 6, rand() - 0.48)
    dummy.scale.set(1, 0.22 + rand() * 0.6, 1)
    dummy.updateMatrix()
    grass.setMatrixAt(i, dummy.matrix)
    grass.setColorAt(i, new T.Color().setHSL(0.175 + rand() * 0.075, 0.52, 0.28 + rand() * 0.32))
  }

  grass.castShadow = grass.receiveShadow = true
  scene.add(grass)
}

export function buildBeach(scene, physics, uniforms) {
  if (!physics.sea.openCoast) {
    shore(scene, uniforms)
    scatter(scene)
  }

  const stoneMap = makeStone()

  const material = color => new T.MeshStandardMaterial({
    color, shadowSide: T.DoubleSide, map: stoneMap, bumpMap: stoneMap, bumpScale: 0.72, roughness: 0.8
  })

  const concrete = material(0xe6dac8), gray = material(0xa2a5a6), rock = material(0x706c66)
  const orange = material(0xfa6425)
  const ivory = material(0xfff7e3)
  const pod = tetrapod(), stone = boulder()

  const geometries = {
    cube: new RoundedBoxGeometry(1, 1, 1, 3, 0.046),
    slab: new RoundedBoxGeometry(...shapes.slab, 3, 0.042),
    ball: new T.SphereGeometry(0.5, 48, 32),
    cylinder: new T.CylinderGeometry(0.46, 0.46, 1.22, 48)
  }

  const stripe = new T.SphereGeometry(0.502, 48, 8, 0, Math.PI * 2, 1.39, 0.36)

  function makeObject(kind, size, mat = concrete) {
    const mesh = new T.Mesh(geometries[kind], mat)
    if (mat === orange && kind === 'ball') mesh.add(new T.Mesh(stripe, ivory))
    mesh.castShadow = mesh.receiveShadow = true
    mesh.scale.setScalar(size)
    return mesh
  }

  if (physics.sea.openCoast) return makeObject

  function place(kind, x, z, size, yaw, mat) {
    const mesh = makeObject(kind, size, mat)
    const [w, h, d] = shapes[kind].map(v => v * size)
    mesh.position.set(x, terrain(x, z) + h * 0.43, z)
    mesh.rotation.set(kind === 'ball' ? -0.52 : 0.05, yaw, kind === 'ball' ? 0.37 : -0.11)
    scene.add(mesh)
    physics.obstacle(mesh, kind, w, h, d)
  }

  place('cube', -4.4, 0.05, 2.08, -0.2, concrete)
  place('cube', -2.25, 1.6, 1.32, 0.47, gray)
  place('ball', -5.18, 2.38, 1.4, -0.2, orange)
  place('ball', -3.79, 2.8, 0.77, 0, concrete)
  place('ball', -0.72, -1.68, 1.66, 0, concrete)
  place('slab', -4.7, -3.24, 1.45, 0.43, gray)
  place('ball', -3.1, -2.59, 0.83, 0.36, orange)
  place('cube', -1.5, 5.45, 1.73, -0.34, concrete)
  place('cylinder', -5.24, 5.21, 1.08, 0, gray)

  for (const [start, end, incline] of [[-9.4, 6.45, 0.16], [9.3, 4.6, -0.18]]) {
    for (let x = -10; x < end; x += 0.93) {
      const z = start + x * incline + rand() * 0.28
      const floor = terrain(x, z)

      for (let j = -1; j <= 1; j++) {
        const r = 0.51 + rand() * 0.57
        const b = new T.Mesh(stone, rock)
        b.scale.set(r * 1.2, r, r)
        b.position.set(x, Math.max(-0.65, floor - 0.09), z + j * 0.87 + rand() * 0.25)
        b.rotation.set(rand(), rand() * 6, rand())
        b.castShadow = b.receiveShadow = true
        scene.add(b)
        physics.obstacle(b, 'ball', r * 1.83, r * 1.83, r * 1.83)
      }

      if (x < -6) continue
      const unit = new T.Mesh(pod, rand() < 0.6 ? gray : concrete)
      const s = 0.86 + rand() * 0.43
      unit.position.set(x, Math.max(0.31, floor + 0.6) + rand() * 0.39, z + (rand() - 0.5) * 1.56)
      unit.scale.setScalar(s)
      unit.rotation.set(rand() * 2, rand() * 4, rand() * 2)
      unit.castShadow = unit.receiveShadow = true
      scene.add(unit)
      physics.obstacle(unit, 'ball', 1.42 * s, 1.42 * s, 1.42 * s)
    }
  }

  return makeObject
}
