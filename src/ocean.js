import * as T from 'three'
import sky from './sky.glsl?raw'
import surf from './surf.frag?raw'
import vertexShader from './water.vert?raw'
import fragmentShader from './water.frag?raw'
import { NX, NZ, X0, Z0, DX } from './sea.js'

export function ocean(renderer, scene, camera, sea, uniforms) {
  const bottom = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthTexture: new T.DepthTexture(1, 1)
  })

  const mirror = new T.WebGLRenderTarget(1, 1)
  const reflection = camera.clone()
  const clip = [new T.Plane(new T.Vector3(0, 1, 0), -0.02)]
  const state = new T.DataTexture(sea.pixels, NX, NZ, T.RGBAFormat, T.FloatType)
  state.minFilter = state.magFilter = T.LinearFilter
  const resolution = new T.Vector2()
  const pass = new T.Scene()

  const defines = sea.openCoast ? { OPEN_COAST: 1 } : {}

  const gridUniforms = {
    ...uniforms,
    stateMap: { value: state },
    origin: { value: new T.Vector2(X0, Z0) },
    grid: { value: new T.Vector2(NX, NZ) },
    cell: { value: DX },
    range: { value: new T.Vector2(camera.near, camera.far) },
    resolution: { value: resolution }
  }

  const copy = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    defines,
    depthFunc: T.AlwaysDepth,
    uniforms: {
      ...gridUniforms,
      image: { value: bottom.texture },
      depths: { value: bottom.depthTexture }
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 viewRay;
      void main(){
        vUv=uv;
        vec3 ray = vec3(position.x/projectionMatrix[0][0], position.y/projectionMatrix[1][1], -1.);
        viewRay = ray * mat3(viewMatrix);
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader: `
      #ifdef OPEN_COAST
        ${sky}
      #endif
      varying vec2 vUv;
      uniform sampler2D image, depths;
      uniform vec2 resolution, range;
      float linearDepth(vec2 uv) {
        return range.x * range.y / (range.y - texture2D(depths,uv).r * (range.y-range.x));
      }
      float occlusion(float diff) {
        return smoothstep(0.02,0.25,diff) * (1.-smoothstep(0.3,1.85,diff));
      }
      void main(){
        gl_FragColor = texture2D(image, vUv);
        gl_FragDepth = texture2D(depths,vUv).r;
        float z = linearDepth(vUv);
        #ifdef OPEN_COAST
          if (gl_FragDepth >= 1.) {
            gl_FragColor = vec4(atmosphere(normalize(viewRay)),1.);
            #include <colorspace_fragment>
            return;
          }
          vec3 p = cameraPosition + z*viewRay;
          vec2 st = ((p.xz-origin)/cell+0.5)/grid;
          float trace = texture2D(stateMap,st).a * (1.-smoothstep(0.05,0.55,p.y));
          gl_FragColor.rgb *= 1.-trace*0.6;
          gl_FragColor.rgb += trace*vec3(0.018,0.028,0.04);
        #endif
        float ao = 0.;
        vec2 dir = vec2(0.87,0.49);
        vec2 unit = resolution.y / (resolution*z);
        for(int i=0;i<6;i++) {
          dir = mat2(0.36,0.933,-0.933,0.36)*dir;
          vec2 delta = dir*unit*(0.12+0.083*float(i));
          float a = z-linearDepth(vUv+delta);
          float b = z-linearDepth(vUv-delta);
          ao += occlusion(max(a,b)+min(0.,min(a,b)));
        }
        gl_FragColor.rgb *= 1.-ao*0.082;
        #include <colorspace_fragment>
      }`
  }))

  copy.renderOrder = -2
  copy.frustumCulled = false
  pass.add(copy)
  const plane = new T.PlaneGeometry((NX - 1) * DX, (NZ - 1) * DX, NX - 1, NZ - 1)
  plane.rotateX(-Math.PI / 2)
  plane.translate(X0 + (NX - 1) * DX / 2, 0, Z0 + (NZ - 1) * DX / 2)

  const water = new T.Mesh(plane, new T.ShaderMaterial({
    defines,
    uniforms: {
      ...gridUniforms,
      bottomMap: { value: bottom.texture },
      depthMap: { value: bottom.depthTexture },
      mirrorMap: { value: mirror.texture }
    },
    vertexShader, fragmentShader: sea.openCoast ? surf : fragmentShader
  }))

  // Extend the outermost rows beyond the numerical tank for distant water.
  const extent = sea.openCoast ? 1400 : 100
  const coords = plane.attributes.position

  for (let i = 0; i < coords.count; i++) {
    if (coords.getZ(i) < Z0 + 0.1) coords.setZ(i, -extent)
    if (coords.getZ(i) > -Z0 - 0.3) coords.setZ(i, extent)
    if (coords.getX(i) > X0 + (NX - 2) * DX) coords.setX(i, extent)
  }

  pass.add(water)
  const target = new T.Vector3()
  reflection.up.set(0, -1, 0)
  renderer.shadowMap.autoUpdate = false
  const overlay = new T.Scene()

  const cachedView = new T.Matrix4()
  let wasMoving = false

  function draw(update, shadows, moving) {
    if (update) {
      sea.pack()
      state.needsUpdate = true
      uniforms.time.value = sea.time
      uniforms.wind.value = sea.wind
    }

    renderer.getDrawingBufferSize(resolution)
    // Refraction and planar reflections reuse the opaque scene until it changes.
    if (shadows || moving || wasMoving || !cachedView.equals(camera.matrixWorld)
      || bottom.width !== resolution.x || bottom.height !== resolution.y) {
      cachedView.copy(camera.matrixWorld)
      bottom.setSize(resolution.x, resolution.y)
      mirror.setSize(Math.ceil(resolution.x / 3), Math.ceil(resolution.y / 3))
      renderer.shadowMap.needsUpdate = shadows
      renderer.setRenderTarget(bottom)
      renderer.render(scene, camera)
      reflection.projectionMatrix.copy(camera.projectionMatrix)
      reflection.position.copy(camera.position)
      reflection.position.y *= -1
      camera.getWorldDirection(target)
      target.y *= -1
      reflection.lookAt(target.add(reflection.position))
      renderer.clippingPlanes = clip
      renderer.setRenderTarget(mirror)
      renderer.render(scene, reflection)
      renderer.clippingPlanes = []
      renderer.setRenderTarget(null)
    }

    wasMoving = moving
    renderer.render(pass, camera)
    renderer.autoClear = false
    renderer.render(overlay, camera)
    renderer.autoClear = true
  }

  return { draw, overlay }
}
