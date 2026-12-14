import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Scene } from 'three'
import { Tank } from '../src/tank.js'
import { extendField, whitewater } from '../src/whitewater.js'

test('visual foam, spray and wet sand leave the Salva wave and falling body unchanged', () => {
  const wasm = new WebAssembly.Module(readFileSync(new URL('../src/fluid.wasm', import.meta.url)))
  const lab = new Tank(new WebAssembly.Instance(wasm).exports, 15)
  const coast = new Tank(new WebAssembly.Instance(wasm).exports, 15)
  const scene = new Scene()
  const fx = whitewater(scene)
  fx.reset(coast)
  lab.drop('cube', 1.6, 1.55, 0, 8)
  coast.drop('cube', 1.6, 1.55, 0, 8)

  for (let i = 0; i < 144; i++) {
    lab.step(15)
    coast.step(15)
    fx.step(coast)
    if (i % 2 === 0) fx.update()
    if (i === 66 || i === 94 || i === 143) {
      assert.deepEqual(coast.positions, lab.positions)
      assert.deepEqual(coast.velocities, lab.velocities)
      assert.deepEqual(coast.bodies[0].body.position, lab.bodies[0].body.position)
    }
  }

  assert.ok(fx.foam.some(value => value > 0.25))
  assert.ok(fx.trail.image.data.some(value => value > 0))
  assert.ok(scene.children[0].geometry.attributes.life.array.some(value => value > 0))
  fx.reset(coast)
  assert.ok(fx.foam.every(value => !value))
  assert.ok(fx.trail.image.data.every(value => !value))
})

test('the render extension joins the sea at mean level without touching the central wave', () => {
  const size = 64
  const field = new Float32Array(size ** 3), palette = new Float32Array(3 * size ** 3)
  const index = (x, y, z) => x + size * (y + size * z)
  const surface = { size, field, palette, isolation: 1.28, position: { y: 5 } }
  const middle = index(33, 19, 28)
  field[middle] = 3
  palette[3 * middle] = 0.5

  extendField(surface, 0.25, 5.5)
  assert.equal(field[middle], 3)
  assert.equal(palette[3 * middle], 0.5)
  assert.ok(field.every(Number.isFinite))

  for (const [x, z] of [[61, 32], [32, 61], [32, 3]]) {
    assert.ok(field[index(x, 11, z)] > surface.isolation)
    assert.ok(Math.abs(field[index(x, 12, z)] - surface.isolation) < 1e-6)
    assert.ok(field[index(x, 13, z)] < surface.isolation)
  }
})
