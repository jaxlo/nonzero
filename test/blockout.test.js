// Tests for the measured plaza layout (scenes/sump.blockout.js) and for the
// rules it must obey (src/bake/blockout-check.js).
//
// Three groups:
//   1. the real scene passes every rule, and has what design.md section 6
//      asks for;
//   2. every rule FAILS when the scene is broken in the way it guards
//      against. A rule that has only ever been seen to pass proves nothing,
//      so each one is shown a copy of the scene with one planted defect;
//   3. the geometry underneath (yaw, steps) on scenes small enough to check
//      by hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sump } from '../scenes/sump.blockout.js'
import {
  RULES, checks, checkBlockout, corners, rampOutline, volumeOutline,
  checkNames, checkInsideSite, checkNoOverlap, checkRampSlopes, checkLaneWidths, checkClearance,
  checkCatwalk, checkSpawns, checkReachable, checkRoutes, checkFalls, checkCameras,
} from '../src/bake/blockout-check.js'
import { getCameraBasisFromYaw } from '../src/shared/orientation.js'

const DEG = Math.PI / 180

/** A deep copy of the Sump with one thing changed. */
function broken(edit) {
  const scene = structuredClone(sump)
  edit(scene)
  return scene
}
const volume = (scene, name) => scene.volumes.find((v) => v.name === name)
const point = (scene, name) => [...scene.spawns, ...scene.landmarks, ...scene.cameras].find((p) => p.name === name)

// --- 1. The real scene ------------------------------------------------------

for (const [name, check] of Object.entries(checks)) {
  test(`the Sump obeys the rule: ${name}`, () => {
    assert.deepEqual(check(sump), [])
  })
}

test('the scene is plain data: it survives a trip through JSON unchanged', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(sump)), sump)
})

test('the site is 90 m east-west by 70 m north-south on four levels', () => {
  const { min, max } = sump.site
  assert.equal(max[0] - min[0], 90)
  assert.equal(max[2] - min[2], 70)
  assert.deepEqual(sump.levels, { trench: -3, plaza: 0, catwalk: 6, roof: 9 })
  // A level is only there if someone can stand on it: each has a landmark at
  // its height, and the reachability rule proves every landmark is walked to.
  for (const [level, y] of Object.entries(sump.levels)) assert.ok(sump.landmarks.some((l) => l.position[1] === y), `no landmark on level ${level}`)
})

test('the measurements design.md section 6 gives are the ones in the scene', () => {
  const size = (name) => volume(sump, name).size
  const top = (name) => volume(sump, name).centre[1] + size(name)[1] / 2
  // M: a lane 4 m wide and 30 m long.
  assert.deepEqual([size('market-lane')[0], size('market-lane')[2]], [4, 30])
  // T: 6 m wide and 3 m deep.
  assert.deepEqual([size('trench-floor')[2], top('trench-floor')], [6, -3])
  // C: the court is sunk 1 m and the stack is 25 m tall.
  assert.deepEqual([top('court-floor'), size('root-stack')[1]], [-1, 25])
  // P: about 10 m square.
  assert.deepEqual([size('pocket-yard')[0], size('pocket-yard')[2]], [10, 10])
  // S: a 4 m lane on all four sides of the court.
  for (const leg of ['north', 'south', 'east', 'west']) assert.equal(Math.min(size(`service-lane-${leg}`)[0], size(`service-lane-${leg}`)[2]), 4)
  // A1: a dog-leg, so one leg runs north-south and the next east-west.
  assert.ok(size('a1-leg-north')[2] > size('a1-leg-north')[0] && size('a1-leg-east')[0] > size('a1-leg-east')[2])
  // B1 to B3: 20 to 40 m tall. G: the roof garden is the podium's roof.
  for (const name of ['b1', 'b2-front', 'b2-rear', 'b3-tower']) assert.ok(top(name) >= 20 && top(name) <= 40, name)
  assert.equal(top('b3-podium'), sump.levels.roof)
})

test('the catwalk is a loop: with either R1 or R2 gone, every landmark is still walked to', () => {
  const without = (...names) => broken((s) => { s.ramps = s.ramps.filter((r) => !names.includes(r.name)) })
  assert.deepEqual(checkReachable(without('r1')), [])
  assert.deepEqual(checkReachable(without('r2')), [])
  // With both gone, exactly the catwalk and the roof garden are cut off.
  const upstairs = sump.landmarks.filter((l) => l.position[1] >= sump.levels.catwalk).map((l) => l.name)
  assert.deepEqual(checkReachable(without('r1', 'r2')).map((p) => p.split(' ')[0]), upstairs)
  // And the loop goes by the deck along B1: without it and R2, the roof is out of reach.
  const cut = broken((s) => {
    s.ramps = s.ramps.filter((r) => r.name !== 'r2')
    s.volumes = s.volumes.filter((v) => v.name !== 'k-terrace')
  })
  assert.deepEqual(checkReachable(cut).map((p) => p.split(' ')[0]), ['catwalk-over-yard', 'r2-top', 'roof-garden-walk', 'greenhouse-door'])
})

