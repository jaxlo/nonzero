// Preview pictures: the eyes half of the feedback loop for generated assets
// (design.md A6). An asset is written as code by a model that cannot open a
// 3D viewer, so the bake draws each mesh to a PNG the model can look at.
//
// renderViews draws one "contact sheet" of four views:
//
//   +-----------+-----------+   FRONT  camera on +Z looking at the front of
//   |  FRONT    |  SIDE     |          the asset; +X is to the right
//   +-----------+-----------+   SIDE   camera on +X; +Z is to the left
//   |  TOP      |  BACK 3/4 |   TOP    camera above; +X right, +Z down the
//   +-----------+-----------+          page (the front edge is at the bottom)
//                               BACK 3/4  from the back-left, above: the
//                                      only view of the -Z and -X faces
//
// What every view contains, and why:
//   - The mesh, flat shaded. The light is fixed in the world, so the six axis
//     directions get six different brightnesses (top brightest, then +Z, +X,
//     -X, -Z, bottom darkest) and a face can be matched between views.
//   - Faces seen from behind in BACK_FACE magenta. With correct winding the
//     back of a face is hidden inside the solid, so magenta means either
//     inside-out triangles or a hole you are looking into.
//   - An orange 2 m tall, 1 m wide capsule: the player, for scale. It stands
//     on the ground beside the front-left corner of the mesh, where it hides
//     nothing in any of the four views.
//   - A grey grid on the ground plane y = 0 (it is a single line in FRONT and
//     SIDE) with 1 m squares, or 10 m squares for scenes wider than 40 m.
//   - The axes at the origin, one grid square long: X red, Y green, Z blue,
//     drawn on top of everything.
//   - A dark outline wherever the surface steps towards the camera, so that
//     a part in front of another of the same colour stays visible.
//
// The projection is orthographic (no perspective) and all four views use the
// same scale, so sizes can be compared within and between views.
//
// This is a software rasteriser in its simplest form: every triangle is
// projected to pixels, and a depth buffer keeps, per pixel, whatever is
// nearest to the camera. It favours short code over speed; 300 000 triangles
// take about half a second, which is plenty for a build step.
//
// A mesh is { positions, materials }: 9 floats per triangle (not indexed),
// metres, +Y up, counter-clockwise from outside; one palette index per
// triangle. paletteRGB is 256 RGB triples.

import { encodePNG } from './png.js'

// Mid-dark, so that both a black and a white palette entry stand out from it.
const BACKGROUND = [56, 62, 76]
const GRID = [104, 112, 130]
const FIGURE = [255, 140, 0]
const BACK_FACE = [255, 0, 255]
const TEXT = [255, 255, 255]
const AXES = [
  { letter: 'X', direction: [1, 0, 0], colour: [255, 64, 64] },
  { letter: 'Y', direction: [0, 1, 0], colour: [64, 255, 64] },
  { letter: 'Z', direction: [0, 0, 1], colour: [80, 140, 255] },
]

const MARGIN = 28 // pixels kept free around the scene in every view; the label sits in it
const TEXT_SCALE = 2 // each font dot is this many pixels wide and high

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const normalize = (a) => a.map((v) => v / Math.hypot(...a))

// Direction towards the light. The 1 : 5 : 3 proportions spread the six axis
// directions evenly over the brightness range (see shade below).
const LIGHT = normalize([1, 5, 3])

// 0.25 for a face turned fully away from the light, 1 for one facing it.
// Unlike a physical light this never goes black and never clamps, so two
// faces look the same only if they point the same way.
const shade = (normal) => 0.25 + 0.75 * (0.5 + 0.5 * dot(normal, LIGHT))

// A view is three unit vectors: which world directions are right and up on
// screen, and the direction from the scene towards the camera (which is also
// the depth axis: a larger value is nearer). right x up = toCamera.
// The fourth view looks from the back-left so that every side of an asset is
// seen somewhere: FRONT and SIDE show +Z and +X, this one -Z and -X.
const FROM_BACK_LEFT = normalize([-1, 0.8, -1])
const QUARTER_RIGHT = normalize(cross([0, 1, 0], FROM_BACK_LEFT))
const VIEWS = [
  { label: 'FRONT', right: [1, 0, 0], up: [0, 1, 0], toCamera: [0, 0, 1] },
  { label: 'SIDE', right: [0, 0, -1], up: [0, 1, 0], toCamera: [1, 0, 0] },
  { label: 'TOP', right: [1, 0, 0], up: [0, 0, -1], toCamera: [0, 1, 0] },
  { label: 'BACK 3/4', right: QUARTER_RIGHT, up: cross(FROM_BACK_LEFT, QUARTER_RIGHT), toCamera: FROM_BACK_LEFT },
]

