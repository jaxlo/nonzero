#!/usr/bin/env node
// Draw a blockout scene (scenes/sump.blockout.js) as plans a person can read.
//
//   node scripts/blockout-svg.mjs [--out <directory>]
//
// It writes one SVG of everything (`<scene>.plan.svg`) and one per level
// (`<scene>.trench.svg`, `.plaza.svg`, `.catwalk.svg`, `.roof.svg`), in which
// the things on that level are drawn solid and labelled and the rest is
// ghosted for context. The default directory is dist/blockout, which is
// gitignored: the drawings are derived from the scene and are never committed.
//
// Why a drawing at all, when src/bake/blockout-check.js already checks the
// scene? The checker answers "is it legal"; only a picture answers "is it a
// good place": compact or sprawling, where the long views are, whether the
// alley is worth finding. To look at one from a terminal, turn it into a PNG:
//
//   D=$(mktemp -d); node scripts/blockout-svg.mjs --out "$D"
//   firefox --headless --no-remote --profile "$(mktemp -d)" \
//     --window-size 1200,1010 --screenshot "$D/plan.png" "file://$D/sump.plan.svg"
//
// (--no-remote and a fresh profile keep it away from a Firefox that is
// already running; 1200 by 1010 is the size of the drawing.)
//
// How the plan is laid out
// ------------------------
// North (+Z) is up the page. The game's axes are right-handed with +Y up, so
// seen from above +X points LEFT, to the west (see the header of the scene
// file). SVG's x grows to the right and its y grows down the page, so BOTH
// axes are flipped on the way in: `px` and `pz` below are the only place that
// knows this. Outlines come from the checker's own functions, so the picture
// shows exactly the shapes the rules were applied to.
//
// SVG is written as text because it is text: no dependency, and the output
// diffs. Things are painted in order of the height of their top, lowest
// first, which is what looking down from above shows.

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { corners, propOutline, rampOutline, volumeOutline } from '../src/bake/blockout-check.js'
import { isMain } from './is-main.mjs'

const USAGE = 'usage: node scripts/blockout-svg.mjs [--out <directory>]'

const SCALE = 12 // pixels per metre: a 3.5 m alley is 42 px, enough for a label
const MARGIN = 60 // room for the title above and the scale bar below
const LEGEND = 50 // height of the legend strip under the plan
const GHOST = 0.22 // opacity of things that are not on the level being drawn

const KIND_FILL = { building: '#6b7480', wall: '#3f4650', structure: '#9a8468', catwalk: '#e8862e' }
const ROOF_GARDEN_FILL = '#a9c49a' // a building whose roof is walked on
const PROP_FILL = {
  stall: '#c0504d',
  'kei-truck': '#2e75b6',
  'golf-cart': '#17a2b8',
  'vending-machine': '#8e44ad',
  planter: '#3c8d5a',
  'lamp-post': '#e0a800',
  'ac-unit': '#7f8c8d',
  crate: '#a0522d',
}
const UNKNOWN_PROP = { size: [1, 1, 1] } // stands in for a kind missing from scene.propKinds

/**
 * Parse the command line. Exported, and free of side effects, for the tests.
 *
 * @param {string[]} argv  arguments after the script name
 * @returns {{ out: string }}
 */
export function parseArgs(argv) {
  if (argv.length === 0) return { out: 'dist/blockout' }
  if (argv.length !== 2 || argv[0] !== '--out') throw new Error(USAGE)
  return { out: argv[1] }
}

const n = (value) => Math.round(value * 10) / 10
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const signed = (metres) => (metres > 0 ? `+${metres}` : `${metres}`)

/** Floors are shaded by height: the trench darkest, the plaza lightest. */
function floorFill(top) {
  const t = Math.min(Math.max((top + 3) / 3, 0), 1)
  const mix = (a, b) => Math.round(a + (b - a) * t)
  return `rgb(${mix(128, 232)},${mix(140, 227)},${mix(134, 214)})`
}

/** The level whose walking surface is nearest to a height; used for props and points. */
function nearestLevel(scene, y) {
  return Object.keys(scene.levels).reduce((best, name) => (Math.abs(scene.levels[name] - y) < Math.abs(scene.levels[best] - y) ? name : best))
}

