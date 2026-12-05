// The SDF expression tree: distances of every primitive, what the operators
// and transforms do to them, which material wins, and the three analyses the
// bake relies on (bounds, content hash, thin-feature report).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  box, capsule, containsCustom, custom, cylinder, displace, distanceAt, halfSpace, hashTree, intersect, materialAt, mirror, paint,
  repeat, rotateX, rotateY, rotateZ, scale, smoothUnion, sphere, subtract, thinFeatures, translate, union,
} from '../src/bake/sdf.js'
import { createRng } from '../src/bake/random.js'

const near = (actual, expected, message) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? 'distance'}: got ${actual}, expected ${expected}`)

test('sphere: distance to the centre minus the radius', () => {
  const s = sphere(2)
  near(distanceAt(s, 0, 0, 0), -2)
  near(distanceAt(s, 2, 0, 0), 0)
  near(distanceAt(s, 0, 5, 0), 3)
  near(distanceAt(s, 3, 4, 0), 3)
})

test('box: exact outside faces, edges and corners, and negative inside', () => {
  const b = box([2, 4, 6]) // reaches 1, 2, 3 from the centre
  near(distanceAt(b, 0, 0, 0), -1, 'centre is 1 from the nearest face')
  near(distanceAt(b, 1, 0, 0), 0, 'on a face')
  near(distanceAt(b, 3, 0, 0), 2, 'straight out from a face')
  near(distanceAt(b, 4, 6, 0), 5, 'out from an edge: 3 and 4 past it')
  near(distanceAt(b, 2, 4, 5), 3, 'out from a corner: 1, 2 and 2 past it')
  near(distanceAt(b, 0, 1.5, 0), -0.5, 'inside, nearest face is the top')
})

test('cylinder: upright, exact at the side, the caps and the rim', () => {
  const c = cylinder(1, 4) // radius 1, from y = -2 to y = 2
  near(distanceAt(c, 0, 0, 0), -1)
  near(distanceAt(c, 3, 0, 0), 2, 'out from the side')
  near(distanceAt(c, 0, 5, 0), 3, 'above the cap')
  near(distanceAt(c, 4, 6, 0), 5, 'out from the rim: 3 and 4 past it')
  near(distanceAt(c, 0, 0, 0.75), -0.25)
})

test('capsule: distance to a segment minus the radius', () => {
  const c = capsule([0, 0, 0], [0, 4, 0], 0.5)
  near(distanceAt(c, 2, 2, 0), 1.5, 'beside the middle')
  near(distanceAt(c, 0, 6, 0), 1.5, 'beyond the end')
  near(distanceAt(c, 0, 1, 0), -0.5, 'on the axis')
  near(distanceAt(capsule([1, 1, 1], [1, 1, 1], 0.5), 1, 3, 1), 1.5, 'a zero-length capsule is a sphere')
})

test('halfSpace: solid where dot(normal, point) <= offset; the normal need not be unit length', () => {
  const below2 = halfSpace([0, 5, 0], 10) // y <= 2
  near(distanceAt(below2, 7, 2, -3), 0)
  near(distanceAt(below2, 0, 5, 0), 3)
  near(distanceAt(below2, 0, -1, 0), -3)
  assert.equal(below2.bounds.max[1], 2, 'an axis-aligned plane gives one exact bound')
  assert.equal(below2.bounds.min[1], -Infinity)
  assert.equal(halfSpace([0, -1, 0], 0).bounds.min[1], 0, 'and so does one facing the other way')
})

test('custom: calls the function with the point and the params', () => {
  const c = custom((x, y, z, { r }) => Math.hypot(x, y, z) - r, { min: [-3, -3, -3], max: [3, 3, 3] }, 'moss', { r: 3 })
  near(distanceAt(c, 0, 4, 0), 1)
  assert.equal(materialAt(c, 0, 4, 0), 'moss')
})

test('containsCustom finds a custom node wherever it sits in the tree', () => {
  const c = custom(() => 1, { min: [-1, -1, -1], max: [1, 1, 1] })
  assert.equal(containsCustom(c), true)
  assert.equal(containsCustom(union(sphere(1), translate([1, 0, 0], paint('moss', c)))), true, 'under a union and two wrappers')
  assert.equal(containsCustom(subtract(c, sphere(1))), true, 'as the base of a subtract')
  assert.equal(containsCustom(subtract(sphere(1), box([1, 1, 1]), c)), true, 'as a cutter')
  assert.equal(containsCustom(repeat('x', 4, 3, smoothUnion(0.1, sphere(1), c))), true, 'under a repeat and a smooth union')
  assert.equal(containsCustom(sphere(1)), false)
  assert.equal(containsCustom(subtract(union(sphere(1), box([1, 1, 1])), translate([0, 1, 0], halfSpace([0, 1, 0], 0)))), false)
})

test('union, intersect and subtract are min, max and max-with-negation', () => {
  const a = sphere(1)
  const b = translate([1.5, 0, 0], sphere(1))
  near(distanceAt(union(a, b), 0.75, 0, 0), -0.25, 'union: inside both')
  near(distanceAt(union(a, b), -2, 0, 0), 1, 'union: nearest is a')
  near(distanceAt(intersect(a, b), 0, 0, 0), 0.5, 'intersect: inside a, 0.5 outside b')
  near(distanceAt(intersect(a, b), 0.75, 0, 0), -0.25, 'intersect: in the lens')
  near(distanceAt(subtract(a, b), 0.75, 0, 0), 0.25, 'subtract: the lens is removed')
  near(distanceAt(subtract(a, b), -0.5, 0, 0), -0.5, 'subtract: the far side of a is untouched')
})

test('smoothUnion equals union away from the junction and dips below it at the junction', () => {
  const a = sphere(1)
  const b = translate([3, 0, 0], sphere(1))
  const hard = union(a, b)
  const soft = smoothUnion(0.5, a, b)
  near(distanceAt(soft, -2, 0, 0), distanceAt(hard, -2, 0, 0), 'far from b')
  // Half-way between the spheres both are 0.5 away; the blend takes off radius / 4.
  near(distanceAt(soft, 1.5, 0, 0), 0.5 - 0.5 / 4, 'equidistant')
})

test('transforms move, turn and resize the shape', () => {
  near(distanceAt(translate([5, 0, 0], sphere(1)), 5, 0, 0), -1)
  near(distanceAt(scale(3, sphere(1)), 5, 0, 0), 2, 'scale 3 turns radius 1 into 3 and keeps distances true')

  // A bar along +Z, turned a quarter turn about each axis.
  const bar = translate([0, 0, 2], box([0.2, 0.2, 4]))
  const tip = (tree, x, y, z) => assert.ok(distanceAt(tree, x, y, z) < 0, `expected the bar to reach (${x}, ${y}, ${z})`)
  tip(bar, 0, 0, 3.9)
  tip(rotateY(Math.PI / 2, bar), 3.9, 0, 0) // +Z toward +X, the same sense as player yaw
  tip(rotateX(Math.PI / 2, bar), 0, -3.9, 0) // +Y toward +Z, so +Z goes to -Y
  tip(rotateZ(Math.PI / 2, translate([2, 0, 0], box([4, 0.2, 0.2]))), 0, 3.9, 0) // +X toward +Y
})

test('mirror reflects the positive side; repeat makes evenly spaced copies', () => {
  const m = mirror('x', translate([2, 0, 0], sphere(1)))
  near(distanceAt(m, 2, 0, 0), -1)
  near(distanceAt(m, -2, 0, 0), -1)
  assert.deepEqual([m.bounds.min[0], m.bounds.max[0]], [-3, 3])

  const r = repeat('z', 3, 4, sphere(1)) // centres at z = 0, 3, 6, 9
  for (const z of [0, 3, 6, 9]) near(distanceAt(r, 0, 0, z), -1, `copy at z = ${z}`)
  near(distanceAt(r, 0, 0, 12), 2, 'there is no fifth copy')
  near(distanceAt(r, 0, 0, -3), 2, 'and none before the first')
  assert.deepEqual([r.bounds.min[2], r.bounds.max[2]], [-1, 10])
})

test('displace moves the surface by at most its amplitude', () => {
  const rough = displace({ amplitude: 0.2, wavelength: 0.5, seed: 4 }, sphere(2))
  let moved = false
  for (let i = 0; i < 200; i++) {
    const angle = i * 0.37
    const [x, y, z] = [2 * Math.cos(angle), Math.sin(i), 2 * Math.sin(angle)]
    const shift = distanceAt(rough, x, y, z) - distanceAt(sphere(2), x, y, z)
    assert.ok(Math.abs(shift) <= 0.2)
    if (Math.abs(shift) > 0.01) moved = true
  }
  assert.ok(moved, 'the noise does something')
})

test('materials: nearest child in a union, the cut shape in a subtract, the bounding child in an intersect', () => {
  const stone = sphere(1, 'stone')
  const moss = translate([3, 0, 0], sphere(1, 'moss'))
  assert.equal(materialAt(sphere(1), 0, 0, 0), 'concrete', 'the default material')
  assert.equal(materialAt(union(stone, moss), 0.9, 0, 0), 'stone')
  assert.equal(materialAt(union(stone, moss), 2.1, 0, 0), 'moss')
  assert.equal(materialAt(smoothUnion(0.5, stone, moss), 2.1, 0, 0), 'moss')
  assert.equal(materialAt(subtract(stone, translate([1, 0, 0], sphere(0.5, 'rust'))), 0.5, 0, 0), 'stone')
  assert.equal(materialAt(intersect(sphere(2, 'stone'), halfSpace([0, 1, 0], 0, 'soil')), 0, 0, 0), 'soil')
  assert.equal(materialAt(intersect(sphere(2, 'stone'), halfSpace([0, 1, 0], 0, 'soil')), 0, -2, 0), 'stone')
  assert.equal(materialAt(paint('rust', union(stone, moss)), 2.1, 0, 0), 'rust', 'paint overrides everything inside')
  assert.equal(materialAt(translate([0, 5, 0], rotateY(1, scale(2, moss))), 0, 5, 0), 'moss', 'transforms pass it through')
})

test('materials: equally near children do not flicker; the first one listed wins', () => {
  // Two overlapping slabs that share their bottom face (y = 0). Just above it
  // both are 0.1 deep on paper, and differ only by rounding in practice.
  const a = translate([0, 2, 0], box([6, 4, 5], 'concrete'))
  const b = translate([0, 0.25, 0], box([6.5, 0.5, 5.5], 'concrete.dark'))
  assert.notEqual(distanceAt(a, 0, 0.1, 0.3), distanceAt(b, 0, 0.1, 0.3), 'the two distances really do differ by rounding')
  for (let i = 0; i < 50; i++) {
    const x = -2.5 + i * 0.1
    assert.equal(materialAt(union(a, b), x, 0.1, 0.3), 'concrete')
    assert.equal(materialAt(union(b, a), x, 0.1, 0.3), 'concrete.dark')
  }
})

test('pruning by bounding box never changes a union, a smooth union or a subtraction', () => {
  // The same shapes with and without bounds that allow pruning: a custom()
  // node whose bounds cover the whole test region can never be skipped.
  const everywhere = { min: [-100, -100, -100], max: [100, 100, 100] }
  const rng = createRng(11)
  const parts = []
  const unprunable = []
  for (let i = 0; i < 12; i++) {
    const part = translate([rng.range(-6, 6), rng.range(-2, 2), rng.range(-6, 6)], sphere(rng.range(0.3, 1.5)))
    parts.push(part)
    unprunable.push(custom((x, y, z, { part }) => distanceAt(part, x, y, z), everywhere, 'concrete', { part }))
  }
  const pairs = [
    [union(...parts), union(...unprunable)],
    [smoothUnion(0.8, ...parts), smoothUnion(0.8, ...unprunable)],
    [subtract(box([10, 3, 10]), ...parts), subtract(box([10, 3, 10]), ...unprunable)],
  ]
  for (const [pruned, plain] of pairs) {
    for (let i = 0; i < 2000; i++) {
      const [x, y, z] = [rng.range(-9, 9), rng.range(-4, 4), rng.range(-9, 9)]
      assert.equal(distanceAt(pruned, x, y, z), distanceAt(plain, x, y, z), `${pruned.kind} at (${x}, ${y}, ${z})`)
    }
  }
})

test('bounds contain the whole surface, for every kind of node', () => {
  const trees = {
    sphere: sphere(1.3),
    box: box([1, 2, 3]),
    cylinder: cylinder(0.7, 2.5),
    capsule: capsule([-1, 0, 0.5], [2, 1.5, -1], 0.4),
    translate: translate([2, -1, 0.5], box([1, 1, 1])),
    rotateY: rotateY(0.7, translate([2, 0, 0], box([3, 1, 0.5]))),
    rotateX: rotateX(-1.1, cylinder(0.5, 4)),
    rotateZ: rotateZ(2.5, translate([0, 1, 0], box([0.5, 3, 1]))),
    scale: scale(2.5, translate([0.5, 0, 0], sphere(0.6))),
    union: union(sphere(1), translate([2, 1, 0], box([1, 1, 1]))),
    smoothUnion: smoothUnion(1.2, sphere(1), translate([1.2, 0, 0], sphere(1)), translate([0.6, 1, 0], sphere(1))),
    subtract: subtract(box([3, 3, 3]), sphere(1.8)),
    intersect: intersect(sphere(2), halfSpace([1, 1, 0], 0.5), box([5, 2, 5])),
    displace: displace({ amplitude: 0.3, wavelength: 0.6, seed: 2 }, sphere(1.5)),
    mirror: mirror('x', translate([1.5, 0, 0.3], rotateY(0.4, box([2, 1, 0.5])))),
    repeat: translate([-3, 0, 0], repeat('x', 1.5, 5, sphere(0.6))),
    paint: paint('rust', capsule([0, 0, 0], [0, 2, 0], 0.3)),
  }
  const rng = createRng(3)
  for (const [name, tree] of Object.entries(trees)) {
    const { min, max } = tree.bounds
    assert.ok([...min, ...max].every(Number.isFinite), `${name}: bounds are finite`)
    let inside = 0
    for (let i = 0; i < 4000; i++) {
      // Sample a region a metre larger than the bounds on every side.
      const p = [0, 1, 2].map((axis) => rng.range(min[axis] - 1, max[axis] + 1))
      if (distanceAt(tree, ...p) >= 0) continue
      inside++
      for (let axis = 0; axis < 3; axis++) {
        assert.ok(p[axis] >= min[axis] && p[axis] <= max[axis], `${name}: an inside point lies outside the bounds: ${p}`)
      }
    }
    assert.ok(inside > 20, `${name}: the sampling found the shape (${inside} inside points)`)
  }
})

test('bounds are tight for the simple cases', () => {
  assert.deepEqual(box([2, 4, 6]).bounds, { min: [-1, -2, -3], max: [1, 2, 3] })
  assert.deepEqual(translate([1, 1, 1], sphere(1)).bounds, { min: [0, 0, 0], max: [2, 2, 2] })
  assert.deepEqual(subtract(box([2, 2, 2]), sphere(5)).bounds, box([2, 2, 2]).bounds, 'cutting never grows a shape')
  assert.deepEqual(intersect(box([4, 4, 4]), halfSpace([0, 1, 0], 1)).bounds, { min: [-2, -2, -2], max: [2, 1, 2] })
})

test('hashTree: equal trees hash equal, any change hashes different', () => {
  const build = (radius = 0.5, material = 'moss', fn = (x, y, z) => y) =>
    subtract(
      union(box([1, 2, 3]), translate([0, 1, 0], sphere(radius, material))),
      custom(fn, { min: [-1, -1, -1], max: [1, 0, 1] })
    )
  const hash = hashTree(build())
  assert.match(hash, /^[0-9a-f]{64}$/)
  assert.equal(hashTree(build()), hash, 'two separately built but equal trees')
  assert.notEqual(hashTree(build(0.5000001)), hash, 'a number changed')
  assert.notEqual(hashTree(build(0.5, 'leaf')), hash, 'a material changed')
  assert.notEqual(hashTree(build(0.5, 'moss', (x, y, z) => y - 0.1)), hash, 'a custom function changed')
  assert.notEqual(hashTree(union(sphere(1), box([1, 1, 1]))), hashTree(union(box([1, 1, 1]), sphere(1))), 'order changed')
  assert.notEqual(
    hashTree(custom((x, y, z, p) => y - p.h, { min: [0, 0, 0], max: [1, 1, 1] }, 'soil', { h: 1 })),
    hashTree(custom((x, y, z, p) => y - p.h, { min: [0, 0, 0], max: [1, 1, 1] }, 'soil', { h: 2 })),
    'custom params changed'
  )
})

test('thinFeatures reports primitives under two cells thick, after scaling, and marks cut-outs', () => {
  const tree = subtract(
    union(
      box([4, 3, 4]), // thick
      translate([0, 2, 0], cylinder(0.05, 3, 'metal')), // a 10 cm pole
      translate([1, 2, 0], cylinder(0.05, 3, 'metal')), // and another just like it
      scale(0.1, sphere(1, 'moss')) // radius 1 scaled to 10 cm: 0.2 m thick
    ),
    translate([0, 0, 2], box([0.1, 1, 1])) // a slit
  )
  const at25cm = thinFeatures(tree, 0.25)
  assert.deepEqual(
    at25cm.map(({ kind, material, count, cut }) => ({ kind, material, count, cut })),
    [
      { kind: 'cylinder', material: 'metal', count: 2, cut: false },
      { kind: 'sphere', material: 'moss', count: 1, cut: false },
      { kind: 'box', material: 'concrete', count: 1, cut: true },
    ]
  )
  near(at25cm[0].thickness, 0.1, 'thickness')
  near(at25cm[1].thickness, 0.2, 'thickness after scale')
  assert.deepEqual(thinFeatures(tree, 0.05), [], 'at 5 cm cells everything is at least two cells thick')
  assert.deepEqual(thinFeatures(box([0.5, 3, 3]), 0.25), [], 'exactly two cells is enough')
})

test('constructors refuse nonsense with a message that names the problem', () => {
  assert.throws(() => sphere(-1), /sphere radius must be a positive number/)
  assert.throws(() => box([1, 2]), /box size must be an array \[x, y, z\]/)
  assert.throws(() => box([1, 0, 1]), /box size must be a positive number/)
  assert.throws(() => translate([0, 0, 0]), /not an SDF node/)
  assert.throws(() => union(), /union needs at least one child/)
  assert.throws(() => union(sphere(1), 'moss'), /not an SDF node/)
  assert.throws(() => scale(0, sphere(1)), /scale factor must be a positive number/)
  assert.throws(() => rotateY('90', sphere(1)), /rotateY angle must be a number/)
  assert.throws(() => mirror('w', sphere(1)), /axis must be 'x', 'y' or 'z'/)
  assert.throws(() => mirror('x', translate([-5, 0, 0], sphere(1))), /nothing there/)
  assert.throws(() => repeat('x', 1, 3, sphere(1)), /narrower than the spacing/)
  assert.throws(() => repeat('x', 3, 2.5, sphere(1)), /whole number/)
  assert.throws(() => custom((x) => x), /custom needs bounds/)
  assert.throws(() => distanceAt({ kind: 'teapot' }, 0, 0, 0), /not an SDF node/)
})

test('nodes are immutable, so a tree cannot change after its bounds and hash were taken', () => {
  const s = sphere(1)
  assert.throws(() => {
    s.radius = 5
  }, TypeError)
})
