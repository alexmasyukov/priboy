import * as T from 'three'
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js'
import initSolver from './fluid.wasm?init'
import { realismView } from './realism.js'
import { shapes } from './physics.js'
import { Tank, floor, depth, length, width, reefs, spacing, toe } from './tank.js'

const resolution = 64, cell = 0.25, scale = cell * resolution / 2

// Reconstruct a volume from the current particle positions. Each particle
// contributes a compact poly6 kernel, including detached sheets of water.
function triangulate(surface, positions, view) {
  const n = resolution, r = 1.9 * spacing / cell
  const field = surface.field
  const foam = view?.foam
  if (foam) surface.palette.fill(0)
  field.fill(0)
  surface.normal_cache.fill(0)

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] / cell + n / 2
    const y = (positions[i + 1] - surface.position.y) / cell + n / 2
    const z = positions[i + 2] / cell + n / 2

    for (let k = Math.ceil(z - r); k < z + r; k++) {
      const dz = (k - z) / r
      for (let j = Math.max(0, Math.ceil(y - r)); j < Math.min(n, y + r); j++) {
        const u = 1 - dz * dz - ((j - y) / r) ** 2
        if (u <= 0) continue
        const offset = (k * n + j) * n
        for (let a = Math.ceil(x - r); a < x + r; a++) {
          const w = u - ((a - x) / r) ** 2
          if (w <= 0) continue
          const weight = w * w * w
          field[offset + a] += weight
          if (foam) surface.palette[(offset + a) * 3] += foam[i / 3] * weight
        }
      }
    }
  }

  view?.extend(surface, cell)
  // MarchingCubes averages each triangle's gradients in flat shading mode.
  surface.material.flatShading = !view
  surface.update()
}

function clay(color) {
  return new T.MeshStandardMaterial({ color, flatShading: true, roughness: 0.84 })
}

function terrain(scene) {
  const base = new T.Shape()
  base.moveTo(-length, -depth - 0.38)
  base.lineTo(-length, floor(-length))
  base.lineTo(toe, -depth)
  base.lineTo(length, -depth)
  base.lineTo(length, -depth - 0.38)
  const geometry = new T.ExtrudeGeometry(base, { depth: width * 2, bevelEnabled: false })
  const bed = new T.Mesh(geometry, clay(0xc6c1b6))
  bed.position.z = -width
  scene.add(bed)
  const concrete = clay(0x818e9d)

  for (const [x, y, z, w, h, d] of reefs) {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), concrete)
    mesh.position.set(x, y, z)
    scene.add(mesh)
  }

  const grid = new T.GridHelper(80, 80, 0x465263, 0x343e4c)
  grid.position.y = -depth - 0.4
  scene.add(grid)
}

const geometries = {
  cube: new T.BoxGeometry(),
  slab: new T.BoxGeometry(),
  cylinder: new T.CylinderGeometry(0.5, 0.5, 1, 16),
  ball: new T.IcosahedronGeometry(0.5, 2)
}