test('the trench is a through-route under the open span of the footbridge and under the catwalk', () => {
  // One floor from the foot of one end ramp to the foot of the other.
  const floor = volume(sump, 'trench-floor')
  const feet = sump.ramps.filter((r) => r.zone === 'T').map((r) => r.start[0]).sort((a, b) => a - b)
  assert.deepEqual([floor.centre[0] - floor.size[0] / 2, floor.centre[0] + floor.size[0] / 2], feet)
  // The footbridge is a thin deck at plaza level across the whole 6 m, and the
  // only volume that claims the underpass exemption. Without the exemption
  // the clearance rule reports what is really under it: 2.75 m.
  const bridge = volume(sump, 'footbridge')
  assert.deepEqual([bridge.centre[1] + bridge.size[1] / 2, bridge.size[1], bridge.size[2]], [0, 0.25, 6])
  assert.deepEqual(sump.volumes.filter((v) => v.underpass).map((v) => v.name), ['footbridge'])
  assert.deepEqual(
    checkClearance(broken((s) => { delete volume(s, 'footbridge').underpass })),
    ['footbridge roofs trench-floor with 2.75 m of clearance; the minimum is 6']
  )
  // The walk is listed as a route, so the routes rule holds it to the trench.
  assert.deepEqual(sump.routes.map((r) => [r.zone, r.from, r.to]), [['T', 'trench-ramp-top-west', 'trench-ramp-top-east']])
  // It passes under both crossings: each landmark is on a trench surface, and
  // straight above it is the thing it is named after.
  const under = (landmark, name) => {
    const [x, y, z] = point(sump, landmark).position
    const v = volume(sump, name)
    return Math.abs(x - v.centre[0]) < v.size[0] / 2 && Math.abs(z - v.centre[2]) < v.size[2] / 2 && y < v.centre[1]
  }
  assert.ok(under('under-footbridge', 'footbridge') && under('trench-under-catwalk', 'k-market'))
  for (const name of ['under-footbridge', 'trench-under-catwalk']) assert.equal(point(sump, name).zone, 'T')
  // With either end ramp gone the trench is still walked into from the other
  // end. (Without the west ramp, the landmark that stood on it stands on nothing.)
  const without = (name) => broken((s) => { s.ramps = s.ramps.filter((r) => r.name !== name) })
  assert.deepEqual(checkReachable(without('trench-ramp-east')), [])
  assert.deepEqual(checkReachable(without('trench-ramp-west')).map((p) => p.split(' ')[0]), ['trench-under-catwalk'])
})

test('every zone of design.md section 6 is present', () => {
  const used = new Set([...sump.volumes, ...sump.ramps, ...sump.landmarks].map((item) => item.zone))
  for (const zone of ['C', 'M', 'A1', 'P', 'T', 'F', 'K', 'G', 'D', 'S', 'O', 'B1', 'B2', 'B3', 'R1', 'R2']) {
    assert.ok(used.has(zone), `zone ${zone} has no volume, ramp or landmark`)
  }
})

test('every zone has a brief: a summary, an intent, and a list of assets sized from the blockout', () => {
  // What an asset's `from` stands for, as a box [width, height, depth].
  const boxOf = (name) => {
    const r = sump.ramps.find((r) => r.name === name)
    if (r) return [r.width, Math.abs(r.end[1] - r.start[1]), Math.hypot(r.end[0] - r.start[0], r.end[2] - r.start[2])]
    return volume(sump, name)?.size ?? sump.propKinds[name]?.size
  }
  // An asset fits a box if it is no taller and, turned either way on the plan, no wider or deeper.
  const plan = ([x, , z]) => [Math.min(x, z), Math.max(x, z)]
  const fitsIn = (size, box) => size[1] <= box[1] && plan(size)[0] <= plan(box)[0] && plan(size)[1] <= plan(box)[1]
  assert.ok(fitsIn([6, 0.25, 3], [3, 0.25, 6]) && !fitsIn([4, 0.25, 6], [3, 0.25, 6]) && !fitsIn([3, 0.5, 6], [3, 0.25, 6]))

  for (const [key, zone] of Object.entries(sump.zones)) {
    assert.ok(zone.summary.length > 0, `zone ${key} has no summary`)
    // Two or three sentences. A full stop inside a number ("4.5 m") ends nothing.
    const sentences = zone.intent.split(/[.?!](?:\s|$)/).filter((s) => s.length > 0)
    assert.ok(sentences.length === 2 || sentences.length === 3, `zone ${key}: the intent is ${sentences.length} sentences`)
    assert.ok(zone.assets.length > 0, `zone ${key} lists no assets`)
    for (const asset of zone.assets) {
      const where = `zone ${key}, asset ${asset.kind}`
      assert.ok(asset.kind.length > 0 && asset.note.length > 0, `${where}: needs a kind and a note`)
      assert.ok(asset.size.length === 3 && asset.size.every((side) => side > 0), `${where}: size must be three positive numbers`)
      // A prop kind is listed at the size the props are placed at.
      if (asset.kind in sump.propKinds) assert.deepEqual([asset.from, asset.size], [asset.kind, sump.propKinds[asset.kind].size], where)
      if (asset.from === undefined) continue
      const box = boxOf(asset.from)
      assert.ok(box, `${where}: "${asset.from}" is not a volume, ramp or prop kind`)
      assert.ok(fitsIn(asset.size, box), `${where}: ${asset.size} does not fit in ${asset.from}, which is ${box}`)
    }
  }
  // Every kind of prop that is placed is on some zone's list.
  const listed = new Set(Object.values(sump.zones).flatMap((zone) => zone.assets.map((asset) => asset.kind)))
  for (const kind of new Set(sump.props.map((p) => p.kind))) assert.ok(listed.has(kind), `no zone lists the prop kind ${kind}`)
})

