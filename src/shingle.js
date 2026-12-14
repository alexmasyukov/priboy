import * as T from 'three'
import { shingle } from './sea.js'
import { rand } from './textures.js'

export function buildShingle(scene, noise) {
  const beach = new T.PlaneGeometry(36, 76, 192, 384)
  beach.rotateX(-Math.PI / 2)
  const p = beach.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, shingle(p.getX(i), p.getZ(i)))
  beach.computeVertexNormals()
  // Bake contact shading once. Pebbles do not move with the swash.
  const width = 768, height = 1536
  const ao = new Uint8Array(width * height).fill(255)
  const contacts = new T.DataTexture(ao, width, height, T.RedFormat)
  contacts.magFilter = contacts.minFilter = T.LinearFilter
  contacts.needsUpdate = true

  const ground = new T.MeshStandardMaterial({ roughness: 0.7 })

  ground.onBeforeCompile = shader => {
    shader.uniforms.noise = noise
    shader.uniforms.contacts = { value: contacts }
    shader.vertexShader = 'varying vec2 pos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\npos=position.xz;'
    )

    shader.fragmentShader = 'uniform sampler2D noise, contacts; varying vec2 pos;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `
        vec4 grains = texture2D(noise,pos*0.54);
        vec4 grit = texture2D(noise,pos*0.21);
        float variation = grains.a * 0.64 + grains.g*0.43 + 0.43*grit.a + grit.r*0.45;
        vec2 uv = (pos + vec2(6.9,9.1)) / vec2(8.2,18.2);
        float shadow = texture2D(contacts,uv).r;
        diffuseColor.rgb = vec3(0.082,0.068,0.055) * variation * variation * shadow;
      `
    )
  }

  const groundMesh = new T.Mesh(beach, ground)
  groundMesh.receiveShadow = true
  scene.add(groundMesh)

  // Bands of gravel sort by size from the wash line to the back of the beach.
  const count = 19800
  const geo = new T.IcosahedronGeometry(1, 1)
  const rock = geo.attributes.position

  for (let i = 0; i < rock.count; i++) {
    const x = rock.getX(i), y = rock.getY(i), z = rock.getZ(i)
    const r = 1 + 0.054 * Math.sin(x * 6.2 + 2 * y) * Math.cos(z * 5.6)
    rock.setXYZ(i, r * x, r * y, r * z)
  }

  const mat = new T.MeshStandardMaterial({ roughness: 0.34, metalness: 0.03 })

  mat.onBeforeCompile = shader => {
    shader.uniforms.noise = noise
    shader.vertexShader = 'varying vec3 point;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\npoint = (instanceMatrix * vec4(position,1.)).xyz;'
    )

    shader.fragmentShader = 'uniform sampler2D noise; varying vec3 point;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `
        #include <color_fragment>
        vec4 n = texture2D(noise,point.xz*0.94+point.y*0.46);
        float veins = smoothstep(0.83,0.91,n.r+0.1*n.g);
        diffuseColor.rgb *= 0.5 + 0.6 * n.r + 0.38 * n.a;
        diffuseColor.rgb += 0.15*veins;
      `
    ).replace('#include <opaque_fragment>', `
      float reflectance = pow(1. - max(0.,dot(normal,normalize(vViewPosition))),4.);
      outgoingLight += vec3(0.32,0.37,0.41)*(0.06+0.58*reflectance)*max(0.,(vec4(normal,0.)*viewMatrix).y);
      #include <opaque_fragment>
    `)
  }

  const pebbles = new T.InstancedMesh(geo, mat, count)
  const palette = [0x302e2a, 0x46423b, 0x52504d, 0x232526, 0x706151, 0x615b51, 0x84827a, 0x383939, 0x222320, 0xa39a8c, 0x5c5651, 0xd6cec0]
  const dummy = new T.Object3D()

  for (let i = 0; i < count; i++) {
    const x = rand() * 8 - 6.8
    const z = 18 * (rand() - 0.5)
    const belt = 0.55 + 0.45 * Math.cos(3.7 * x + 0.66 * z + Math.sin(2 * z) * 0.38)
    const radius = (0.013 + 0.052 * rand() ** 2.6) * (0.54 + 0.6 * belt) * (x > -0.8 ? 0.46 : 1)
    const px = (x + 6.9) * width / 8.2, py = (z + 9.1) * height / 18.2
    const r = 1.7 * radius * width / 8.2

    for (let u = Math.max(0, Math.floor(px-r)); u <= Math.min(width-1, px+r); u++) {
      for (let v = Math.max(0, Math.floor(py-r)); v <= Math.min(height-1, py+r); v++) {
        const dist = ((u-px)**2 + (v-py)**2) / (r*r)
        ao[u+width*v] *= 0.22 + 0.78 * Math.min(1,dist)
      }
    }

    dummy.position.set(x, shingle(x, z) + 0.12 * radius, z)
    dummy.rotation.set(rand() * 0.56 - 0.28, rand() * Math.PI, rand() * 0.55 - 0.27)
    dummy.scale.set(radius * (1 + 0.38 * rand()), radius * (0.42 + 0.35 * rand()), radius * 0.84)
    dummy.updateMatrix()
    pebbles.setMatrixAt(i, dummy.matrix)
    const shade = palette[Math.floor(rand() ** 1.4 * palette.length)]
    pebbles.setColorAt(i, new T.Color(shade).multiplyScalar(0.57 + rand() * 0.55))
  }

  pebbles.receiveShadow = true
  pebbles.layers.set(1)
  scene.add(pebbles)
}