// A 3 x 5 dot font with just the characters the sheet needs. Each digit is
// one row of a glyph, top to bottom, as a 3-bit number (4 = left dot,
// 2 = middle, 1 = right): 'T' is 7,2,2,2,2 = a full top row over a stem.
const FONT = {
  F: '74644', R: '65655', O: '75557', N: '57755', T: '72222', S: '74717', I: '72227', D: '65556',
  E: '74647', P: '75744', B: '65656', A: '25755', C: '74447', K: '55655', ' ': '00000', 3: '71717', '/': '11244', 4: '55711', X: '55255', Y: '55222', Z: '71247',
}

// --- Drawing into a target ---------------------------------------------------
// A target is the picture (rgba, depth, width) plus the rectangle of the
// view being drawn (x0, y0 inclusive to x1, y1 exclusive). Points are
// [x in pixels, y in pixels, depth]; a depth of Infinity draws over anything.

function plot(target, x, y, depth, colour) {
  if (x < target.x0 || x >= target.x1 || y < target.y0 || y >= target.y1) return
  const i = y * target.width + x
  if (depth <= target.depth[i]) return // something nearer is already there
  target.depth[i] = depth
  target.rgba[i * 4] = colour[0]
  target.rgba[i * 4 + 1] = colour[1]
  target.rgba[i * 4 + 2] = colour[2]
}

function fillTriangle(target, a, b, c, colour) {
  // Twice the triangle's area on screen; zero when it is seen edge-on.
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  if (area === 0) return
  const left = Math.max(target.x0, Math.floor(Math.min(a[0], b[0], c[0])))
  const right = Math.min(target.x1 - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
  const top = Math.max(target.y0, Math.floor(Math.min(a[1], b[1], c[1])))
  const bottom = Math.min(target.y1 - 1, Math.ceil(Math.max(a[1], b[1], c[1])))
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      // Barycentric weights of the pixel centre: how much of a, b and c it
      // is made of. All three are >= 0 exactly when it lies inside.
      const px = x + 0.5
      const py = y + 0.5
      const wa = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area
      const wb = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area
      const wc = 1 - wa - wb
      // The small allowance keeps rounding from leaving pinholes on an edge
      // shared by two triangles.
      if (wa < -1e-9 || wb < -1e-9 || wc < -1e-9) continue
      plot(target, x, y, wa * a[2] + wb * b[2] + wc * c[2], colour)
    }
  }
}

function drawLine(target, a, b, colour) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))))
  for (let s = 0; s <= steps; s++) {
    const f = s / steps
    // a[2] + f * (b[2] - a[2]) would be NaN for Infinity depths, hence the two products.
    const depth = a[2] === b[2] ? a[2] : a[2] * (1 - f) + b[2] * f
    plot(target, Math.floor(a[0] + (b[0] - a[0]) * f), Math.floor(a[1] + (b[1] - a[1]) * f), depth, colour)
  }
}

function drawText(target, text, x, y) {
  for (const character of text) {
    const rows = FONT[character]
    for (let row = 0; row < 5; row++) {
      for (let column = 0; column < 3; column++) {
        if (!(Number(rows[row]) & (4 >> column))) continue
        for (let dy = 0; dy < TEXT_SCALE; dy++) {
          for (let dx = 0; dx < TEXT_SCALE; dx++) {
            plot(target, x + column * TEXT_SCALE + dx, y + row * TEXT_SCALE + dy, Infinity, TEXT)
          }
        }
      }
    }
    x += 4 * TEXT_SCALE // three dots plus one of spacing
  }
}

/** Draw non-indexed triangles; colourOf(triangle index, unit normal) picks each one's colour. */
function drawTriangles(target, toScreen, positions, colourOf) {
  for (let i = 0; i < positions.length; i += 9) {
    const a = positions.subarray(i, i + 3)
    const b = positions.subarray(i + 3, i + 6)
    const c = positions.subarray(i + 6, i + 9)
    const normal = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])
    const length = Math.hypot(...normal)
    if (!(length > 0)) continue // zero area (or NaN): nothing to draw
    const colour = colourOf(i / 9, normal.map((v) => v / length))
    fillTriangle(target, toScreen(a), toScreen(b), toScreen(c), colour)
  }
}

