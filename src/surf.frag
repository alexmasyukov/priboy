uniform sampler2D stateMap, noiseMap, bottomMap, depthMap, mirrorMap;
uniform vec2 resolution, grid, range;
uniform float cell, time, wind;
varying vec3 world;
varying vec2 st;

float distanceToCamera(float depth) {
  return range.x * range.y / (range.y - depth * (range.y - range.x));
}

float heightAt(vec2 offset) {
  vec4 c = texture2D(stateMap, st + offset / grid);
  return mix(world.y, c.r, smoothstep(0.,0.06,c.b));
}

void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  float surface = 1. / gl_FragCoord.w;
  float path = distanceToCamera(texture2D(depthMap, uv).r) - surface;
  vec4 data = texture2D(stateMap, st);
  if (path <= 0. || data.b < 0.003) discard;

  float t = time;
  vec2 p = world.xz;
  vec3 V = normalize(cameraPosition - world);
  vec2 gradient = vec2(
    heightAt(vec2(-1.,0.))-heightAt(vec2(1.,0.)),
    heightAt(vec2(0.,-1.))-heightAt(vec2(0.,1.))
  ) / (2. * cell);

  float offshore = smoothstep(21.,31.,p.x);
  gradient *= 1. - offshore;
  float windFactor = min(1.7,wind/8.);
  float shallow = smoothstep(0.,0.28,data.b);
  vec2 swell = p * vec2(0.045,0.018) + vec2(t*0.043,t*0.003);
  vec4 longWave = textureLod(noiseMap,swell,0.);
  float lod = max(0., log2(surface/18.));
  vec4 n1 = textureLod(noiseMap,p*vec2(0.12,0.081) + t*vec2(0.068,-0.009) + longWave.rr*0.041,lod);

  vec4 n2 = textureLod(noiseMap,p.yx*vec2(0.183,0.36) + t*vec2(0.009,0.11) + 0.025*n1.rr,lod+0.32);
  vec4 n3 = textureLod(noiseMap,p*vec2(0.6,0.45) + vec2(t*0.13,-t*0.043),lod+0.72);

  vec2 ripple = (longWave.gr-0.5)*vec2(0.095,0.09) + (n1.gr-0.5)*0.14
              + (n2.gr-0.5)*0.26 + (n3.rg-0.5)*0.23;
  float shortWaves = 0.44 + 0.56*smoothstep(0.4,3.,data.b);
  ripple.x += 0.073*sin(p.x*24. + p.y*4.6 + 13.*n1.r + 5.5*t);
  ripple.x += 0.044*sin(p.x*47. - p.y*7.6 + 8.*n2.r + 8.3*t);
  // Subpixel wavelets fade with distance instead of shimmering at the horizon.
  ripple *= 1. - 0.82*smoothstep(18.,68.,surface);
  vec2 tilt = gradient * 1.15 + ripple * (0.028+windFactor) * shortWaves * shallow;
  vec3 N = normalize(vec3(tilt.x,1.,tilt.y));
  float facing = clamp(dot(N,V),0.,1.);
  vec3 R = reflect(-V,N);

  vec2 distortion = (mat3(viewMatrix)*vec3(tilt.x,0.,tilt.y)).xy;
  vec2 refractUV = clamp(uv - distortion*0.075*min(1.,path),0.001,0.999);
  float through = distanceToCamera(texture2D(depthMap,refractUV).r) - surface;
  if (through < 0.01) refractUV = uv;
  vec3 floorColor = texture2D(bottomMap,refractUV).rgb * 0.55;
  vec3 sea = mix(vec3(0.034,0.076,0.071),vec3(0.022,0.052,0.074),smoothstep(0.,3.,data.b));
  vec3 water = mix(sea,floorColor,exp(-vec3(2.6,1.75,1.6)*path));
  vec3 sky = mix(vec3(0.425,0.545,0.668),vec3(0.19,0.249,0.325),smoothstep(0.,0.64,R.y));
  float overcast = texture2D(noiseMap,0.24*R.xz/(0.21+max(0.,R.y)) + t*0.001).r;
  sky *= 0.75 + 0.46*overcast;
  vec2 mirrorUV = vec2(1.-uv.x,uv.y)+vec2(-1.,1.)*distortion*0.27;
  vec4 mirror = texture2D(mirrorMap,clamp(mirrorUV,0.,1.));
  float fresnel = 0.04 + 0.52*pow(1.-facing,4.);
  water = mix(water,sky*(1.-mirror.a)+mirror.rgb,fresnel);
  water *= 0.89 + 0.17*n2.r + 0.09*n1.g;

  // Unresolved short waves still break up the horizon at grazing angles.
  float distant = textureLod(noiseMap,p*vec2(0.018,0.039) + vec2(t*0.038,0.),0.).g;
  water += (distant-0.5)*0.077*smoothstep(21.,45.,surface)*windFactor;

  // A steepening front breaks, then leaves a thinner reticulated foam film.
  float bore = smoothstep(0.145,0.43,-gradient.x + (n1.r-0.5)*0.13);
  float breaker = bore * (1.-smoothstep(0.28,0.9,data.b));
  float edge = 1.-smoothstep(0.006,0.052,data.b);
  float wash = 1.-smoothstep(0.035,0.35,data.b);
  float energy = min(0.85,data.g) * (0.48+0.36*wash);
  // Before overturning the face is dark. The fallen lip supplies white water.
  float unbroken = smoothstep(1.1,2.25,p.x);
  breaker *= 1. - unbroken;
  energy *= 1. - 0.83*unbroken;
  vec2 drift = p*vec2(0.235,0.322) + vec2(0.068*t,0.);
  vec4 a = texture2D(noiseMap,drift + (n2.rg-0.5)*0.037);
  vec4 b = texture2D(noiseMap,drift.yx*2.53 + 0.025*a.rr - vec2(0.,0.04*t));
  vec4 c = texture2D(noiseMap,drift*5.13 + b.rr*0.035);
  float bubbles = 0.67*a.b + 0.37*b.b + 0.28*c.b;
  float lather = 0.64*a.r + 0.33*b.r + 0.22*c.g;
  float aeration = energy + 0.81*breaker + 0.4*edge + 0.05*wash;
  aeration *= 0.08 + 0.92*smoothstep(0.01,0.22,data.g+windFactor+breaker);
  float coverage = min(0.89,aeration) + 0.22*breaker;
  float foam = smoothstep(0.96,1.19,lather + bubbles + coverage*0.55);
  foam *= smoothstep(0.03,0.38,aeration) * (0.55 + 0.34*c.g + 0.13*b.g);
  foam = max(foam,(edge*0.64 + 0.32*breaker)*smoothstep(0.3,0.55,lather)*smoothstep(0.,0.22,aeration));
  water = mix(water,vec3(0.69,0.77,0.84)*(0.76+0.38*b.r),foam);
  water = mix(water,vec3(0.185,0.27,0.356),smoothstep(70.,280.,surface)*0.78);
  gl_FragColor = vec4(mix(floorColor,water,smoothstep(0.,0.022,path)),1.);
  #include <colorspace_fragment>
}