test('the props design.md names are placed', () => {
  const count = (kind) => sump.props.filter((p) => p.kind === kind).length
  assert.ok(count('kei-truck') >= 1)
  assert.equal(count('golf-cart'), 2)
  for (const kind of ['stall', 'vending-machine', 'planter', 'lamp-post', 'ac-unit']) assert.ok(count(kind) >= 3, kind)
})

test('compass: north is +Z and west is +X, as the game\'s own basis says', () => {
  // Facing north (yaw 0), the right hand points east. orientation.js says
  // that is -X, so the depot (east) has negative x and the market positive.
  const { forward, right } = getCameraBasisFromYaw(0, 0)
  assert.ok(forward.z > 0.999 && right.x < -0.999)
  assert.ok(volume(sump, 'depot-shed').centre[0] < 0)
  assert.ok(volume(sump, 'market-lane').centre[0] > 0)
  assert.ok(volume(sump, 'b1').centre[2] > 0)
  assert.ok(volume(sump, 'overlook-promenade').centre[2] < 0)
})

test('twelve spawns ring the Root on the court floor and face it', () => {
  assert.equal(sump.spawns.length, 12)
  for (const s of sump.spawns) {
    const [x, y, z] = s.position
    assert.equal(y, -1)
    assert.ok(Math.abs(Math.hypot(x, z) - 8) < 0.01, `${s.name} is not on the 8 m ring`)
    const { forward } = getCameraBasisFromYaw(s.yaw, 0)
    const towardsRoot = (forward.x * -x + forward.z * -z) / Math.hypot(x, z)
    assert.ok(towardsRoot > 0.999, `${s.name} does not face the Root`)
  }
})

test('camera pitch is the game camera\'s: the overview looks down with a negative pitch', () => {
  const overview = point(sump, 'overview-from-south')
  const { forward } = getCameraBasisFromYaw(overview.yaw, overview.pitch)
  assert.ok(forward.y < 0 && forward.z > 0)
})