/**
 * Draw one plan.
 *
 * @param {object} scene         a blockout scene
 * @param {string|null} level    a key of scene.levels, or null for the combined plan
 * @returns {string} an SVG document
 */
export function renderPlan(scene, level = null) {
  const { min, max } = scene.site
  const px = (x) => n(MARGIN + (max[0] - x) * SCALE) // +X is west: left on the page
  const pz = (z) => n(MARGIN + (max[2] - z) * SCALE) // +Z is north: up the page
  const width = (max[0] - min[0]) * SCALE + 2 * MARGIN
  const height = (max[2] - min[2]) * SCALE + 2 * MARGIN + LEGEND

  const shapes = [] // painted in this order
  const labels = [] // painted last, so nothing covers them
  const masks = [] // one per volume that has holes
  const on = (itemLevel) => level === null || itemLevel === level
  const fade = (visible) => (visible ? '' : ` opacity="${GHOST}"`)

  const shape = (o, attributes) => {
    if (o.round) return `<circle cx="${px(o.x)}" cy="${pz(o.z)}" r="${n(o.halfX * SCALE)}" ${attributes}/>`
    return `<polygon points="${corners(o).map(([x, z]) => `${px(x)},${pz(z)}`).join(' ')}" ${attributes}/>`
  }
  // A volume's holes are cut with a mask (white keeps, black removes), so the
  // sunken court shows through the plaza floor that is painted after it.
  const volumesByName = new Map(scene.volumes.map((v) => [v.name, v]))
  const cut = (v) => {
    const holes = (v.holes ?? []).filter((name) => volumesByName.has(name))
    if (holes.length === 0) return ''
    const cutouts = holes.map((name) => shape(volumeOutline(volumesByName.get(name)), 'fill="#000"')).join('')
    masks.push(`<mask id="cut-${masks.length}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/>${cutouts}</mask>`)
    return ` mask="url(#cut-${masks.length - 1})"`
  }
  // Text is turned to run along a shape that is much taller than it is wide.
  // Labels are painted inside a group that gives them a pale halo, which
  // keeps dark text readable on busy floors; white text sits on dark fills
  // and opts out of it.
  const label = (text, x, z, { upright = true, size = 9, anchor = 'middle', fill = '#111' } = {}) => {
    const turn = upright ? '' : ` transform="rotate(-90 ${px(x)} ${pz(z)})"`
    const halo = fill === '#fff' ? ' stroke="none"' : ''
    labels.push(`<text x="${px(x)}" y="${n(pz(z) + size / 3)}" font-size="${size}" text-anchor="${anchor}" fill="${fill}"${halo}${turn}>${escape(text)}</text>`)
  }

  // --- Solids: volumes and ramps, lowest top first -----------------------
  const solids = [
    ...scene.volumes.filter((v) => v.kind !== 'lane' && v.kind !== 'prop-area').map((v) => ({ v, top: v.centre[1] + v.size[1] / 2 })),
    ...scene.ramps.map((r) => ({ r, top: Math.max(r.start[1], r.end[1]) })),
  ].sort((a, b) => a.top - b.top)

  for (const { v, r, top } of solids) {
    if (r) {
      const visible = level === null || r.from === level || r.to === level
      shapes.push(`<g${fade(visible)}>${shape(rampOutline(r), 'fill="#d9b24c" stroke="#8a6d1f"')}`)
      // The arrow points uphill.
      shapes.push(`<line x1="${px(r.start[0])}" y1="${pz(r.start[2])}" x2="${px(r.end[0])}" y2="${pz(r.end[2])}" stroke="#5c4810" stroke-width="1.5" marker-end="url(#arrow)"/></g>`)
      if (visible) label(`${r.name} ${signed(r.start[1])} to ${signed(r.end[1])}`, (r.start[0] + r.end[0]) / 2, (r.start[2] + r.end[2]) / 2 + 0.7, { size: 8 })
      continue
    }
    const o = volumeOutline(v)
    const visible = on(v.level)
    let style
    // An open span (`underpass`) is see-through with a dashed edge, so that
    // the walkway under it reads as carrying on.
    if (v.underpass) style = `fill="${floorFill(top)}" fill-opacity="0.6" stroke="#6f6a5a" stroke-dasharray="4 3"`
    else if (v.kind === 'floor') style = `fill="${floorFill(top)}" stroke="#6f6a5a" stroke-width="0.8"`
    else if (v.kind === 'catwalk') style = `fill="${KIND_FILL.catwalk}" fill-opacity="0.6" stroke="#a85a12"`
    else style = `fill="${v.walkable ? ROOF_GARDEN_FILL : KIND_FILL[v.kind] ?? '#999'}" stroke="#2b2f36"`
    shapes.push(shape(o, style + cut(v) + fade(visible)))
    // The basin's own slabs and walls are everywhere; naming them is noise.
    if (visible && v.zone !== 'site') {
      const dark = v.kind === 'building' && !v.walkable || v.kind === 'wall'
      // Discs are often concentric (court, steps, stack, balcony), so a disc
      // is named just inside its north rim, where each ring has its own room.
      label(`${v.name} ${signed(top)}`, o.x, o.round ? o.z + o.halfX - 0.5 : o.z, { upright: o.halfZ < 2 * o.halfX, size: 8.5, fill: dark ? '#fff' : '#111' })
    }
  }

  // --- Air: lanes that must stay clear, areas reserved for dressing ------
  for (const v of scene.volumes.filter((v) => v.kind === 'lane' || v.kind === 'prop-area')) {
    const o = volumeOutline(v)
    const colour = v.kind === 'lane' ? '#2f6fc4' : '#3c8d5a'
    shapes.push(shape(o, `fill="${colour}" fill-opacity="0.08" stroke="${colour}" stroke-dasharray="4 3"` + fade(on(v.level))))
    // An air disc is named inside its SOUTH rim, clear of the solid discs' names.
    if (on(v.level)) label(v.name, o.x, o.round ? o.z - o.halfX + 0.6 : o.z, { upright: o.halfZ < 2 * o.halfX, size: 8, fill: colour })
  }

  // --- Props --------------------------------------------------------------
  // A prop without a colour in PROP_FILL is drawn black. A prop whose kind the
  // scene itself does not define has no size either: it is drawn as a black
  // 1 m box where it stands, so the plan can still be looked at while the
  // checker's "names" rule reports the kind.
  for (const p of scene.props) {
    const visible = on(nearestLevel(scene, p.position[1]))
    const outline = propOutline(p, { [p.kind]: UNKNOWN_PROP, ...scene.propKinds })
    shapes.push(shape(outline, `fill="${PROP_FILL[p.kind] ?? '#000'}" stroke="#222" stroke-width="0.5"` + fade(visible)))
  }

  // --- Points -------------------------------------------------------------
  // forward = (sin yaw, 0, cos yaw); on the page that is (-sin, -cos).
  const ahead = (x, z, yaw, metres) => [px(x + Math.sin(yaw) * metres), pz(z + Math.cos(yaw) * metres)]
  for (const s of scene.spawns) {
    const [x, y, z] = s.position
    const [tx, ty] = ahead(x, z, s.yaw, 1.2)
    shapes.push(`<g${fade(on(nearestLevel(scene, y)))}><line x1="${px(x)}" y1="${pz(z)}" x2="${tx}" y2="${ty}" stroke="#c0182b" stroke-width="1.5"/><circle cx="${px(x)}" cy="${pz(z)}" r="3" fill="#c0182b"/></g>`)
  }
  for (const l of scene.landmarks) {
    const [x, y, z] = l.position
    const visible = on(nearestLevel(scene, y))
    shapes.push(`<rect x="${px(x) - 3}" y="${pz(z) - 3}" width="6" height="6" transform="rotate(45 ${px(x)} ${pz(z)})" fill="#111" stroke="#fff" stroke-width="0.8"${fade(visible)}/>`)
    // Named on the level plans only: the combined plan is too busy for them.
    // The name goes to the right of the mark, or to its left near the east edge.
    const nearEastEdge = x - min[0] < 10
    if (visible && level !== null) label(l.name, x + (nearEastEdge ? 0.5 : -0.5), z, { size: 8, anchor: nearEastEdge ? 'end' : 'start' })
  }
  if (level === null) {
    // A camera is a wedge 90 degrees wide, opening the way it looks.
    for (const c of scene.cameras) {
      const [x, , z] = c.position
      const [ax, ay] = ahead(x, z, c.yaw + Math.PI / 4, 3)
      const [bx, by] = ahead(x, z, c.yaw - Math.PI / 4, 3)
      shapes.push(`<polygon points="${px(x)},${pz(z)} ${ax},${ay} ${bx},${by}" fill="#7b3fb8" fill-opacity="0.45" stroke="#4d2378" stroke-width="0.8"/>`)
    }
  }

  // --- Furniture: title, north arrow and axes, scale bar, legend ---------
  const title = level === null ? 'combined plan, all levels' : `level "${level}" (walking surface at ${signed(scene.levels[level])} m), other levels ghosted`
  const left = MARGIN
  const bottom = pz(min[2])
  const compassX = width - MARGIN - 60
  const furniture = [
    `<text x="${left}" y="28" font-size="16" font-weight="bold">${escape(scene.name)}: ${escape(title)}</text>`,
    `<text x="${left}" y="46" font-size="10">Seen from above, north up. Heights after names are tops, in metres above the plaza. South of the bottom edge is the void.</text>`,
    // North arrow and the two ground axes, in the top margin.
    `<line x1="${compassX}" y1="50" x2="${compassX}" y2="14" stroke="#111" stroke-width="2" marker-end="url(#arrow)"/>`,
    `<text x="${compassX + 6}" y="20" font-size="11" font-weight="bold">N = +Z</text>`,
    `<line x1="${compassX}" y1="50" x2="${compassX - 36}" y2="50" stroke="#111" stroke-width="2" marker-end="url(#arrow)"/>`,
    `<text x="${compassX - 40}" y="40" font-size="11" font-weight="bold" text-anchor="end">W = +X</text>`,
    // Scale bar: 10 m, ticked at 0, 5 and 10.
    `<path d="M${left},${bottom + 20} h${10 * SCALE} M${left},${bottom + 14} v12 M${left + 5 * SCALE},${bottom + 16} v8 M${left + 10 * SCALE},${bottom + 14} v12" stroke="#111" stroke-width="1.5" fill="none"/>`,
    `<text x="${left + 10 * SCALE + 6}" y="${bottom + 24}" font-size="10">10 m</text>`,
  ]
  const legend = [
    ['floor', floorFill(0)], ['building', KIND_FILL.building], ['roof garden', ROOF_GARDEN_FILL], ['wall', KIND_FILL.wall], ['structure', KIND_FILL.structure],
    ['catwalk', KIND_FILL.catwalk], ['ramp (arrow uphill)', '#d9b24c'], ['lane, kept clear', '#2f6fc4'], ['prop area', '#3c8d5a'],
    ...Object.entries(PROP_FILL), ['spawn', '#c0182b'], ['landmark', '#111'], ['camera', '#7b3fb8'],
  ]
  const perRow = Math.ceil(legend.length / 2)
  legend.forEach(([text, colour], k) => {
    const x = left + (k % perRow) * 104
    const y = bottom + 44 + Math.floor(k / perRow) * 16
    furniture.push(`<rect x="${x}" y="${y}" width="10" height="10" fill="${colour}" stroke="#222" stroke-width="0.5"/><text x="${x + 14}" y="${y + 9}" font-size="9">${escape(text)}</text>`)
  })

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="sans-serif">`,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker>${masks.join('')}</defs>`,
    `<rect width="${width}" height="${height}" fill="#f6f3ec"/>`,
    ...shapes,
    `<g paint-order="stroke" stroke="#f6f3ec" stroke-width="2.5" stroke-opacity="0.75" stroke-linejoin="round">`,
    ...labels,
    '</g>',
    `<rect x="${px(max[0])}" y="${pz(max[2])}" width="${(max[0] - min[0]) * SCALE}" height="${(max[2] - min[2]) * SCALE}" fill="none" stroke="#111" stroke-width="1.5"/>`,
    ...furniture,
    '</svg>',
    '',
  ].join('\n')
}

async function main() {
  const { out } = parseArgs(process.argv.slice(2))
  const { sump } = await import('../scenes/sump.blockout.js')
  await mkdir(out, { recursive: true })
  for (const level of [null, ...Object.keys(sump.levels)]) {
    const file = path.join(out, `sump.${level ?? 'plan'}.svg`)
    await writeFile(file, renderPlan(sump, level))
    console.log(file)
  }
}

// Only when run as a script: the tests import renderPlan and parseArgs.
if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
