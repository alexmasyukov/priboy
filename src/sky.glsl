// Project cloud strata at different altitudes. Sampling the same density
// towards the light gives each layer a pale edge and a shaded underside.
uniform sampler2D noiseMap, stateMap;
uniform vec2 origin, grid;
uniform float time, cell;
varying vec3 viewRay;

float cloudDensity(vec2 p) {
  vec2 warp = texture2D(noiseMap, p * 0.63).rg - 0.5;
  vec2 q = p + 0.043 * warp;
  return 0.63 * texture2D(noiseMap,q).r
       + 0.26 * texture2D(noiseMap,q * 2.72).r
       + 0.11 * texture2D(noiseMap,q * 7.26).r;
}

vec3 atmosphere(vec3 dir) {
  float h = max(dir.y, 0.);
  vec2 p = dir.xz / (0.19 + h);
  vec2 uv = p * vec2(0.123,0.135) + vec2(time*0.00094,0.43);
  float relief = cloudDensity(dir.yz * vec2(1.18,0.54)+vec2(0.,time*0.0007));
  uv.x += (relief-0.5)*0.081;
  float mid = cloudDensity(uv*0.68 + 0.23);
  float base = cloudDensity(uv);
  float side = cloudDensity(uv + vec2(0.011,0.005));
  float clouds = smoothstep(0.24,0.79,base + 0.48*(mid-0.51) + 0.51*(relief-0.5));
  float light = clamp(1.08*(side-base),-0.19,0.19);
  vec3 sky = mix(vec3(0.81,0.845,0.87),vec3(0.245,0.326,0.418),clouds);
  float detail = texture2D(noiseMap,dir.yz*vec2(2.25,1.22)+0.07*base+time*0.001).r;
  sky += light + (mid-0.51)*0.12 + (detail-0.5)*0.2;
  sky *= 0.92 - 0.29*h;
  float haze = exp(-h * 25.);
  vec3 horizon = mix(vec3(0.69,0.723,0.755),vec3(0.59,0.695,0.788),smoothstep(0.,0.08,h));
  sky += 0.06 * exp(-h * 7.);
  return mix(sky,horizon,haze);
}
