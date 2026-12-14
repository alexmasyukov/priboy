uniform sampler2D stateMap, noiseMap, bottomMap, depthMap, mirrorMap;
uniform vec2 resolution, grid, range;
uniform float cell, time, wind;
varying vec3 world;
varying vec2 st;

float distanceToCamera(float depth) {
  return range.x * range.y / (range.y - depth * (range.y - range.x));
}

float heightAt(vec2 offset, float here) {
  vec4 cellData = texture2D(stateMap, st + offset / grid);
  return mix(here, cellData.r, smoothstep(0., 0.08, cellData.b));
}

void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  float surface = 1. / gl_FragCoord.w;
  float path = distanceToCamera(texture2D(depthMap, uv).r) - surface;
  vec4 data = texture2D(stateMap, st);
  if (path <= 0. || data.b < 0.006) discard;

  vec2 p = world.xz;
  float t = time;
  vec3 V = normalize(cameraPosition - world);
  vec2 gradient = vec2(
    heightAt(vec2(-1.,0.),world.y)-heightAt(vec2(1.,0.),world.y),
    heightAt(vec2(0.,-1.),world.y)-heightAt(vec2(0.,1.),world.y)
  ) / (2. * cell);

  vec4 n1 = texture2D(noiseMap, p * vec2(0.051,0.033) + vec2(t*0.024,t*0.004));
  vec4 n2 = texture2D(noiseMap, p.yx * vec2(0.067,0.105) + vec2(-t*0.009,t*0.047) + n1.rg * 0.014);
  vec4 n3 = texture2D(noiseMap, p * vec2(0.21,0.153) + vec2(t*0.075,-t*0.013) + n2.rr * 0.033);
  vec4 n4 = texture2D(noiseMap, p.yx * 0.44 + vec2(t*0.03,t*0.067));
  vec2 chop = vec2(n1.g+n2.r, n2.g+n1.r) - 1.;
  vec2 fine = vec2(n3.g+n4.r,n4.g+n3.r) - 1.;
  float breeze = (0.07 + wind * 0.114) * smoothstep(0.,0.31,data.b);
  vec2 tilt = gradient * 0.91 + (chop*0.21 + fine*0.117)*breeze;
  vec3 N = normalize(vec3(tilt.x,1.,tilt.y));

  vec2 refractUV = uv - (mat3(viewMatrix)*vec3(tilt.x,0.,tilt.y)).xy * 0.105 * min(1.,path);
  float through = distanceToCamera(texture2D(depthMap,refractUV).r) - surface;
  if (through < 0.01 || any(greaterThan(abs(refractUV-0.5),vec2(0.5)))) {
    through = path;
    refractUV = uv;
  }

  vec3 floorColor = texture2D(bottomMap,refractUV).rgb;
  float depth = min(through, path+1.8);
  vec2 bedPoint = p - V.xz*depth*0.65;
  vec2 warp = 0.05*texture2D(noiseMap,bedPoint*0.084 + time*0.008).rg;
  float a = texture2D(noiseMap,bedPoint*0.085 + warp + t*0.006).b;
  float b = texture2D(noiseMap,bedPoint.yx*0.091 - warp + t*0.005).b;
  floorColor *= 1.0 + 2.9*min(a,b)*smoothstep(0.04,0.6,depth);

  vec3 transmittance = exp(-vec3(1.65,0.68,0.52)*depth);
  vec3 lagoon = mix(vec3(0.012,0.52,0.46),vec3(0.002,0.083,0.159),smoothstep(0.3,5.2,depth));
  float sun = max(dot(N,normalize(vec3(0.34,0.82,-0.59))),0.);
  vec3 water = mix(lagoon*(0.45 + 0.7*sun),floorColor,transmittance);
  vec3 R = reflect(-V,N);
  vec3 sky = mix(vec3(0.88,0.97,1.),vec3(0.22,0.52,0.88),clamp(R.y,0.,1.));
  vec2 reflected = vec2(1.-uv.x,uv.y) + vec2(-1.,1.) * (mat3(viewMatrix)*vec3(tilt.x,0.,tilt.y)).xy*0.19;
  vec4 mirror = texture2D(mirrorMap,reflected);
  float fresnel = 0.045 + 0.78*pow(1.-max(0.,dot(N,V)),3.6);
  water = mix(water,sky*(1.-mirror.a)+mirror.rgb,fresnel);
  water *= 0.94 + 0.25*n1.r + 0.07*(n3.g-0.5);

  vec3 light = normalize(vec3(0.23,0.77,-0.66));
  float glint = max(0.,dot(light,R));
  water += vec3(1.,0.93,0.74)*(2.6*pow(glint,920.)+0.13*pow(glint,30.));

  float lace = n2.r*0.5+n3.r*0.32+n4.g*0.18;
  float film = smoothstep(0.,0.036,path);
  float swash = 1.-smoothstep(0.01,0.17+0.12*n1.r,data.b);
  float contact = 1.-smoothstep(0.025,0.29,path);
  float crest = smoothstep(0.19,0.62,length(gradient)+0.24*(n2.r-0.5)) * smoothstep(0.03,0.2,world.y);
  float froth = 0.46*swash + 0.38*contact + min(0.82,data.g*0.89) + crest*0.37;
  float bubbles = n3.b*0.21 + n4.b*0.18;
  float foam = smoothstep(0.69,1.01,froth+lace*2.5-0.91+bubbles);
  foam *= smoothstep(0.035,0.29,froth) * (0.53+0.44*n3.g);
  foam *= 0.78 + 0.22*smoothstep(0.28,0.65,n4.r);
  water = mix(water,vec3(0.92,1.,1.)*(0.89+0.16*n4.r),foam);
  gl_FragColor = vec4(mix(texture2D(bottomMap,uv).rgb,water,film),1.);
  #include <colorspace_fragment>
}
