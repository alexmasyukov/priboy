import * as T from 'three'
import { depth, slope, spacing, toe } from './tank.js'
import { makeNoise } from './textures.js'
import { headland } from './headland.js'
import { whitewater } from './whitewater.js'
import atmosphere from './daylight.glsl?raw'
import water from './lagoon.frag?raw'

function recoverScene(uniforms) {
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    depthFunc: T.AlwaysDepth,
    uniforms,
    vertexShader: `
      varying vec3 sight;
      varying vec2 screen;
      void main(){
        screen=uv;
        sight=vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.)*mat3(viewMatrix);
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader: `
      ${atmosphere}
      uniform sampler2D bottomMap, bedDepth, trail;
      varying vec3 sight;
      varying vec2 screen;
      void main(){
        float depth=texture2D(bedDepth, screen).x;
        gl_FragDepth=depth;
        vec3 c;
        if(depth>=1.){
          c=sky(normalize(sight));
        }else{
          float dist=linearDepth(depth);
          vec3 p=cameraPosition+sight*dist;
          c=texture2D(bottomMap, screen).rgb;
          float wet=texture2D(trail,p.xz/16.+0.5).r*(1.-smoothstep(6.,7.,abs(p.x)));
          float wetEdge=1.-smoothstep(-0.04,0.29,p.y+0.18*(texture2D(noiseMap,p.xz*0.7).r-0.5));
          float damp=max(wetEdge,wet);
          vec2 unit=resolution.y/(resolution*dist);
          vec2 dir=vec2(0.67,-0.74);
          float occlusion=0.;
          for(int j=0;j<6;j++){
            dir=mat2(0.36,0.93,-0.93,0.36)*dir;
            vec2 delta=dir*unit*(0.024+0.038*float(j));
            float a=dist-linearDepth(texture2D(bedDepth,screen+delta).x);
            float b=dist-linearDepth(texture2D(bedDepth,screen-delta).x);
            occlusion+=smoothstep(0.01,0.14,max(a,b)+min(0.,min(a,b)))*(1.-smoothstep(0.29,1.62,max(a,b)));
          }
          c*=1.-0.092*occlusion;
          c*=1.-0.52*damp;
          float sheen=dot(vec3(0.,1.,0.),normalize(cross(dFdx(p),dFdy(p))));
          c+=vec3(0.15,0.19,0.23)*damp*pow(1.-abs(normalize(sight).y),3.)*smoothstep(0.3,0.9,sheen);
          c=mix(c,haze,1.-exp(-0.007*max(0.,dist-12.)));
        }
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  }))

  quad.renderOrder = -5
  quad.frustumCulled = false
  return quad
}

// Integrate projected particle density along the viewing ray. Each disk has
// the same volume as one Salva sample and fades to zero at its perimeter.
function thicknessPass(uniforms) {
  const kernel = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(2, 2))
  const radius = spacing * 1.54

  const material = new T.ShaderMaterial({
    uniforms: {
      bedDepth: uniforms.bedDepth,
      range: uniforms.range,
      radius: { value: radius },
      scale: { value: 0.97 * spacing ** 3 * 3 / (Math.PI * radius ** 2) }
    },
    depthTest: false, depthWrite: false,
    transparent: true, blending: T.CustomBlending,
    blendSrc: T.OneFactor, blendDst: T.OneFactor, blendEquation: T.AddEquation,
    vertexShader: `
      attribute vec3 center;
      uniform float radius;
      varying vec2 offset, screen;
      varying float z;
      void main(){
        vec4 p=viewMatrix*vec4(center,1.);
        z=-p.z;
        offset=position.xy;
        p.xy+=radius*offset;
        gl_Position=projectionMatrix*p;
        screen=gl_Position.xy/gl_Position.w*0.5+0.5;
      }`,
    fragmentShader: `
      uniform sampler2D bedDepth;
      uniform float radius, scale;
      uniform vec2 range;
      varying vec2 offset, screen;
      varying float z;
      void main(){
        float depth=texture2D(bedDepth,screen).r;
        float distance=range.x*range.y/(range.y-depth*(range.y-range.x));
        float visible=smoothstep(-radius,radius,distance-z);
        float k=max(0.,1.-dot(offset,offset));
        gl_FragColor=vec4(visible*scale*k*k,0.,0.,1.);
      }`
  })

  const mesh = new T.Mesh(kernel, material)
  mesh.frustumCulled = false
  const volume = new T.Scene()
  volume.add(mesh)

  return (renderer, camera, tank) => {
    if (!kernel.attributes.center) {
      kernel.instanceCount = tank.count
      const positions = new T.InstancedBufferAttribute(new Float32Array(tank.count * 3), 3)
      kernel.setAttribute('center', positions.setUsage(T.DynamicDrawUsage))
    }

    kernel.attributes.center.array.set(tank.positions)
    kernel.attributes.center.needsUpdate = true
    renderer.render(volume, camera)
  }
}

