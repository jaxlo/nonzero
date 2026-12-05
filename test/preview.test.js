// The preview sheet is how a model checks geometry it cannot see, so a wrong
// picture is worse than none. These tests read the PNG back and check what
// each of the four views shows: the right side of the mesh, the lighting
// order, the back-face warning colour, the scale figure and the outline.
//
// The pictures were also checked by eye when the rasteriser was written;
// what is asserted here is what must not silently change.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderViews } from '../src/bake/preview.js'
import { decodePNG } from './helpers/png-decode.js'
import { boxMesh, joinMeshes, FACE } from './helpers/box-mesh.js'

const WIDTH = 512
const HEIGHT = 384
const FRONT = 0
const SIDE = 1
const TOP = 2
const QUARTER = 3

// One colour per box face (indexed by FACE), chosen so that no shade of one
// can be mistaken for another or for the sheet's own colours.
const FACE_COLOURS = [
  [240, 240, 0], // +X
  [0, 240, 240], // -X
  [240, 120, 120], // +Y
  [120, 240, 120], // -Y
  [120, 120, 240], // +Z
  [60, 240, 180], // -Z
]
// Two more palette entries for marker boxes placed on the +X and +Z sides.
const ON_PLUS_X = 6
const ON_PLUS_Z = 7
const MARKER_COLOURS = { [ON_PLUS_X]: [240, 60, 180], [ON_PLUS_Z]: [180, 60, 240] }

const paletteRGB = new Uint8Array(768)
FACE_COLOURS.forEach((colour, i) => paletteRGB.set(colour, i * 3))
paletteRGB.set(MARKER_COLOURS[ON_PLUS_X], ON_PLUS_X * 3)
paletteRGB.set(MARKER_COLOURS[ON_PLUS_Z], ON_PLUS_Z * 3)

// Copied from src/bake/preview.js on purpose: they are part of how the sheet
// is read, so changing them should be a decision, not an accident.
const FIGURE = [255, 140, 0]
const BACK_FACE = [255, 0, 255]

const render = (mesh) => decodePNG(renderViews(mesh, { paletteRGB, width: WIDTH, height: HEIGHT }))

/** How bright `pixel` is as a shade of `base` (0..1), or 0 if it is some other colour. */
function shadeOf(pixel, base) {
  const k = Math.max(...pixel) / Math.max(...base)
  if (k > 1) return 0
  // +-2: the renderer truncates to whole bytes, twice on outline pixels.
  return base.every((channel, i) => Math.abs(pixel[i] - channel * k) <= 2) ? k : 0
}

/** The pixels of one view (0..3) that are a shade of `base`: [{ x, y, brightness }]. */
function pixelsOf(image, view, base) {
  const found = []
  const x0 = (view % 2) * (WIDTH / 2)
  const y0 = (view >> 1) * (HEIGHT / 2)
  for (let y = y0; y < y0 + HEIGHT / 2; y++) {
    for (let x = x0; x < x0 + WIDTH / 2; x++) {
      const brightness = shadeOf(image.rgba.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3), base)
      if (brightness > 0.05) found.push({ x, y, brightness })
    }
  }
  return found
}

/** Which box faces a view shows, as a sorted list of FACE indices. */
const facesSeen = (image, view) =>
  FACE_COLOURS.map((colour, face) => (pixelsOf(image, view, colour).length > 20 ? face : -1)).filter((face) => face >= 0)

