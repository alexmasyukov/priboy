import * as T from 'three'

let seed = 827
export function rand() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed / 4294967296
}

const smooth = x => x * x * (3 - 2 * x)
const lerp = (a, b, t) => a + t * (b - a)

function octave(n) {
  const grid = Float32Array.from({ length: n * n }, rand)
  const at = (x, y) => grid[(y % n) * n + x % n]

  return (u, v) => {
    const x = Math.floor(u * n), y = Math.floor(v * n)
    const k = smooth(u * n - x)

    return lerp(
      lerp(at(x, y), at(x + 1, y), k),
      lerp(at(x, y + 1), at(x + 1, y + 1), k),
      smooth(v * n - y)
    )
  }
}

function cells(n) {
  const points = Float32Array.from({ length: n * n * 2 }, rand)

  return (u, v) => {
    const x = u * n, y = v * n
    let a = 4, b = 4

    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
      for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
        const k = 2 * (((i + n) % n) + ((j + n) % n) * n)
        const d = (i + points[k] - x) ** 2 + (j + points[k + 1] - y) ** 2

        if (d < a) {
          b = a
          a = d
        } else if (d < b) b = d
      }
    }

    return Math.exp(-14 * (Math.sqrt(b) - Math.sqrt(a)))
  }
}

function texture(data, n) {
  const map = new T.DataTexture(data, n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

export function makeNoise() {
  const n = 512
  const data = new Uint8Array(n * n * 4)
  const layers = [8, 16, 32, 64, 128, 256].map(octave)
  const voronoi = cells(15)
  const warp = octave(12)

  for (let i = 0; i < n * n; i++) {
    const x = (i % n) / n, y = Math.floor(i / n) / n
    let value = 0
    for (let j = 0; j < layers.length; j++) value += layers[j](x, y) * 0.6 ** j
    data[i * 4] = Math.min(255, value * 107)
    data[i * 4 + 1] = layers[2](y, x) * 255
    data[i * 4 + 2] = voronoi(x + 0.032 * warp(x, y), y + 0.032 * warp(y, x)) * 255
    data[i * 4 + 3] = rand() * 255
  }

  return texture(data, n)
}

export function makeStone() {
  const n = 512, data = new Uint8Array(n * n * 4)
  const cloud = octave(7), grain = octave(65)
  const pits = octave(140)

  for (let i = 0; i < n * n; i++) {
    const x = (i % n) / n, y = Math.floor(i / n) / n
    let v = 138 + 60 * cloud(x, y) + 23 * grain(x, y) + rand() * 64
    if (pits(x, y) < 0.08) v *= 0.43
    data.fill(Math.min(255, v), i * 4, i * 4 + 3)
    data[i * 4 + 3] = 255
  }

  return texture(data, n)
}