/**
 * Darken every pixel that is more than `minJump` metres nearer to the camera
 * than one of its four neighbours. Flat shading gives two parallel faces of
 * the same colour identical pixels, so without this outline a part standing
 * in front of another would vanish into it.
 */
function outlineDepthSteps(target, minJump) {
  const { rgba, depth, width } = target
  for (let y = target.y0; y < target.y1; y++) {
    for (let x = target.x0; x < target.x1; x++) {
      const i = y * width + x
      const isStep =
        (x > target.x0 && depth[i] - depth[i - 1] > minJump) ||
        (x + 1 < target.x1 && depth[i] - depth[i + 1] > minJump) ||
        (y > target.y0 && depth[i] - depth[i - width] > minJump) ||
        (y + 1 < target.y1 && depth[i] - depth[i + width] > minJump)
      if (isStep) for (let channel = 0; channel < 3; channel++) rgba[i * 4 + channel] *= 0.35
    }
  }
}

// --- The scale figure --------------------------------------------------------

/**
 * The player's capsule (radius 0.5 m, 2 m tall) standing on the ground at
 * (x, z), as non-indexed triangles. It is a half circle swept around the
 * vertical axis: the lower half of a sphere centred at y = 0.5, the upper
 * half of one centred at y = 1.5, and the cylinder that joins them.
 */
