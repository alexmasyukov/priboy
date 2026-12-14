uniform sampler2D bottomMap, bedDepth, thicknessMap, mirrorMap;
varying vec3 world, slope;

void main(){
  vec2 p=world.xz;
  float extent=max(abs(p.x),abs(p.y));
  #ifdef OFFSHORE
    if(extent<7.2) discard;
  #else
    if(extent>=7.2) discard;
  #endif

  vec2 uv=gl_FragCoord.xy/resolution;
  float z=1./gl_FragCoord.w;
  float bed=linearDepth(texture2D(bedDepth,uv).x)-z;
  vec3 V=normalize(cameraPosition-world);
  vec3 base=normalize(slope+vec3(0.,0.00001,0.));
  vec2 st=p+world.y*vec2(0.71,0.57);
  vec4 a=texture2D(noiseMap,st*vec2(0.091,0.058)+vec2(time*0.04,0.07));
  vec4 b=texture2D(noiseMap,st.yx*vec2(0.15,0.19)+0.039*a.rg+vec2(-0.018,0.05)*time);
  vec4 c=texture2D(noiseMap,st*vec2(0.56,0.42)+0.054*b.gr+vec2(0.068,0.013)*time);
  vec4 d=texture2D(noiseMap,st.yx*1.12+0.066*a.rg+vec2(0.021,0.11)*time);
  vec2 chop=vec2(a.g+b.r,a.r+b.g)-1.;
  vec2 fine=vec2(c.r+d.g,c.g+d.r)-1.;
  vec2 micro=texture2D(noiseMap,st*vec2(1.7,1.22)+0.1*c.gr+time*0.12).rg-0.5;
  vec2 ripples=(chop*0.113+fine*0.14+micro*0.105)*(0.25+0.055*wind);
  float energy=0.75*abs(base.x);
  vec2 turbulence=texture2D(noiseMap,world.zy*vec2(0.73,0.41)+a.rg*0.16-time*0.09).rg-0.5;
  vec3 eddy=vec3(turbulence.x,turbulence.y,c.g-0.5);
  vec3 N=normalize(base+vec3(ripples.x,0.071*(b.g-c.g),ripples.y)+eddy*energy*0.51);
  vec3 R=reflect(-V,N);
  float facing=clamp(dot(N,V),0.,1.);
  vec2 shift=(mat3(viewMatrix)*(N-vec3(0.,1.,0.))).xy;
  float thick=bed;
  #ifndef OFFSHORE
    float optical=texture2D(thicknessMap,uv).r;
    float boundary=max(smoothstep(2.35,3.18,abs(world.z)),smoothstep(4.25,6.95,world.x));
    float column=mix(4.1,1.15,smoothstep(-0.1,1.15,world.y));
    thick=min(bed,mix(0.16+optical,column,boundary));
    thick=mix(thick,min(bed,7.),smoothstep(5.,7.2,extent));
  #endif
  vec2 through=uv-shift*0.087*min(thick,1.2);
  float under=linearDepth(texture2D(bedDepth,through).x)-z;
  if(under<0.01||any(greaterThan(abs(through-0.5),vec2(0.50)))) through=uv;
  vec3 bedColor=texture2D(bottomMap,through).rgb;
  bedColor=mix(bedColor,vec3(0.02,0.16,0.23),smoothstep(5.,15.,bed));
  vec2 sand=p-V.xz*min(4.,thick)*0.72;
  vec2 warp=texture2D(noiseMap,sand*0.12+time*0.014).rg*0.038;
  float rays=texture2D(noiseMap,sand*0.111+warp+time*0.012).b;
  rays=min(rays,texture2D(noiseMap,sand.yx*0.095-warp+time*0.009).b);
  bedColor*=1.+2.5*rays*smoothstep(0.03,0.45,thick)*(1.-smoothstep(2.,6.,bed));

  float light=clamp(dot(N,sunDir),0.,1.);
  float shade=smoothstep(-0.98,0.15,dot(N,sunDir));
  vec3 tint=mix(vec3(0.006,0.409,0.34),vec3(0.003,0.081,0.134),smoothstep(0.3,5.4,thick));
  tint*=0.29+0.19*shade+0.74*light;
  tint*=0.78+0.49*a.r+0.28*(b.r-0.48);
  float forward=pow(max(0.,dot(-V,sunDir)),4.);
  tint+=vec3(0.01,0.27,0.19)*forward*smoothstep(0.1,1.6,world.y)*exp(-0.45*thick);
  vec3 transmission=exp(-vec3(2.28,1.17,1.02)*max(thick,0.));
  vec3 color=mix(tint,bedColor,transmission);

  vec2 reflectUV=vec2(1.-uv.x,uv.y)+vec2(-1.,1.)*shift*0.184;
  vec4 objects=texture2D(mirrorMap,reflectUV);
  vec3 env=mix(daylight(R)*vec3(0.7,0.84,0.95),objects.rgb,objects.a);
  if(R.y<0.) env=mix(env,vec3(0.015,0.22,0.22),smoothstep(0.,0.35,-R.y));
  float fresnel=0.032+0.78*pow(1.-facing,4.2);
  color=mix(color,env,fresnel);
  float sparkle=clamp(dot(R,sunDir),0.,1.);
  color+=vec3(1.,0.88,0.64)*(6.8*pow(sparkle,1620.)+0.14*pow(sparkle,58.));
  color=mix(color,haze,1.-exp(-0.005*max(0.,z-15.)));
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}