test('no camera lists a target that the Root\'s stack hides completely', () => {
  // The Root stands on both axes of the plan and so do most viewpoints, so
  // "the footbridge, seen across the court" is easy to write down and cannot
  // be seen. On the plan, a target is hidden when the lines from the camera
  // to its centre and to its four corners all cross the stack's disc. The
  // checker does not test occlusion, so this covers the one thing that
  // stands in the middle of everything; cameras above the stack are skipped.
  const stack = volume(sump, 'root-stack')
  const [sx, , sz] = stack.centre
  const crossesStack = ([ax, az], [bx, bz]) => {
    // The point of the segment a-b that is closest to the stack's axis.
    const t = Math.min(Math.max(((sx - ax) * (bx - ax) + (sz - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0), 1)
    return Math.hypot(ax + t * (bx - ax) - sx, az + t * (bz - az) - sz) < stack.size[0] / 2
  }
  for (const c of sump.cameras.filter((c) => c.position[1] < stack.centre[1] + stack.size[1] / 2)) {
    for (const name of c.sees.filter((name) => name !== 'root-stack')) {
      const v = volume(sump, name)
      const r = sump.ramps.find((r) => r.name === name)
      const points = v ? [[v.centre[0], v.centre[2]], ...corners(volumeOutline(v))] : r ? corners(rampOutline(r)) : [[point(sump, name).position[0], point(sump, name).position[2]]]
      assert.ok(!points.every((p) => crossesStack([c.position[0], c.position[2]], p)), `${c.name} lists ${name}, which is behind the Root`)
    }
  }
})

// --- 2. Every rule catches the defect it exists for -------------------------

test('names: duplicates and dangling references are reported', () => {
  assert.match(checkNames(broken((s) => { volume(s, 'b1').name = 'b2-rear' })).join('\n'), /"b2-rear" is used twice/)
  assert.match(checkNames(broken((s) => { volume(s, 'plaza-floor').holes = ['the-pit'] })).join('\n'), /hole "the-pit" is not a volume/)
  assert.match(checkNames(broken((s) => { s.props[0].kind = 'hovercraft' })).join('\n'), /kind "hovercraft"/)
  assert.match(checkNames(broken((s) => { s.cameras[0].sees = ['the-moon'] })).join('\n'), /sees "the-moon"/)
  assert.match(checkNames(broken((s) => { volume(s, 'b1').zone = 'B9' })).join('\n'), /zone "B9"/)
  assert.match(checkNames(broken((s) => { s.ramps[0].to = 'mezzanine' })).join('\n'), /r1: level "mezzanine" is not in levels/)
})

test('names: a size that makes a solid vanish from every other rule is reported', () => {
  // A box with a negative side contains no point: the alley loses a wall,
  // the drawing still shows it, and no other rule has anything to object to.
  assert.deepEqual(checkNames(broken((s) => { volume(s, 'b2-front').size[0] = -12 })), ['b2-front: every component of size must be positive'])
  assert.deepEqual(checkNames(broken((s) => { s.ramps[0].width = 0 })), ['r1: width must be positive'])
})

test('inside the site: a volume, a prop and a landmark that stick out are reported', () => {
  assert.match(checkInsideSite(broken((s) => { volume(s, 'b1').size[1] = 41 })).join('\n'), /b1 sticks out/)
  // One metre too far north: only the two corners on that side are outside.
  assert.match(checkInsideSite(broken((s) => { volume(s, 'b1').centre[2] += 1 })).join('\n'), /b1 sticks out/)
  assert.match(checkInsideSite(broken((s) => { s.props[0].position = [41, 0, 0] })).join('\n'), /stall #0 .* sticks out/)
  assert.match(checkInsideSite(broken((s) => { point(s, 'overlook-rail').position = [0, 0, -23] })).join('\n'), /overlook-rail .* outside/)
})

test('no overlap: a building pushed into the alley collides with the catwalk above it', () => {
  const problems = checkNoOverlap(broken((s) => { volume(s, 'b2-front').centre[0] += 1 }))
  assert.match(problems.join('\n'), /b2-front overlaps k-alley|k-alley overlaps b2-front/)
})

test('no overlap: props count, and a hole is what lets the court sit in the plaza floor', () => {
  assert.match(checkNoOverlap(broken((s) => { s.props[0].position[0] = 39 })).join('\n'), /wall-west overlaps stall #0/)
  assert.match(checkNoOverlap(broken((s) => { delete volume(s, 'plaza-floor').holes })).join('\n'), /plaza-floor overlaps court-floor/)
})

test('no overlap: a thing thinner than a walking cell is still seen', () => {
  // A 0.3 m lamp post standing 0.15 m deep in the flank of ramp R1. It covers
  // no cell centre of the 0.5 m walking grid, which is how one sat in R1
  // unnoticed in the first version of the scene.
  const problems = checkNoOverlap(broken((s) => { s.props.push({ kind: 'lamp-post', position: [19, 0, -19], yaw: 0 }) }))
  assert.deepEqual(problems.map((p) => p.split(' (')[0]), [`r1 overlaps lamp-post #${sump.props.length}`])
})

test('ramp slopes: a ramp shortened past 30 degrees is reported', () => {
  const problems = checkRampSlopes(broken((s) => { s.ramps.find((r) => r.name === 'r1').start[0] = 20 }))
  assert.deepEqual(problems, ['ramp r1 is 36.87 degrees; the limit is 30'])
})

test('lane widths: a lane narrower than 3.5 m, or with something in it, is reported', () => {
  assert.match(checkLaneWidths(broken((s) => { volume(s, 'a1-leg-north').size[0] = 3 })).join('\n'), /a1-leg-north is 3 m wide/)
  // A crate dropped in the market lane.
  assert.match(checkLaneWidths(broken((s) => { s.props.push({ kind: 'crate', position: [34, 0, 0], yaw: 0 }) })).join('\n'), /market-lane is not clear: crate/)
  // A lamp post is thinner than a walking cell; in the middle of a lane it is still in the way.
  assert.match(checkLaneWidths(broken((s) => { s.props.push({ kind: 'lamp-post', position: [34, 0, 0], yaw: 0 }) })).join('\n'), /market-lane is not clear: lamp-post/)
  // B1's wall moved 1 m east: through the 0.5 m clutter strip and 0.5 m into the lane.
  assert.match(checkLaneWidths(broken((s) => { volume(s, 'b1').centre[0] -= 1 })).join('\n'), /a1-leg-north is not clear: b1/)
  // A lane hanging over the trench has no floor.
  assert.match(checkLaneWidths(broken((s) => { volume(s, 'a1-terrace').centre[2] -= 2 })).join('\n'), /a1-terrace has no walkable floor/)
})

test('camera clearance: a roof lower than 6 m over a walkable place is reported', () => {
  assert.deepEqual(
    checkClearance(broken((s) => { volume(s, 'solar-canopy').centre[1] -= 1 })),
    ['solar-canopy roofs b3-podium with 5 m of clearance; the minimum is 6']
  )
  // A second deck at plaza level across the trench. It is a floor, not a
  // catwalk, so the 3 m from trench floor to deck level is measured to the
  // 0.25 m deck's underside.
  const decked = broken((s) => {
    s.volumes.push({ name: 'deck', zone: 'F', kind: 'floor', level: 'plaza', centre: [10, -0.125, 21], size: [3, 0.25, 6], yaw: 0, walkable: true })
  })
  assert.deepEqual(checkClearance(decked), ['deck roofs trench-floor with 2.75 m of clearance; the minimum is 6'])
})

test('camera clearance: a short span marked as an underpass may be low, and nothing else may', () => {
  // The same deck across the trench, 3 m long, with 2.75 m under it.
  const decked = (edit) => broken((s) => {
    const deck = { name: 'deck', zone: 'F', kind: 'floor', level: 'plaza', centre: [10, -0.125, 21], size: [3, 0.25, 6], yaw: 0, walkable: true, underpass: true }
    edit(deck)
    s.volumes.push(deck)
  })
  assert.deepEqual(checkClearance(decked(() => {})), [])
  // Only `true` marks one.
  assert.equal(checkClearance(decked((deck) => { deck.underpass = 'yes' })).length, 1)
  // Too long: 4 m of deck is said so, and is held to the 6 m again.
  assert.deepEqual(checkClearance(decked((deck) => { deck.size[0] = 4 })), [
    'deck is marked as an underpass but is 4 m long; the limit is 3, so it is held to 6 m of clearance',
    'deck roofs trench-floor with 2.75 m of clearance; the minimum is 6',
  ])
  // Too low: a 1 m thick deck leaves 2 m, which is the capsule and no air.
  const low = decked((deck) => {
    deck.size[1] = 1
    deck.centre[1] = -0.5
  })
  assert.deepEqual(checkClearance(low), ['deck roofs trench-floor with 2 m of clearance; the minimum is 2.5'])
  // The 2.5 m is to the underside for a catwalk deck too. The spur marked as
  // an underpass over a dais 3.5 m tall: 2.5 m to the deck level, 2.25 m of air.
  const dais = broken((s) => {
    s.volumes.push({ name: 'dais', zone: 'C', kind: 'floor', level: 'plaza', centre: [22, 1.75, 0], size: [2, 3.5, 2], yaw: 0, walkable: true })
    volume(s, 'k-spur').underpass = true
  })
  assert.deepEqual(checkClearance(dais), ['k-spur roofs dais with 2.25 m of clearance; the minimum is 2.5'])
})

test('camera clearance: a prop hung on a wall is a roof too', () => {
  // The AC units in the alley hang at 7 m. Lowered to 4.6 m, one is above the
  // 4.5 m the lane keeps clear and below the 6 m the camera needs.
  const hung = sump.props.findIndex((p) => p.kind === 'ac-unit' && p.position[1] === 7)
  const problems = checkClearance(broken((s) => { s.props[hung].position[1] = 4.6 }))
  assert.deepEqual(problems, [`ac-unit #${hung} roofs north-floor with 4.6 m of clearance; the minimum is 6`])
})

test('camera clearance: only a catwalk deck is measured to its walking surface', () => {
  // A terrace slab 6 m thick with its top at +9 m. It is walkable, but it is
  // not a thin deck: its underside hangs 3 m over the alley terrace.
  const slab = { name: 'slab', zone: 'G', kind: 'floor', level: 'roof', centre: [-40, 6, 26], size: [6, 6, 4], yaw: 0, walkable: true }
  assert.deepEqual(checkClearance(broken((s) => { s.volumes.push(slab) })), ['slab roofs north-floor with 3 m of clearance; the minimum is 6'])
  // Nor is a catwalk that is not thin: the deck over the alley made 3 m thick,
  // its walking surface still at +6 m, hangs 3 m over the terrace.
  const thick = broken((s) => {
    volume(s, 'k-alley').size[1] = 3
    volume(s, 'k-alley').centre[1] = 4.5
  })
  assert.deepEqual(checkCatwalk(thick), [])
  assert.deepEqual(checkClearance(thick), ['k-alley roofs north-floor with 3 m of clearance; the minimum is 6'])
})

test('catwalk deck: a deck off the +6 m level or under 2 m wide is reported', () => {
  assert.match(checkCatwalk(broken((s) => { volume(s, 'k-spur').size[2] = 1.5 })).join('\n'), /k-spur is 1.5 m wide/)
  assert.match(checkCatwalk(broken((s) => { volume(s, 'k-yard').centre[1] -= 1 })).join('\n'), /k-yard has its deck at 5 m/)
  // The balcony is a ring round the stack: what counts is its rim, not the
  // 13 m of the disc. A stack 10 m across leaves a rim of 1.5 m.
  assert.match(checkCatwalk(broken((s) => { volume(s, 'root-stack').size = [10, 25, 10] })).join('\n'), /root-balcony is 1.5 m wide/)
})

test('spawns: a spawn inside the stack, off the floor or hard against a wall is reported', () => {
  assert.match(checkSpawns(broken((s) => { s.spawns[0].position = [0, -1, 0] })).join('\n'), /spawn-n .* not on a walkable surface/)
  // At plaza height over the sunken court: a metre of air under the feet.
  assert.match(checkSpawns(broken((s) => { s.spawns[0].position[1] = 0 })).join('\n'), /spawn-n .* not on a walkable surface/)
  assert.match(checkSpawns(broken((s) => { s.spawns[0].position[1] = -0.8 })).join('\n'), /spawn-n is at y -0.8 but the surface there is at -1/)
  // 0.25 m from the stack: on the floor, but the 1 m wide capsule does not fit.
  assert.match(checkSpawns(broken((s) => { s.spawns[0].position = [0, -1, 4.25] })).join('\n'), /spawn-n .* room to stand/)
})

test('spawns: on a ramp, the surface is the ramp\'s height at the spawn itself, not at the cell centre', () => {
  // R1 climbs 6 m in 15 m from x = 13, so at x = 20.1 it is 0.4 * 7.1 = 2.84 m
  // up. The centre of that cell is at x = 20.25, where the ramp is at 2.9.
  assert.deepEqual(checkSpawns(broken((s) => { s.spawns[0].position = [20.1, 2.84, -20.5] })), [])
  assert.deepEqual(checkSpawns(broken((s) => { s.spawns[0].position = [20.1, 2.9, -20.5] })), ['spawn-n is at y 2.9 but the surface there is at 2.84'])
  // And a landmark typed to two decimals on the same ramp is still walked to.
  assert.deepEqual(checkReachable(broken((s) => { s.landmarks[0].position = [20.1, 2.84, -20.5] })), [])
})

test('spawns: at the foot of a ramp the surface is the ramp, not the floor it stands on', () => {
  // R1 stands on the plaza floor. At x = 13.4 it is 0.4 * 0.4 = 0.16 m up, so
  // the floor under it is still within a step of the spawn; it is also buried.
  assert.deepEqual(checkSpawns(broken((s) => { s.spawns[0].position = [13.4, 0.16, -20.5] })), [])
  assert.deepEqual(checkSpawns(broken((s) => { s.spawns[0].position = [13.4, 0, -20.5] })), ['spawn-n is at y 0 but the surface there is at 0.16'])
  // A landmark there stands on the ramp, and the ramp is walked onto from the floor.
  assert.deepEqual(checkReachable(broken((s) => { s.landmarks[0].position = [13.4, 0.16, -20.5] })), [])
})

test('reachable: walling off the alley mouth cuts off the alley and the yard, and nothing else', () => {
  const walled = broken((s) => {
    s.volumes.push({ name: 'plug', zone: 'A1', kind: 'wall', level: 'plaza', centre: [0, 2, 28.5], size: [4, 4, 1], yaw: 0 })
  })
  assert.deepEqual(checkReachable(walled).map((p) => p.split(' ')[0]), ['alley-mouth', 'ladder-to-nowhere', 'vending-shrine'])
})

test('reachable: without its ramps the trench can only be fallen into, which does not count', () => {
  const problems = checkReachable(broken((s) => { s.ramps = s.ramps.filter((r) => r.zone !== 'T') }))
  // The first of the two stood on the west ramp, so now it stands on nothing.
  assert.deepEqual(problems.map((p) => p.split(' ')[0]), ['trench-under-catwalk', 'under-footbridge'])
})

test('routes: a causeway in place of the span, or a pier under it, stops the trench being a way through', () => {
  const causeway = broken((s) => {
    Object.assign(volume(s, 'footbridge'), { centre: [0, -2, 21], size: [3, 4, 6] })
  })
  const blocked = ['route trench-through: trench-ramp-top-east cannot be walked to from trench-ramp-top-west on the surfaces of zone T']
  assert.deepEqual(checkRoutes(causeway), blocked)
  // A pier that leaves half a metre either side: a point would pass, the 1 m wide player does not.
  const pier = broken((s) => {
    s.volumes.push({ name: 'pier', zone: 'F', kind: 'structure', level: 'trench', centre: [0, -1.625, 21], size: [1, 2.75, 5], yaw: 0 })
  })
  assert.deepEqual(checkRoutes(pier), blocked)
  // A slimmer pier in the middle leaves 2.5 m either side, and the way is open.
  assert.deepEqual(checkRoutes(broken((s) => {
    s.volumes.push({ name: 'pier', zone: 'F', kind: 'structure', level: 'trench', centre: [0, -1.625, 21], size: [1, 2.75, 1], yaw: 0 })
  })), [])
  // Both trench halves stay reachable behind the causeway, which is why reachability was not enough.
  assert.deepEqual(checkReachable(causeway).filter((p) => !p.startsWith('under-footbridge')), [])
})

test('reachable: a gap narrower than the capsule is not a way through', () => {
  // Two walls leave a 0.5 m slot in the alley mouth: a point would pass, a 1 m wide player does not.
  const slotted = broken((s) => {
    s.volumes.push({ name: 'plug-a', zone: 'A1', kind: 'wall', level: 'plaza', centre: [1, 2, 28.5], size: [2, 4, 1], yaw: 0 })
    s.volumes.push({ name: 'plug-b', zone: 'A1', kind: 'wall', level: 'plaza', centre: [-1.25, 2, 28.5], size: [1.5, 4, 1], yaw: 0 })
  })
  assert.match(checkReachable(slotted).join('\n'), /ladder-to-nowhere .* cannot be walked to/)
})

test('falls: without the east wall every ground slab that reaches the east edge opens onto nothing', () => {
  const problems = checkFalls(broken((s) => { s.volumes = s.volumes.filter((v) => v.name !== 'wall-east') }))
  assert.deepEqual(problems.map((p) => p.split(' lands on nothing')[0]), ['a fall from plaza-floor', 'a fall from trench-landing-east', 'a fall from north-floor'])
})

test('falls: a hole in the ground under the catwalk is reported, the south edge is not', () => {
  // Shorten the plaza floor so it stops 2 m short of the west wall.
  const problems = checkFalls(broken((s) => {
    const floor = volume(s, 'plaza-floor')
    floor.centre[0] -= 5
    floor.size[0] -= 10
  }))
  assert.match(problems.join('\n'), /a fall from plaza-floor lands on nothing/)
  assert.match(problems.join('\n'), /a fall from k-market lands on nothing/)
})

test('camera viewpoints: a yaw with the wrong sign, and a camera inside a building, are reported', () => {
  assert.match(checkCameras(broken((s) => { point(s, 'market-gap-view').yaw = 90 * DEG })).join('\n'), /market-gap-view faces 180 degrees away from root-stack/)
  assert.match(checkCameras(broken((s) => { point(s, 'spawn-view').position = [20, 10, 40] })).join('\n'), /spawn-view is inside b1/)
  // Turned 60 degrees off its target: past the 45 degrees that half a picture is wide.
  assert.match(checkCameras(broken((s) => { point(s, 'market-gap-view').yaw = -30 * DEG })).join('\n'), /market-gap-view faces 60 degrees away from root-stack/)
})

// --- 3. The geometry underneath, on scenes small enough to check by hand ----

test('yaw: a box turned +90 degrees lies along X, and a ramp\'s outline runs from start to end', () => {
  const xs = (outline) => corners(outline).map(([x]) => Math.round(x * 1000) / 1000).sort((a, b) => a - b)
  const zs = (outline) => corners(outline).map(([, z]) => Math.round(z * 1000) / 1000).sort((a, b) => a - b)
  // 2 m wide, 6 m deep (local Z). At yaw +90 degrees local +Z is world +X.
  const box = volumeOutline({ centre: [0, 0, 0], size: [2, 1, 6], yaw: 90 * DEG })
  assert.deepEqual(xs(box), [-3, -3, 3, 3])
  assert.deepEqual(zs(box), [-1, -1, 1, 1])
  const ramp = rampOutline({ start: [0, 0, 0], end: [10, 5, 0], width: 2 })
  assert.deepEqual(xs(ramp), [0, 0, 10, 10])
  assert.deepEqual(zs(ramp), [-1, -1, 1, 1])
})

test('yaw: a positive yaw turns local +Z from north toward +X, for the outline and for the grid', () => {
  // A wall 8 m long and 0.5 m thick, centred on (5, 5) and turned +30
  // degrees. Its long axis is local Z, so its far end is at
  // (5, 5) + 4 (sin 30, cos 30) = (7, 8.46). Turned the other way it would
  // end at (3, 8.46); a 90 degree turn cannot tell the two apart.
  const scene = twoFloors(0)
  scene.volumes.push({ name: 'wall', zone: 'A', kind: 'wall', level: 'plaza', centre: [5, 2, 5], size: [0.5, 4, 8], yaw: 30 * DEG })
  const northernmost = corners(volumeOutline(scene.volumes[2])).reduce((a, b) => (b[1] > a[1] ? b : a))
  assert.ok(Math.abs(northernmost[0] - 6.78) < 0.01 && Math.abs(northernmost[1] - 8.59) < 0.01, `${northernmost}`)
  // The grid agrees: a point on that axis is inside the wall, its mirror image stands free.
  scene.spawns = [{ name: 'in-wall', position: [6.5, 0, 7.6], yaw: 0 }, { name: 'mirror', position: [3.5, 0, 7.6], yaw: 0 }]
  assert.deepEqual(checkSpawns(scene).map((p) => p.split(' ')[0]), ['in-wall'])
})

/** Two floors side by side on a 10 m square: `low` at 0 and `high` at `step`. */
function twoFloors(step) {
  return {
    site: { min: [0, -1, 0], max: [10, 10, 10] },
    levels: { plaza: 0 },
    zones: { A: 'test' },
    volumes: [
      { name: 'low', zone: 'A', kind: 'floor', level: 'plaza', centre: [2.5, -0.5, 5], size: [5, 1, 10], yaw: 0, walkable: true },
      { name: 'high', zone: 'A', kind: 'floor', level: 'plaza', centre: [7.5, (step - 1) / 2, 5], size: [5, 1 + step, 10], yaw: 0, walkable: true },
    ],
    ramps: [],
    props: [],
    propKinds: {},
    cameras: [],
    spawns: [{ name: 'start', position: [2.5, 0, 5], yaw: 0 }],
    landmarks: [{ name: 'goal', zone: 'A', position: [7.5, step, 5] }],
  }
}

test('steps: 0.35 m is climbed, 0.4 m is a wall, and a ramp gets over it', () => {
  assert.equal(RULES.stepHeight, 0.35)
  assert.deepEqual(checkReachable(twoFloors(0.35)), [])
  assert.deepEqual(checkReachable(twoFloors(0.4)), ['goal at (7.5, 0.4, 5) cannot be walked to from start'])

  // A 3 m ledge, then the same ledge with a 30 degree ramp cut diagonally up to it.
  const ledge = twoFloors(3)
  assert.equal(checkReachable(ledge).length, 1)
  ledge.volumes[0].size[0] = 3 // the low floor now ends at x = 3 ...
  ledge.volumes[0].centre[0] = 1.5
  ledge.volumes[1].size[0] = 2 // ... and the high one starts at x = 8
  ledge.volumes[1].centre[0] = 9
  ledge.landmarks[0].position[0] = 9
  ledge.ramps.push({ name: 'up', zone: 'A', kind: 'ramp', from: 'plaza', to: 'plaza', start: [3, 0, 2], end: [8, 3, 4.3], width: 2 })
  assert.deepEqual(checkRampSlopes(ledge), [])
  assert.deepEqual(checkReachable(ledge), [])
})

test('routes: a route is walked on the surfaces of its own zone, from one landmark to the other', () => {
  const scene = twoFloors(0)
  scene.landmarks.push({ name: 'origin', zone: 'A', position: [2.5, 0, 5] })
  scene.routes = [{ name: 'across', zone: 'A', from: 'origin', to: 'goal' }]
  assert.deepEqual(checkRoutes(scene), [])
  // Give the far floor to another zone: the goal is as reachable as before,
  // but the way to it is no longer a route through A.
  scene.zones.B = 'the other side'
  scene.volumes[1].zone = 'B'
  assert.deepEqual(checkReachable(scene), [])
  assert.deepEqual(checkRoutes(scene), ['route across: goal cannot be walked to from origin on the surfaces of zone A'])
  // An end that is in mid-air.
  scene.landmarks[0].position[1] = 5
  assert.deepEqual(checkRoutes(scene), ['route across: goal at (7.5, 5, 5) is not on a walkable surface with room to stand'])
  // Ends and zones that do not exist are for the names rule.
  scene.routes = [{ name: 'across', zone: 'Z', from: 'origin', to: 'nowhere' }]
  assert.deepEqual(checkNames(scene), ['route across: zone "Z" is not in zones', 'route across: "nowhere" is not a landmark'])
  assert.deepEqual(checkRoutes(scene), [])
})

test('falls: an island with no walls falls off three sides; the south side is the permitted void', () => {
  const island = twoFloors(0)
  const problems = checkFalls(island)
  assert.equal(problems.length, 2) // one line per surface
  // Each floor is 5 m by 10 m: 10 m of outer side edge (20 cells) and 5 m of
  // north edge (10 cells). Its 5 m of south edge is not counted.
  assert.match(problems[0], /a fall from low lands on nothing \(30 edge cells/)
  assert.match(problems[1], /a fall from high lands on nothing \(30 edge cells/)
  // checkBlockout is every rule in one call, keyed by the rule's name.
  const all = checkBlockout(island)
  assert.deepEqual(Object.keys(all), Object.keys(checks))
  assert.deepEqual(all['falls land on something'], problems)
  assert.deepEqual(all['ramp slopes'], [])
})
