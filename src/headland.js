import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { floor, reefs } from './tank.js'
import { rand, makeStone } from './textures.js'
import { shapes } from './physics.js'

const height = (x, z) => Math.max(-12, Math.min(1.95, floor(x)) - Math.max(0, x - 4) * 0.38
  + T.MathUtils.smoothstep(Math.abs(z), 3.3, 14) * (Math.sin(z * 0.46) * 0.64 + 0.3 * Math.cos(x * 1.3)))

function beach(group, uniforms) {
  const geo = new T.PlaneGeometry(54, 100, 240, 360).rotateX(-Math.PI / 2)
  const p = geo.attributes.position

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    p.setY(i, height(x, z) + 0.009 * Math.sin(8 * x + z) * Math.sin(6 * z))
  }

  geo.computeVertexNormals()
  const sand = new T.MeshStandardMaterial({ roughness: 0.87 })

  sand.onBeforeCompile = shader => {
    shader.uniforms.grit = uniforms.noiseMap
    shader.vertexShader = 'varying vec3 site;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      site = position;
    `)

    shader.fragmentShader = 'varying vec3 site; uniform sampler2D grit;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `
        vec4 a = texture2D(grit,site.xz*0.16);
        vec4 b = texture2D(grit,site.xz*0.73);
        float ripple=sin(32.*site.x+17.*a.r+site.z*2.+b.r);
        float grains=0.73+0.19*a.a+0.27*b.a+0.29*(a.r-0.4)+0.045*ripple;
        vec3 base=mix(vec3(0.51,0.37,0.20),vec3(0.93,0.74,0.49),smoothstep(0.06,0.79,site.y+a.r*0.26));
        diffuseColor.rgb=base*grains;
      `)
  }

  const mesh = new T.Mesh(geo, sand)
  mesh.receiveShadow = true
  group.add(mesh)
}

function beacon(group) {
  const tower = new T.Group()
  tower.position.set(11.35, 1.78, -18.6)
  tower.scale.setScalar(0.73)
  group.add(tower)
  for (let i = 0; i < 3; i++) {
    const pane = new T.Mesh(new T.BoxGeometry(0.17, 0.29, 0.07), new T.MeshStandardMaterial({ color: 0x263741 }))
    pane.position.set(0, 0.5 + 1.46 * i, 0.87 - i * 0.17)
    tower.add(pane)
  }

  const white = new T.MeshStandardMaterial({ color: 0xfff2d8 })
  const red = new T.MeshStandardMaterial({ color: 0xbf3d29 })
  const black = new T.MeshStandardMaterial({ color: 0x203039 })

  function ring(bottom, top, y, h, material) {
    const mesh = new T.Mesh(new T.CylinderGeometry(top, bottom, h, 24), material)
    mesh.position.y = y + h / 2
    tower.add(mesh)
    return mesh
  }

  ring(1, 0.69, -0.65, 2.7, white)
  ring(0.69, 0.56, 2.05, 1.16, red)
  ring(0.56, 0.46, 3.21, 0.9, white)
  ring(0.55, 0.87, 4.11, 0.19, black)
  ring(0.43, 0.43, 4.3, 0.86, black)
  ring(0.44, 0.44, 4.59, 0.42, new T.MeshBasicMaterial({ color: 0xffcf79 }))
  ring(0.63, 0.07, 5.16, 0.38, red)
  ring(0.033, 0.02, 5.52, 0.48, black)

  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6
    const bar = ring(0.02, 0.02, 4.3, 0.39, black)
    bar.position.set(0.78 * Math.sin(angle), 4.49, 0.78 * Math.cos(angle))
  }

  const rail = new T.Mesh(new T.TorusGeometry(0.78, 0.026, 5, 24), black)
  rail.rotation.x = Math.PI / 2
  rail.position.y = 4.69
  tower.add(rail)
}

function scatter(group, stone) {
  const dummy = new T.Object3D()
  const rock = new T.DodecahedronGeometry(1, 2)
  const p = rock.attributes.position

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const r = 1 + 0.125 * Math.sin(6 * x - 4 * z) * Math.cos(3 * y + z)
    p.setXYZ(i, x * r, y * r + 0.045 * Math.sin(14 * x + 8 * z) * Math.cos(y * 11), z * r)
  }

  rock.computeVertexNormals()
  const material = new T.MeshStandardMaterial({ map: stone, bumpMap: stone, bumpScale: 0.43, roughness: 0.82 })
  const rocks = new T.InstancedMesh(rock, material, 720)
  const gravel = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), material, 4900)
  const shrubs = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), material, 920)
  const colors = [0xb29c82, 0x766e65, 0xd6ba94, 0xbab1a2, 0x686867, 0x95897a]

  function put(mesh, i, x, y, z, r, h, d, color) {
    dummy.rotation.set(rand() * 0.35, 6.28 * rand(), rand() * 0.43 - 0.21)
    dummy.position.set(x, y, z)
    dummy.scale.set(r, h, d)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    mesh.setColorAt(i, new T.Color(color).multiplyScalar(0.7 + 0.45 * rand()))
  }

  for (let i = 0; i < gravel.count; i++) {
    const x = -6.3 + rand() * 8.5, z = (rand() - 0.5) * 22
    const r = (0.009 + 0.069 * rand() ** 4) * (0.72 + 0.33 * Math.sin(x * 5 + Math.cos(z)))
    put(gravel, i, x, height(x, z), z, r, r * 0.53, r * 1.22, colors[i % colors.length])
  }

  for (let i = 0; i < 235; i++) {
    const x = rand() * 7.3 - 5.8, z = (i % 2 ? -1 : 1) * (4.4 + rand() * 6.6)
    const r = (0.12 + rand() ** 2 * 0.95) * (z > 0 ? 0.48 : 1)
    put(rocks, i, x, height(x, z) - 0.11, z, r, r * (0.54 + 0.92 * rand()), r * 1.4, colors[i % 6])
  }

  for (let i = 235; i < rocks.count; i++) {
    const t = rand(), z = -18.6 - rand() * 7
    const x = 14 - t * 36
    const y = (0.2 + 0.1 * t + 0.10 * Math.sin(11 * t)) * 4 + t * 5
    const r = 1.1 + rand() * 1.47
    put(rocks, i, x, y - r * 1.1, z, r, r * 1.49, r, colors[i % 6])
  }

  for (let i = 0; i < shrubs.count; i++) {
    const t = 0.111 + 0.889 * rand(), z = -20 - rand() * 7
    const x = 14 - t * 36
    const y = 1.28 + 0.4 * Math.sin(11 * t) + t * 5.4
    const r = 0.18 + rand() * 0.6
    put(shrubs, i, x, y, z, r, r * (i % 7 ? 0.9 : 2.7), r, i % 3 ? 0x2e542d : 0x6c7934)
  }

  for (const batch of [rocks, gravel, shrubs]) {
    batch.castShadow = batch.receiveShadow = true
    group.add(batch)
  }
}

function duneGrass(group) {
  const stems = new T.InstancedMesh(
    new T.ConeGeometry(0.012, 1, 3).translate(0, 0.5, 0),
    new T.MeshStandardMaterial(), 7200
  )

  const blade = new T.Object3D()
  let x, z
  for (let i = 0; i < stems.count; i++) {
    if (i % 45 === 0) {
      x = -7.3 - rand() * 3.4
      z = rand() * 31 - 20
    }

    const px = x + (rand() - 0.5) * 0.51, pz = z + (rand() - 0.5) * 0.58
    blade.position.set(px, height(px, pz) - 0.025, pz)
    blade.rotation.set(rand() - 0.5, rand() * 2.1, 0.24 + (rand() - 0.5) * 1.37)
    blade.scale.set(1, 0.18 + 0.56 * rand(), 1)
    blade.updateMatrix()
    stems.setMatrixAt(i, blade.matrix)
    stems.setColorAt(i, new T.Color().setHSL(0.134 + 0.09 * rand(), 0.41, 0.18 + 0.35 * rand()))
  }
  stems.castShadow = stems.receiveShadow = true
  group.add(stems)
}

// Staining around the high water mark and iron-rich seams in the concrete.
function weather(material, uniforms) {
  material.onBeforeCompile = shader => {
    shader.uniforms.grit = uniforms.noiseMap
    shader.vertexShader = 'varying vec3 site;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      site=(modelMatrix*vec4(position,1.)).xyz;
    `)

    shader.fragmentShader = 'varying vec3 site; uniform sampler2D grit;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `
        vec2 uv=vec2(site.x+site.z,site.y+site.z*0.78);
        vec4 c=texture2D(grit,uv*0.52);
        vec4 f=texture2D(grit,uv*2.34+0.022*c.rg);
        float pitting=smoothstep(0.62,0.75,c.r+0.15*f.g);
        float salt=1.-smoothstep(0.18,0.58,site.y+0.22*c.r+0.079*f.g);
        float crack=smoothstep(0.8,0.96,c.b)*smoothstep(0.49,0.71,f.r+0.15*c.g);
        diffuseColor.rgb*=(0.55+0.36*c.r+0.31*f.a+0.35*f.r-0.27*pitting-0.6*crack);
        diffuseColor.rgb*=mix(vec3(1.),vec3(0.29,0.39,0.31),salt);
      `)
  }
}

export function headland(group, uniforms) {
  const sun = new T.DirectionalLight(0xffedcd, 2.52)
  sun.position.copy(uniforms.sunDir.value).multiplyScalar(18)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 0.4, far: 42 })
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.00017
  sun.shadow.normalBias = 0.012
  sun.shadow.radius = 2
  group.add(sun, new T.HemisphereLight(0xc4e6ff, 0x988379, 1.37))
  const stone = makeStone()
  beach(group, uniforms)
  scatter(group, stone)
  beacon(group)
  duneGrass(group)

  const concrete = new T.MeshStandardMaterial({
    color: 0xb7a893, map: stone, bumpMap: stone, bumpScale: 0.64, roughness: 0.77
  })

  weather(concrete, uniforms)

  for (const [x, y, z, w, h, d] of reefs) {
    const parts = Math.ceil(w / 1.3)
    for (let i = 0; i < parts; i++) {
      const block = new T.Mesh(new RoundedBoxGeometry(w / parts - 0.012, h, d, 2, 0.049), concrete)
      block.position.set(x - w * 0.5 + (i + 0.5) * w / parts, y, z)
      block.castShadow = block.receiveShadow = true
      group.add(block)
    }
  }

  const geometry = {
    cube: new RoundedBoxGeometry(1, 1, 1, 3, 0.04),
    slab: new RoundedBoxGeometry(...shapes.slab, 3, 0.045),
    cylinder: new T.CylinderGeometry(0.46, 0.46, 1.22, 48),
    ball: new T.SphereGeometry(0.5, 48, 32)
  }

  const ochre = concrete.clone()
  ochre.color.set(0xff912c)
  return (kind, size) => {
    const mesh = new T.Mesh(geometry[kind], ochre)
    mesh.scale.setScalar(size)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
}