function figureTriangles(x, z) {
  const AROUND = 16
  const PER_ARC = 4
  const profile = [] // [radius, y] from the bottom pole to the top pole
  for (const [centreY, startQuarter] of [[0.5, -1], [1.5, 0]]) {
    for (let i = 0; i <= PER_ARC; i++) {
      const angle = ((startQuarter + i / PER_ARC) * Math.PI) / 2
      profile.push([0.5 * Math.cos(angle), centreY + 0.5 * Math.sin(angle)])
    }
  }
  const point = ([radius, y], j) => {
    const angle = (j / AROUND) * 2 * Math.PI
    return [x + radius * Math.cos(angle), y, z + radius * Math.sin(angle)]
  }
  const out = []
  for (let i = 0; i + 1 < profile.length; i++) {
    for (let j = 0; j < AROUND; j++) {
      const a = point(profile[i], j)
      const b = point(profile[i], j + 1)
      const c = point(profile[i + 1], j + 1)
      const d = point(profile[i + 1], j)
      out.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
  }
  return new Float32Array(out)
}

// --- The contact sheet -------------------------------------------------------

/**
 * Draw four views of a mesh (see the header) and return them as one PNG.
 * `width` and `height` are the size of the whole sheet in pixels.
 * `backFace` is the colour of faces seen from behind, [r, g, b]: magenta by
 * default, because there it is a fault; a picture of a mesh that was cut on
 * purpose (scripts/look.mjs) passes a dark grey, so the cut reads as a
 * section instead of an alarm.
 */
export function renderViews(mesh, { paletteRGB, width = 1024, height = 768, backFace = BACK_FACE }) {
  const { positions, materials } = mesh
  if (positions.length % 9 !== 0 || materials.length !== positions.length / 9) {
    throw new Error(
      `renderViews: ${positions.length} position floats and ${materials.length} materials do not describe whole triangles`,
    )
  }
  if (paletteRGB.length !== 768) throw new Error(`renderViews: paletteRGB must hold 768 bytes, got ${paletteRGB.length}`)

  // The scene is the mesh plus the figure. An empty mesh still gets a sheet
  // (figure, grid and axes around the origin), which is itself the message.
  // First the mesh's bounding box: the first corner starts it, the rest grow it.
  const min = [0, 0, 0]
  const max = [0, 0, 0]
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = i < 3 ? positions[i] : Math.min(min[i % 3], positions[i])
    max[i % 3] = i < 3 ? positions[i] : Math.max(max[i % 3], positions[i])
  }
  // One metre left of and in front of the mesh's box: half a metre of air
  // between the box and the capsule's surface on both axes.
  const figure = figureTriangles(min[0] - 1, max[2] + 1)
  min[0] -= 1.5
  max[2] += 1.5
  min[1] = Math.min(min[1], 0)
  max[1] = Math.max(max[1], 2)

  // Frame each view on the scene's box, and give all views the scale of the
  // one that needs the most room.
  const cellWidth = width >> 1
  const cellHeight = height >> 1
  const corners = []
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) corners.push([x, y, z])
  const frames = VIEWS.map((view) => {
    const across = corners.map((p) => dot(p, view.right))
    const upward = corners.map((p) => dot(p, view.up))
    return { left: Math.min(...across), right: Math.max(...across), bottom: Math.min(...upward), top: Math.max(...upward) }
  })
  const scale = Math.min(
    ...frames.map((f) => Math.min((cellWidth - 2 * MARGIN) / (f.right - f.left), (cellHeight - 2 * MARGIN) / (f.top - f.bottom))),
  )

  // The ground grid reaches at least one metre beyond the scene on every
  // side. Above 40 m, 1 m squares would merge into a grey sheet.
  const gridStep = Math.max(max[0] - min[0], max[2] - min[2]) > 40 ? 10 : 1
  const gridFrom = (v) => Math.floor((v - 1) / gridStep) * gridStep
  const gridTo = (v) => Math.ceil((v + 1) / gridStep) * gridStep

  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0; i < rgba.length; i += 4) rgba.set([...BACKGROUND, 255], i)
  const depth = new Float32Array(width * height).fill(-Infinity)

  VIEWS.forEach((view, n) => {
    const x0 = (n % 2) * cellWidth
    const y0 = (n >> 1) * cellHeight
    const target = { rgba, depth, width, x0, y0, x1: x0 + cellWidth, y1: y0 + cellHeight }
    const frame = frames[n]
    // Centre the scene's box in the cell. Screen y grows downwards, so "up" is subtracted.
    const toScreen = (p) => [
      x0 + cellWidth / 2 + (dot(p, view.right) - (frame.left + frame.right) / 2) * scale,
      y0 + cellHeight / 2 - (dot(p, view.up) - (frame.bottom + frame.top) / 2) * scale,
      dot(p, view.toCamera),
    ]
    // The same point `nudge` pixels down and to the right, in front of everything.
    const onTop = (p, nudge) => [toScreen(p)[0] + nudge, toScreen(p)[1] + nudge, Infinity]

    drawTriangles(target, toScreen, positions, (triangle, normal) => {
      // Light the side of the triangle that the camera sees: for a face seen
      // from behind that is the opposite of its normal.
      const fromBehind = dot(normal, view.toCamera) < 0
      const base = fromBehind ? backFace : paletteRGB.subarray(materials[triangle] * 3, materials[triangle] * 3 + 3)
      const brightness = shade(fromBehind ? normal.map((v) => -v) : normal)
      return [base[0] * brightness, base[1] * brightness, base[2] * brightness]
    })
    // Four pixels' worth of depth: a sloping face changes depth by less than
    // that from one pixel to the next unless it is seen almost edge-on
    // (steeper than 76 degrees), so only real steps get a line.
    outlineDepthSteps(target, 4 / scale)
    // After the outline, so the figure stays one flat, unmistakable colour.
    drawTriangles(target, toScreen, figure, () => FIGURE)

    for (let x = gridFrom(min[0]); x <= gridTo(max[0]); x += gridStep) {
      drawLine(target, toScreen([x, 0, gridFrom(min[2])]), toScreen([x, 0, gridTo(max[2])]), GRID)
    }
    for (let z = gridFrom(min[2]); z <= gridTo(max[2]); z += gridStep) {
      drawLine(target, toScreen([gridFrom(min[0]), 0, z]), toScreen([gridTo(max[0]), 0, z]), GRID)
    }

    for (const axis of AXES) {
      // One grid square long, and drawn twice to be two pixels thick.
      const end = axis.direction.map((v) => v * gridStep)
      for (const nudge of [0, 1]) drawLine(target, onTop([0, 0, 0], nudge), onTop(end, nudge), axis.colour)
      const tip = onTop(end, 0)
      drawText(target, axis.letter, Math.round(tip[0]) + 3, Math.round(tip[1]) - 5 * TEXT_SCALE - 2)
    }
    drawText(target, view.label, x0 + 8, y0 + 8)
  })

  // Lines between the four cells.
  const sheet = { rgba, depth, width, x0: 0, y0: 0, x1: width, y1: height }
  drawLine(sheet, [cellWidth, 0, Infinity], [cellWidth, height, Infinity], GRID)
  drawLine(sheet, [0, cellHeight, Infinity], [width, cellHeight, Infinity], GRID)

  return encodePNG(width, height, rgba)
}
