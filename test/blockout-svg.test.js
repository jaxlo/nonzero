// Tests for scripts/blockout-svg.mjs: the command line, and the properties of
// the drawing that can be checked without looking at it. Whether the plan
// reads well is judged by eye (render it with headless Firefox, see the
// script's header); what is tested here is that it cannot silently mirror the
// site, which is the mistake a left-pointing +X axis invites.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseArgs, renderPlan } from '../scripts/blockout-svg.mjs'
import { sump } from '../scenes/sump.blockout.js'

/** The x and y of the <text> element whose content is exactly `text`. */
function labelPosition(svg, text) {
  const match = new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)"[^>]*>${text}</text>`).exec(svg)
  assert.ok(match, `no label "${text}"`)
  return { x: Number(match[1]), y: Number(match[2]) }
}

test('the output directory defaults to the gitignored dist/blockout', () => {
  assert.deepEqual(parseArgs([]), { out: 'dist/blockout' })
  assert.deepEqual(parseArgs(['--out', '/tmp/x']), { out: '/tmp/x' })
  assert.throws(() => parseArgs(['--out']), /usage/)
  assert.throws(() => parseArgs(['--level', 'plaza']), /usage/)
})

test('the combined plan is one SVG document with a title, a north arrow and a scale bar', () => {
  const svg = renderPlan(sump)
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'))
  assert.ok(svg.trimEnd().endsWith('</svg>'))
  assert.match(svg, /the Sump: combined plan/)
  assert.match(svg, />N = \+Z</)
  assert.match(svg, />W = \+X</)
  assert.match(svg, />10 m</)
  // 90 m at 12 px per metre: the 10 m bar is 120 px long.
  assert.match(svg, / h120 /)
})

test('north is up and west is left: +X and +Z both run against SVG\'s axes', () => {
  const svg = renderPlan(sump)
  const market = labelPosition(svg, 'market-lane') // west, x > 0
  const depot = labelPosition(svg, 'depot-apron') // east, x < 0
  const housing = labelPosition(svg, 'b1 \\+40') // north, z > 0
  const overlook = labelPosition(svg, 'overlook-promenade') // south, z < 0
  assert.ok(market.x < depot.x, 'the market must be drawn left of the depot')
  assert.ok(housing.y < overlook.y, 'B1 must be drawn above the overlook')
})

test('every volume outside the basin shell is labelled on the combined plan', () => {
  const svg = renderPlan(sump)
  for (const v of sump.volumes.filter((v) => v.zone !== 'site')) assert.ok(svg.includes(`>${v.name}`), `${v.name} has no label`)
  for (const r of sump.ramps) assert.ok(svg.includes(`>${r.name} `), `${r.name} has no label`)
})

test('the footbridge is drawn as an open span: see-through, with a dashed edge, over one trench floor', () => {
  const svg = renderPlan(sump)
  // x from 1.5 to -1.5 is 522 to 558 px, z from 24 to 18 is 348 to 420 px.
  assert.match(svg, /<polygon points="558,420 522,420 522,348 558,348" fill="[^"]+" fill-opacity="0.6" stroke="#6f6a5a" stroke-dasharray="4 3"\/>/)
  assert.ok(svg.includes('>trench-floor -3<'))
})

test('a prop of a kind the scene does not define is drawn as a 1 m box, not thrown on', () => {
  // The checker reports the kind; the drawing is what someone opens to find
  // the prop, so it must still come out.
  const scene = structuredClone(sump)
  scene.props = [{ kind: 'hovercraft', position: [10, 0, -18], yaw: 0 }]
  const svg = renderPlan(scene)
  // 12 px per metre and x = 40 at the left margin of 60 px: a 1 m box centred
  // on x = 10 spans 414 to 426 px, and on z = -18 (z = 48 at the top) 846 to 858.
  assert.ok(svg.includes('<polygon points="426,858 414,858 414,846 426,846" fill="#000"'), 'no 1 m box at the prop')
  // A kind the scene defines but this script has no colour for is black too, at its own size.
  scene.propKinds.bollard = { size: [0.5, 0.9, 0.5] }
  scene.props = [{ kind: 'bollard', position: [10, 0, -18], yaw: 0 }]
  assert.ok(renderPlan(scene).includes('<polygon points="423,855 417,855 417,849 423,849" fill="#000"'), 'no box at the bollard')
})

test('a level plan names that level\'s landmarks and ghosts the other levels', () => {
  const catwalk = renderPlan(sump, 'catwalk')
  assert.match(catwalk, /level "catwalk" \(walking surface at \+6 m\)/)
  assert.ok(catwalk.includes('>catwalk-junction<'))
  assert.ok(!catwalk.includes('>vending-shrine<'), 'a plaza landmark must not be named on the catwalk plan')
  assert.ok(!catwalk.includes('>b1 +40<'), 'a plaza building must not be labelled on the catwalk plan')
  assert.match(catwalk, /opacity="0.22"/)
  assert.ok(renderPlan(sump, 'plaza').includes('>vending-shrine<'))
})