/** The brightness most pixels of that colour have (the face itself, not its outline). */
function usualBrightness(pixels) {
  const counts = new Map()
  for (const p of pixels) counts.set(p.brightness, (counts.get(p.brightness) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0][0]
}

const extent = (pixels, axis) => Math.max(...pixels.map((p) => p[axis])) - Math.min(...pixels.map((p) => p[axis])) + 1

// A 2 m cube standing on the ground, centred on the origin.
const cube = (options) => boxMesh([-1, 0, -1], [1, 2, 1], options)

test('the sheet is a PNG of the requested size, 1024 x 768 by default', () => {
  assert.deepEqual([render(cube()).width, render(cube()).height], [WIDTH, HEIGHT])
  const byDefault = decodePNG(renderViews(cube(), { paletteRGB }))
  assert.deepEqual([byDefault.width, byDefault.height], [1024, 768])
})

test('each view shows the faces that point at its camera', () => {
  const image = render(cube())
  assert.deepEqual(facesSeen(image, FRONT), [FACE.PLUS_Z])
  assert.deepEqual(facesSeen(image, SIDE), [FACE.PLUS_X])
  assert.deepEqual(facesSeen(image, TOP), [FACE.PLUS_Y])
  assert.deepEqual(facesSeen(image, QUARTER), [FACE.MINUS_X, FACE.PLUS_Y, FACE.MINUS_Z], 'the back 3/4 view shows the two sides no other view does')
})

test('views are not mirrored: +X is right in FRONT and TOP, +Z is left in SIDE and down in TOP', () => {
  // A small marker box beside the cube on +X and another in front of it on
  // +Z, each in its own colour.
  const marker = (min, max, material) => {
    const mesh = boxMesh(min, max)
    return { positions: mesh.positions, materials: mesh.materials.fill(material) }
  }
  const image = render(joinMeshes(cube(), marker([2, 0, -0.2], [2.4, 0.4, 0.2], ON_PLUS_X), marker([-0.2, 0, 2], [0.2, 0.4, 2.4], ON_PLUS_Z)))
  const span = (view, material, axis) => {
    const values = pixelsOf(image, view, MARKER_COLOURS[material] ?? FACE_COLOURS[material]).map((p) => p[axis])
    return { low: Math.min(...values), high: Math.max(...values) }
  }
  assert.ok(span(FRONT, ON_PLUS_X, 'x').low > span(FRONT, FACE.PLUS_Z, 'x').high, 'FRONT: +X is to the right')
  assert.ok(span(SIDE, ON_PLUS_Z, 'x').high < span(SIDE, FACE.PLUS_X, 'x').low, 'SIDE: +Z is to the left')
  assert.ok(span(TOP, ON_PLUS_X, 'x').low > span(TOP, FACE.PLUS_Y, 'x').high, 'TOP: +X is to the right')
  assert.ok(span(TOP, ON_PLUS_Z, 'y').low > span(TOP, FACE.PLUS_Y, 'y').high, 'TOP: +Z is down the page')
  assert.ok(span(QUARTER, ON_PLUS_Z, 'x').low > span(QUARTER, ON_PLUS_X, 'x').high, 'BACK 3/4: seen from the back-left, +Z is right of +X')
})

test('the light makes the top brightest, then the front (+Z), then the side (+X)', () => {
  const image = render(cube())
  const top = usualBrightness(pixelsOf(image, TOP, FACE_COLOURS[FACE.PLUS_Y]))
  const front = usualBrightness(pixelsOf(image, FRONT, FACE_COLOURS[FACE.PLUS_Z]))
  const side = usualBrightness(pixelsOf(image, SIDE, FACE_COLOURS[FACE.PLUS_X]))
  assert.ok(top > front + 0.05 && front > side + 0.05, `top ${top}, front ${front}, side ${side}`)
})

test('an inside-out cube is drawn entirely in the back-face colour', () => {
  const image = render(cube({ insideOut: true }))
  for (const view of [FRONT, SIDE, TOP, QUARTER]) {
    assert.deepEqual(facesSeen(image, view), [], `view ${view} shows a palette colour`)
    assert.ok(pixelsOf(image, view, BACK_FACE).length > 500, `view ${view} shows no back faces`)
  }
})

test('the back-face colour can be chosen, for a mesh that was cut open on purpose', () => {
  const section = [20, 200, 90]
  const image = decodePNG(renderViews(cube({ insideOut: true }), { paletteRGB, width: WIDTH, height: HEIGHT, backFace: section }))
  assert.equal(pixelsOf(image, FRONT, BACK_FACE).length, 0)
  assert.ok(pixelsOf(image, FRONT, section).length > 500)
})

test('a box without its lid shows back faces only where the camera can look inside', () => {
  const image = render(cube({ skipFace: FACE.PLUS_Y }))
  assert.equal(pixelsOf(image, FRONT, BACK_FACE).length, 0)
  assert.equal(pixelsOf(image, SIDE, BACK_FACE).length, 0)
  assert.ok(pixelsOf(image, TOP, BACK_FACE).length > 500)
  assert.ok(pixelsOf(image, QUARTER, BACK_FACE).length > 500)
})

test('the scale figure is in every view, 2 m by 1 m, standing on the same ground as the mesh', () => {
  const image = render(cube())
  for (const view of [FRONT, SIDE, TOP, QUARTER]) {
    assert.ok(pixelsOf(image, view, FIGURE).length > 100, `no figure in view ${view}`)
  }
  const figure = pixelsOf(image, FRONT, FIGURE)
  const face = pixelsOf(image, FRONT, FACE_COLOURS[FACE.PLUS_Z]) // 2 m wide and 2 m tall
  const near = (a, b) => Math.abs(a - b) <= 2 // pixels
  assert.ok(near(extent(figure, 'y'), extent(face, 'y')), 'the figure is as tall as the 2 m cube')
  assert.ok(near(extent(figure, 'x') * 2, extent(face, 'x')), 'the figure is half as wide as the 2 m cube')
  assert.ok(near(Math.max(...figure.map((p) => p.y)), Math.max(...face.map((p) => p.y))), 'both stand on y = 0')
  assert.ok(Math.max(...figure.map((p) => p.x)) < Math.min(...face.map((p) => p.x)), 'the figure stands left of the mesh')
  // From above the capsule is a 1 m circle.
  const fromAbove = pixelsOf(image, TOP, FIGURE)
  assert.ok(near(extent(fromAbove, 'x'), extent(fromAbove, 'y')))
})

test('a part in front of a face of the same colour is outlined', () => {
  // The same material everywhere, so only the outline can tell the parts apart.
  const oneColour = (mesh) => ({ positions: mesh.positions, materials: new Uint8Array(mesh.materials.length).fill(FACE.PLUS_Z) })
  const colour = FACE_COLOURS[FACE.PLUS_Z]
  const dark = (image) => {
    const pixels = pixelsOf(image, FRONT, colour)
    const usual = usualBrightness(pixels)
    // Pixels strictly inside the silhouette that are much darker than the face.
    const left = Math.min(...pixels.map((p) => p.x))
    const right = Math.max(...pixels.map((p) => p.x))
    return pixels.filter((p) => p.brightness < usual * 0.5 && p.x > left + 3 && p.x < right - 3).length
  }
  const plain = oneColour(cube())
  const withKnob = oneColour(joinMeshes(cube(), boxMesh([-0.5, 0.5, 1], [0.5, 1.5, 1.5])))
  assert.ok(dark(render(withKnob)) > dark(render(plain)) + 50)
})

test('the same mesh always gives the same bytes', () => {
  assert.deepEqual(renderViews(cube(), { paletteRGB }), renderViews(cube(), { paletteRGB }))
})

test('an empty mesh still gives a sheet with the figure on it', () => {
  const image = render({ positions: new Float32Array(0), materials: new Uint8Array(0) })
  assert.ok(pixelsOf(image, FRONT, FIGURE).length > 100)
})

test('malformed input is rejected with a clear message', () => {
  const mesh = cube()
  assert.throws(() => renderViews({ positions: mesh.positions, materials: new Uint8Array(3) }, { paletteRGB }), /whole triangles/)
  assert.throws(() => renderViews(mesh, { paletteRGB: new Uint8Array(12) }), /768 bytes/)
})
