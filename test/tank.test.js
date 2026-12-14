import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Vec3 } from 'cannon-es'
import { Tank, floor, length, width, reefs } from '../src/tank.js'

const module = new WebAssembly.Module(readFileSync(new URL('../src/fluid.wasm', import.meta.url)))

function stillTank() {
  const tank = new Tank(new WebAssembly.Instance(module).exports, 0)
  for (let i = 0; i < 90; i++) tank.step(0)
  return tank
}

function checkBounds(tank) {
  const p = tank.positions
  assert.ok(tank.velocities.every(Number.isFinite))

  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2]
    assert.ok(Math.abs(x) < length && Math.abs(z) < width && y >= floor(x))
    for (const [cx, cy, cz, w, h, d] of reefs) {
      assert.ok(Math.abs(x - cx) >= w / 2 || Math.abs(z - cz) >= d / 2 || y >= cy + h / 2)
    }
  }
}

test('a single stroke creates an overhang, then the lip plunges and runs uphill', () => {
  const tank = stillTank()
  const count = tank.count
  assert.ok(tank.wave())
  assert.ok(!tank.wave())
  for (let i = 0; i < 70; i++) tank.step(0)
  checkBounds(tank)

  // Inspect a vertical slice through the advancing crest, independently
  // of surface reconstruction. There must be water both above and below air.
  const p = tank.positions, lip = []
  let lower = 0, gap = 0

  for (let i = 0; i < p.length; i += 3) {
    if (p[i] < 0.65 || p[i] > 1.7 || Math.abs(p[i + 2]) > 1.2) continue
    if (p[i + 1] > 1.15) lip.push(i)
    else if (p[i + 1] > 0.58) gap++
    else if (p[i + 1] < 0) lower++
  }

  assert.ok(lip.length > 8 && lower > 80 && gap < 4)
  for (let i = 0; i < 35; i++) tank.step(0)
  assert.ok(lip.filter(i => tank.positions[i + 1] < 0.8).length > lip.length / 2)
  for (let i = 0; i < 40; i++) tank.step(0)
  assert.ok(tank.positions.some((x, i) => i % 3 === 0 && x < -4))
  assert.equal(tank.positions.length, 3 * count)
  checkBounds(tank)
})

test('a falling cube exchanges momentum with water and displaces particles outside its faces', () => {
  const tank = stillTank()
  let hit = 0
  tank.onImpact = speed => { hit = speed }
  const cube = tank.drop('cube', 1.6, 2, 0, 8)
  for (let i = 0; i < 92; i++) tank.step(0)
  assert.ok(hit > 8)
  assert.ok(cube.velocity.y > -4)
  const p = tank.positions, local = new Vec3()
  let spray = 0

  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] > 0.5) spray++
    local.set(p[i], p[i + 1], p[i + 2])
    cube.pointToLocalFrame(local, local)
    assert.ok(Math.max(Math.abs(local.x), Math.abs(local.y), Math.abs(local.z)) >= 0.8)
  }

  assert.ok(spray > 5)
  checkBounds(tank)
})

test('a reset reuses the wasm instance without retaining walls or moving solids', () => {
  const tank = stillTank()
  for (const shape of ['ball', 'slab', 'cube', 'cylinder']) {
    tank.drop(shape, 1.4, 3, 0, 5)
    tank.step(10)
  }
  const clean = new Tank(tank.wasm, 0)
  assert.equal(clean.bodies.length, 0)
  assert.ok(clean.velocities.every(v => v === 0))
  clean.step(0)
  checkBounds(clean)
})
