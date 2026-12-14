uniform vec2 range, resolution;
uniform sampler2D noiseMap;
uniform vec3 sunDir;
uniform float time, wind;

const vec3 haze=vec3(0.69,0.815,0.906);

float linearDepth(float d){
  return range.x*range.y/(range.y-d*(range.y-range.x));
}

vec3 daylight(vec3 dir){
  float h=max(dir.y,0.);
  float light=max(dot(dir,sunDir),0.);
  vec3 blue=mix(haze,vec3(0.045,0.268,0.62),1.-exp(-h*5.3));
  return blue+vec3(1.,0.78,0.48)*(0.14*pow(light,6.)+0.38*pow(light,85.));
}

float cloud(vec2 uv){
  vec4 a=texture2D(noiseMap,uv);
  vec4 b=texture2D(noiseMap,uv*2.43+0.053*a.rg);
  vec4 c=texture2D(noiseMap,uv*6.21+0.019*b.rg);
  return 0.57*a.r+0.28*b.r+0.15*c.r;
}

vec3 sky(vec3 dir){
  float h=max(0.,dir.y);
  vec2 uv=dir.xz/(0.058+h)*0.077+vec2(0.28+0.002*time,0.19);
  float density=cloud(uv);
  float edge=cloud(uv+0.008*sunDir.xz)-density;
  float veil=smoothstep(0.51,0.675,density)*smoothstep(0.,0.12,h);
  vec3 c=mix(daylight(dir),vec3(1.,0.976,0.94)*(0.90-1.52*edge-0.85*(density-0.53)),veil);
  float light=max(0.,dot(dir,sunDir));
  c+=vec3(1.,0.85,0.56)*(pow(light,650.)+5.*pow(light,8500.));
  float az=atan(dir.z,dir.x);
  float ridge=0.062*texture2D(noiseMap,vec2(az*0.18,0.4)).r+0.014*sin(az*13.)+0.009*sin(az*7.);
  ridge+=0.015*(texture2D(noiseMap,vec2(az*1.72,0.71)).r-0.5);
  float peak=ridge+0.012*sin(az*22.)+0.014;
  c=mix(c,vec3(0.465,0.589,0.72),1.-smoothstep(peak-0.001,peak+0.001,dir.y));
  c=mix(c,vec3(0.299,0.457,0.596),1.-smoothstep(ridge-0.001,ridge+0.001,dir.y));
  return c;
}