export function realismView(renderer, scene, camera, surface) {
  const group = new T.Group()
  scene.add(group)
  const pass = new T.Scene()
  const foam = whitewater(pass)
  const resolution = new T.Vector2()

  const bed = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1), type: T.HalfFloatType
  })

  const volume = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType, format: T.RedFormat, depthBuffer: false
  })

  const mirror = new T.WebGLRenderTarget(1, 1)
  const reflected = camera.clone()
  reflected.up.set(0, -1, 0)
  const direction = new T.Vector3()
  const clip = [new T.Plane(new T.Vector3(0, 1, 0), -0.025)]

  const uniforms = {
    seabed: { value: new T.Vector3(depth, slope, toe) },
    time: { value: 0 },
    wind: { value: 0 },
    resolution: { value: resolution },
    range: { value: new T.Vector2(camera.near, camera.far) },
    sunDir: { value: new T.Vector3(0.93, 0.44, -0.21).normalize() },
    noiseMap: { value: makeNoise() },
    bottomMap: { value: bed.texture },
    bedDepth: { value: bed.depthTexture },
    thicknessMap: { value: volume.texture },
    mirrorMap: { value: mirror.texture },
    trail: { value: foam.trail }
  }

  uniforms.noiseMap.value.anisotropy = 4
  const object = headland(group, uniforms)
  pass.add(recoverScene(uniforms))

  function liquid(far) {
    return new T.ShaderMaterial({
      defines: far ? { OFFSHORE: 1 } : {},
      uniforms,
      vertexColors: !far,
      vertexShader: `
        varying vec3 world, slope;
        varying float froth;
        uniform float time, wind;
        void main(){
          world=(modelMatrix*vec4(position,1.)).xyz;
          #ifdef OFFSHORE
            vec2 p=world.xz;
            float edge=smoothstep(7.2,13.,max(abs(p.x),abs(p.y)));
            float a=dot(p,vec2(1.43,-0.32))+time*3.7;
            float b=dot(p,vec2(0.63,0.27))+time*2.1;
            float k=edge*min(1.,wind/14.)*(1.-smoothstep(22.,85.,length(p)));
            world.y+=k*(0.14*sin(a)+0.23*sin(b));
            slope=vec3(-0.19*k*cos(a)-0.14*k*cos(b),1.,0.04*k*cos(a)-0.06*k*cos(b));
            froth=0.;
          #else
            slope=normal;
            froth=color.r;
          #endif
          gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
        }`,
      fragmentShader: atmosphere + water
    })
  }

  const sea = new T.PlaneGeometry(144, 144, 180, 180).rotateX(-Math.PI / 2)
  const positions = sea.attributes.position

  const stretch = x => x + Math.sign(x) * Math.max(0, (Math.abs(x) - 44) / 28) ** 5 * 968
  for (let i = 0; i < positions.count; i++) {
    positions.setXYZ(i, stretch(positions.getX(i)), 0, stretch(positions.getZ(i)))
  }

  pass.add(new T.Mesh(sea, liquid(true)))
  const near = new T.Mesh(surface.geometry, liquid(false))
  near.position.copy(surface.position)
  near.scale.copy(surface.scale)
  near.frustumCulled = false
  pass.add(near)
  const integrate = thicknessPass(uniforms)

  const previous = new T.Matrix4()
  let dirty = true
  renderer.shadowMap.autoUpdate = false

  function draw(tank) {
    renderer.getDrawingBufferSize(resolution)
    const w = resolution.x, h = resolution.y
    const moving = tank.bodies.some(({ body }) => body.sleepState !== 2)
    const angle = !previous.equals(camera.matrixWorld)
    if (dirty || moving || angle || bed.width !== w || bed.height !== h) {
      previous.copy(camera.matrixWorld)
      bed.setSize(w, h)
      mirror.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
      renderer.shadowMap.needsUpdate = moving || dirty
      renderer.setRenderTarget(bed)
      renderer.render(scene, camera)
      reflected.projectionMatrix.copy(camera.projectionMatrix)
      reflected.position.copy(camera.position)
      reflected.position.y *= -1
      camera.getWorldDirection(direction)
      direction.y *= -1
      reflected.lookAt(direction.add(reflected.position))
      renderer.clippingPlanes = clip
      renderer.setRenderTarget(mirror)
      renderer.render(scene, reflected)
      renderer.clippingPlanes = []
      dirty = moving
    }

    volume.setSize(Math.ceil(w / 3), Math.ceil(h / 3))
    renderer.setRenderTarget(volume)
    integrate(renderer, camera, tank)
    renderer.setRenderTarget(null)
    renderer.render(pass, camera)
  }

  return {
    object, draw,
    get foam() { return foam.foam },
    extend: foam.extend,
    step: foam.step,
    reset(tank) {
      dirty = true
      foam.reset(tank)
    },
    visible(value) {
      if (group.visible !== value) dirty = true
      group.visible = value
    },
    update(tank) {
      uniforms.time.value = tank.time
      uniforms.wind.value = tank.wind
      foam.update()
    }
  }
}
