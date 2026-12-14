uniform sampler2D stateMap;
uniform vec2 origin;
uniform vec2 grid;
uniform float cell;
varying vec3 world;
varying vec2 st;

void main() {
  st = ((position.xz - origin) / cell + 0.5) / grid;
  world = vec3(position.x, texture2D(stateMap, st).r, position.z);
  #ifdef OPEN_COAST
    world.y *= 1. - smoothstep(22., 30., position.x);
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
}
