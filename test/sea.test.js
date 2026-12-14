import assert from 'node:assert/strict'
import test from 'node:test'
import { Object3D } from 'three'
import { Physics, shapes } from '../src/physics.js'
import { Sea, NX, NZ } from '../src/sea.js'

test('a flat sea stays still at zero wind', () => {
  const sea = new Sea()
  sea.reset(0)
  assert.ok(sea.level.every((y, i) => Math.abs(y - Math.max(sea.bed[i], 0)) < 1e-6))
  assert.ok(sea.qx.every(q => q === 0))
})

test('a pulse travels outwards and cannot penetrate a solid wall', () => {
  const sea = new Sea()
  sea.bed.fill(-1)
  for (let j = 0; j < NZ; j++) sea.bed[j * NX + 100] = 2
  sea.reset(0)
  sea.impact(6, 0, 0.95, 12)
  let peak = 0

  for (let i = 0; i < 85; i++) {
    sea.step(0)
    peak = Math.max(peak, sea.sample(3, 0))
  }

  assert.ok(peak > 0.05)
  assert.equal(sea.sample(10, 0), 0)
  assert.ok(sea.level.every((y, i) => y >= sea.bed[i]))
})

test('wind raises waves and the surf floods dry sand', () => {
  const sea = new Sea()
  sea.reset(16)
  let wet = 0

  for (let i = 0; i < 210; i++) {
    sea.step(16)
    if (i % 10 === 0) {
      for (let j = 0; j < sea.level.length; j++) {
        if (sea.base[j] > 0.05 && sea.level[j] > sea.base[j] + 0.03) wet++
      }
    }
  }

  assert.ok(wet > 0)
  assert.ok(sea.level.every((y, i) => y >= sea.bed[i] && y < 4))
  assert.ok(sea.qx.some(q => q < -0.5))
})

test('all four shapes impact once and reset removes their footprints', () => {
  const sea = new Sea()
  const impacts = []
  const physics = new Physics(sea, (...args) => impacts.push(args))
  physics.reset(0)

  Object.keys(shapes).forEach((kind, i) => {
    physics.drop(new Object3D(), kind, 1.6, 6, i * 6 - 9, 8)
  })

  for (let i = 0; i < 220; i++) {
    physics.step()
    sea.step(0)
  }

  assert.equal(impacts.length, 4)
  assert.ok(impacts.every(([, , , , speed]) => speed > 8 && speed < 14))
  assert.ok(sea.bed.some((y, i) => y > sea.base[i] + 0.3))
  assert.ok(sea.level.every((y, i) => y >= sea.bed[i] && y < 4))
  physics.reset(0)
  assert.equal(physics.bodies.length, 0)
  assert.deepEqual(sea.bed, sea.base)
})

test('open coast produces breaking waves and leaves wet gravel after backwash', () => {
  const sea = new Sea(true)
  sea.reset(8)
  const middle = NX * Math.floor(NZ / 2)
  let crest = 0
  let receded = false
  const front = []

  for (let step = 0; step < 300; step++) {
    sea.step(8)
    const start = sea.level.subarray(middle, middle + NX).findIndex((h, i) => h > sea.base[middle + i] + 0.01)
    front.push(start)

    for (let j = middle; j < middle + 85; j++) {
      crest = Math.max(crest, sea.foam[j])
      if (sea.base[j] > 0 && sea.level[j] - sea.base[j] < 0.003 && sea.wet[j] > 0.5) receded = true
    }
  }

  assert.ok(Math.max(...front) - Math.min(...front) >= 6)
  assert.ok(receded)
  assert.ok(crest > 0.4)
  assert.ok(sea.level.every((y, i) => y >= sea.bed[i] && y < 2))
  sea.reset(0)
  assert.ok(sea.foam.every(v => v === 0))
  assert.ok(sea.wet.every((v, i) => sea.base[i] < 0 || v === 0))
})

test('a ball can strike still water on the open coast', () => {
  const sea = new Sea(true)
  const impacts = []
  const physics = new Physics(sea, (...args) => impacts.push(args))
  physics.reset(0)
  physics.drop(new Object3D(), 'ball', 1.6, 4.3, -1.18, 8)
  let peak = 0

  for (let step = 0; step < 155; step++) {
    physics.step()
    sea.step(0)
    peak = Math.max(peak, sea.sample(6.9, -1.18))
  }

  assert.equal(impacts.length, 1)
  assert.ok(peak > 0.03)
  assert.ok(sea.bed.some((v, i) => v > sea.base[i] + 0.3))
})

test('a plunging crest overhangs the trough before landing and kicking up spray', () => {
  const sea = new Sea(true)
  sea.reset(8)
  const front = sea.breakers.fronts[Math.floor(NZ / 2)]
  let curled = false, struck = false

  for (let i = 0; i < 285; i++) {
    sea.step(8)
    if (i < 90 || !front.active) continue

    if (!front.landed && front.reach > 0.4 && front.lip < front.top + front.rise - 0.04 && front.lip > front.trough) {
      curled = true
    }

    if (curled && front.landed && front.spray > 0.6) {
      struck = true
      assert.ok(front.hitX < front.x)
      break
    }
  }

  assert.ok(curled)
  assert.ok(struck)
  sea.reset(0)
  assert.ok(sea.breakers.fronts.every(f => !f.active && !f.spray))
})