export async function labScene(renderer, scene, camera, audio, realistic = false) {
  const instance = await initSolver()
  let tank
  let mode = 'surface'
  const studio = new T.Group()
  scene.add(studio)
  const backdrop = new T.Color(0x202833)
  studio.add(new T.HemisphereLight(0xe8f3ff, 0x99acbc, 1.65))
  const light = new T.DirectionalLight(0xfff7e8, 2.3)
  light.position.set(-4, 9, -5)
  studio.add(light)
  terrain(studio)

  const surface = new MarchingCubes(resolution, clay(0x21a8e1), false, realistic, realistic ? 60000 : 36000)
  surface.material.polygonOffset = true
  surface.material.polygonOffsetFactor = 1
  surface.material.polygonOffsetUnits = 1
  surface.scale.setScalar(scale)
  surface.position.y = 5
  surface.isolation = 1.28
  surface.frustumCulled = false

  const wire = new T.Mesh(surface.geometry, new T.MeshBasicMaterial({
    color: 0x06314c, wireframe: true, transparent: true, opacity: 0.58
  }))

  wire.frustumCulled = false
  surface.add(wire)
  studio.add(surface)
  const coast = realistic ? realismView(renderer, scene, camera, surface) : null
  const overlay = new T.Scene()
  let particles
  const matrix = new T.Matrix4(), color = new T.Color()
  const slow = new T.Color(0x238dcc), fast = new T.Color(0x82f9ff)
  const solid = clay(0xffac32)
  const meshes = []
  const sphere = new T.Sphere(new T.Vector3(), spacing * 0.64)
  const hit = new T.Vector3()
  const wave = document.getElementById('wave')
  let queued = false

  function makeObject(kind, size) {
    if (coast) return coast.object(kind, size)
    const mesh = new T.Mesh(geometries[kind], solid)
    mesh.scale.set(...shapes[kind].map(v => v * size))
    return mesh
  }

  function refresh() {
    tank.bodies.forEach(({ body }, i) => {
      meshes[i].position.copy(body.position)
      meshes[i].quaternion.copy(body.quaternion)
    })

    studio.visible = !coast || mode !== 'surface'
    scene.background = studio.visible ? backdrop : null
    if (coast) coast.visible(!studio.visible)
    if (!studio.visible) {
      triangulate(surface, tank.positions, coast)
      coast.update(tank)
      return
    }

    const p = tank.positions, v = tank.velocities
    surface.visible = mode !== 'particles'
    wire.visible = mode === 'wire'
    if (surface.visible) triangulate(surface, p)
    const radius = spacing * (surface.visible ? 0.25 : 0.44)
    matrix.makeScale(radius, radius, radius)

    for (let i = 0; i < p.length; i += 3) {
      matrix.setPosition(p[i], p[i + 1], p[i + 2])
      particles.setMatrixAt(i / 3, matrix)
      const speed = Math.sqrt(v[i] ** 2 + v[i + 1] ** 2 + v[i + 2] ** 2)
      particles.setColorAt(i / 3, color.lerpColors(slow, fast, Math.min(1, speed / 5)))
    }

    particles.instanceMatrix.needsUpdate = true
    particles.instanceColor.needsUpdate = true
  }

  return {
    overlay, makeObject,
    pick(ray, target) {
      const p = tank.positions
      let nearest = Infinity
      for (let i = 0; i < p.length; i += 3) {
        sphere.center.fromArray(p, i)
        if (!ray.intersectSphere(sphere, hit)) continue
        const distance = ray.origin.distanceToSquared(hit)
        if (distance < nearest) {
          nearest = distance
          target.copy(hit)
        }
      }
      return nearest < Infinity
    },
    get sea() { return tank },
    mode(value) {
      mode = value
      refresh()
    },
    wave() {
      queued = true
      wave.disabled = true
    },
    drop(mesh, kind, size, x, z, height) {
      tank.drop(kind, size, x, z, height)
      meshes.push(mesh)
      if (meshes.length > tank.bodies.length) meshes.shift().removeFromParent()
    },
    reset(wind) {
      while (meshes.length) meshes.pop().removeFromParent()
      tank = new Tank(instance.exports, wind)
      tank.onImpact = audio.splash
      coast?.reset(tank)

      if (!particles) {
        particles = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), clay(0xffffff), tank.count)
        particles.frustumCulled = false
        particles.instanceMatrix.setUsage(T.DynamicDrawUsage)
        studio.add(particles)
      }

      queued = wave.disabled = false
    },
    step(wind) {
      if (queued && tank.wave()) queued = wave.disabled = false
      tank.step(wind)
      coast?.step(tank)
    },
    draw(changed) {
      if (changed) refresh()
      if (studio.visible) renderer.render(scene, camera)
      else coast.draw(tank)
      renderer.autoClear = false
      renderer.render(overlay, camera)
      renderer.autoClear = true
    }
  }
}
