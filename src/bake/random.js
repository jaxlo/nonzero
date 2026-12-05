// Seeded randomness for asset code: a small PRNG and a hash-based noise.
//
// Assets are baked once and cached by a hash of what they describe
// (design.md D8). That only works if an asset is a pure function of its
// parameters and its seed: the same inputs must give the same shape on every
// run and on every machine. So asset code must never call Math.random or read
// the clock; it gets its variation from here instead.
//
// Everything below is integer arithmetic (Math.imul, shifts, xor) followed by
// one division. JavaScript engines must agree bit for bit on those, which is
// not true of Math.sin and friends, so the classic `fract(sin(x) * 43758.5)`
// shader hash is deliberately not used.

/**
 * A pseudo-random number generator with 32 bits of state ("mulberry32").
 * Tiny, fast and good enough for placing branches and choosing colours; it is
 * not for cryptography.
 *
 *   const rng = createRng(7)
 *   rng.next()            // a float in [0, 1)
 *   rng.range(2, 5)       // a float in [2, 5)
 *   rng.pick(['a', 'b'])  // one element
 */
export function createRng(seed) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    pick: (list) => list[Math.floor(next() * list.length)],
  }
}

/**
 * Hash an integer lattice point and a seed to a float in [0, 1). The same
 * inputs always give the same output; neighbouring inputs give unrelated
 * outputs. The multipliers are large odd constants that spread the bits of
 * each coordinate before they are mixed.
 */
export function hash3(ix, iy, iz, seed = 0) {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(iz, 0x9e3779b1) ^ Math.imul(seed, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

/**
 * Smooth "value noise" in [-1, 1]: a random value at every integer lattice
 * point, blended smoothly in between. One unit of input is one bump, so
 * callers divide a position by the bump size they want.
 *
 * This is the simplest noise there is (no gradients, no octaves). It is used
 * to roughen surfaces, where its slightly blocky character does not show.
 */
export function valueNoise(x, y, z, seed = 0) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  // Smoothstep the fractional part so the blend has no crease at lattice planes.
  const fx = smooth(x - ix)
  const fy = smooth(y - iy)
  const fz = smooth(z - iz)
  const lerp = (a, b, t) => a + (b - a) * t
  const corner = (dx, dy, dz) => hash3(ix + dx, iy + dy, iz + dz, seed)
  const bottom = lerp(lerp(corner(0, 0, 0), corner(1, 0, 0), fx), lerp(corner(0, 1, 0), corner(1, 1, 0), fx), fy)
  const top = lerp(lerp(corner(0, 0, 1), corner(1, 0, 1), fx), lerp(corner(0, 1, 1), corner(1, 1, 1), fx), fy)
  return lerp(bottom, top, fz) * 2 - 1
}

function smooth(t) {
  return t * t * (3 - 2 * t)
}
