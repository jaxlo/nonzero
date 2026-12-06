// The street cleaner's route (client/movers.js, design.md D31): a pure
// function of the server time that every client evaluates alike. These
// tests hold it to what D31 asks: it never jumps, it loops, it drives at
// about 1.5 m/s and slows to turn smoothly at the corners.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildColormap } from '../src/bake/colormap.js'
import { createFeatures } from '../src/client/features.js'
import { CRUISE_SPEED, TURN_RADIUS, TURN_SPEED, createRoute, registerMovers, routeCorners } from '../src/client/movers.js'
import { registerWorld } from '../src/client/world.js'
import { createLightUniforms } from '../src/client/world-material.js'
import { encodeColormap } from '../src/shared/colormap-format.js'
import { encodeMesh } from '../src/shared/mesh-format.js'
import { boxMesh } from './helpers/box-mesh.js'
import { SAMPLE_PALETTE } from './helpers/sample-palette.js'

// The Sump's lane loop (scenes/sump/SO.js).
const SQUARE = [
  { x: 16, y: 0, z: -16 }, { x: 16, y: 0, z: 16 }, { x: -16, y: 0, z: 16 }, { x: -16, y: 0, z: -16 },
]
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle))

test('the route is continuous: no jump in place, heading or speed, across the loop point too', () => {
  const route = createRoute(SQUARE)
  const dt = 0.01
  let previous = route.at(-dt)
  for (let t = 0; t <= route.period + 1; t += dt) {
    const pose = route.at(t)
    const moved = Math.hypot(pose.x - previous.x, pose.z - previous.z)
    assert.ok(moved <= CRUISE_SPEED * dt + 1e-9, `moved ${moved} m in ${dt} s at t = ${t}`)
    assert.ok(moved >= TURN_SPEED * dt * 0.999, `stalled at t = ${t}`)
    // An arc of radius r turns the heading by speed / r radians a second.
    assert.ok(Math.abs(wrap(pose.yaw - previous.yaw)) <= (TURN_SPEED / TURN_RADIUS) * dt + 1e-9, `heading jumped at t = ${t}`)
    assert.ok(Math.abs(pose.speed - previous.speed) <= 0.5 * dt + 1e-9, `speed jumped at t = ${t}`)
    assert.equal(pose.y, 0)
    previous = pose
  }
})

test('the route loops with its period, for any time, negative too', () => {
  const route = createRoute(SQUARE)
  for (const t of [0, 3.3, 17, 41.7, -5, 1e6 + 0.25]) {
    const a = route.at(t)
    const b = route.at(t + route.period)
    for (const key of ['x', 'z', 'speed']) assert.ok(Math.abs(a[key] - b[key]) < 1e-6, `${key} at ${t}`)
    assert.ok(Math.abs(wrap(a.yaw - b.yaw)) < 1e-6)
  }
  // Four sides of 32 m less the arcs' cuts, at up to 1.5 m/s: a lap of
  // somewhat more than 128 / 1.5 = 85 s.
  assert.ok(route.period > 85 && route.period < 110, `period ${route.period}`)
})

test('it slows to turn at a corner, turns on an arc, and cruises in the middle of a side', () => {
  const route = createRoute(SQUARE)
  let closest = { distance: Infinity }
  let fastest = 0
  for (let t = 0; t < route.period; t += 0.01) {
    const pose = route.at(t)
    fastest = Math.max(fastest, pose.speed)
    const distance = Math.hypot(pose.x - 16, pose.z - 16)
    if (distance < closest.distance) closest = { distance, pose }
  }
  assert.ok(Math.abs(fastest - CRUISE_SPEED) < 1e-9)
  // Nearest the corner (16, 16) it is in the middle of the arc: the arc's
  // middle is r (sqrt 2 - 1) from the corner, at the turn speed, heading
  // half way from +Z (north) to -X (east along the north side).
  assert.ok(Math.abs(closest.distance - TURN_RADIUS * (Math.SQRT2 - 1)) < 0.01, `${closest.distance}`)
  assert.equal(closest.pose.speed, TURN_SPEED)
  assert.ok(Math.abs(wrap(closest.pose.yaw - (-Math.PI / 4))) < 0.01, `${closest.pose.yaw}`)
  // The middle of the west side, (16, 0): cruising north.
  const middle = Array.from({ length: 10000 }, (_, i) => route.at((i / 10000) * route.period))
    .reduce((best, pose) => (Math.hypot(pose.x - 16, pose.z) < Math.hypot(best.x - 16, best.z) ? pose : best))
  assert.equal(middle.speed, CRUISE_SPEED)
  assert.ok(Math.abs(wrap(middle.yaw)) < 1e-9)
})

test('the corners come from the named points, in order, or there is no route', () => {
  const points = Object.fromEntries(SQUARE.map((p, i) => [`robot-route-${i}`, p]))
  assert.deepEqual(routeCorners({ ...points, 'ball-spot': { x: 0, y: 0, z: 0 } }), SQUARE)
  assert.equal(routeCorners({ 'robot-route-0': SQUARE[0], 'robot-route-1': SQUARE[1] }), null)
  assert.equal(routeCorners(undefined), null)
})

test('the ball and the robot are drawn where they are, lit like the world, the robot with its halos', async (t) => {
  // A robot that is a box with a neon side (one light, one halo) and a ball
  // that is a box, against a real world on a fake fetch (as test/world.test.js).
  const neon = SAMPLE_PALETTE.findIndex((entry) => entry.name === 'neon.magenta')
  const robotMesh = boxMesh([0.1, 0, 0.1], [0.9, 1, 0.9]) // inside one 2 m halo cluster
  robotMesh.materials.fill(neon, 0, 2)
  const files = {
    '/baked/colormap.bin': encodeColormap(buildColormap(SAMPLE_PALETTE)),
    '/baked/scenes/testyard.mesh.bin': encodeMesh(boxMesh([-1, -1, -1], [1, 0, 1])),
    '/baked/props/street-cleaner.mesh.bin': encodeMesh(robotMesh),
    '/baked/props/soccer-ball.mesh.bin': encodeMesh(boxMesh([-0.1, -0.1, -0.1], [0.1, 0.1, 0.1])),
  }
  t.mock.method(globalThis, 'fetch', async (url) => (
    files[url]
      ? new Response(files[url], { headers: { 'content-type': 'application/octet-stream' } })
      : new Response('Not found', { status: 404 })
  ))
  const listeners = []
  let ballNow = null
  const context = {
    features: createFeatures(''),
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    clock: { isSynced: () => true, serverNow: () => 1000.5 },
    onFrame: (listener) => { listeners.push(listener) },
    floor: new THREE.Group(),
    dayStart: () => 0,
    levelName: 'testyard',
    avatars: { lighting: createLightUniforms(), litMaterial: null },
    ball: { current: () => ballNow },
    level: { points: Object.fromEntries(SQUARE.map((p, i) => [`robot-route-${i}`, p])) },
  }
  const world = registerWorld(context)
  const movers = registerMovers({ ...context, world })
  await movers.loaded
  const frame = () => { for (const listener of listeners) listener({ frameMs: 16 }) }
  // The robot carries its halos; the ball is the other mesh of its material.
  const robot = context.scene.children.find((child) => child.children.length > 0)
  const ball = context.scene.children.find((child) => child !== robot && child.material === robot.material)

  frame()
  const pose = createRoute(SQUARE).at(1000.5)
  assert.deepEqual([robot.position.x, robot.position.z], [pose.x, pose.z])
  assert.ok(robot.visible)
  // Turned to its heading: its +Z is the way it drives.
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(robot.quaternion)
  assert.ok(Math.abs(front.x - Math.sin(pose.yaw)) < 1e-6 && Math.abs(front.z - Math.cos(pose.yaw)) < 1e-6)
  assert.equal(robot.children[0].geometry.instanceCount, 1, 'the neon side has its halo, riding on the robot')

  assert.equal(ball.visible, false, 'no ball before the first state')
  ballNow = { x: 1, y: 2, z: 3, qx: 0, qy: 0, qz: 0, qw: 1 }
  frame()
  assert.ok(ball.visible)
  assert.deepEqual(ball.position.toArray(), [1, 2, 3])

  // One material, on the world's light, following the world's modes.
  assert.equal(robot.material.uniforms.lightDirection, context.avatars.lighting.lightDirection)
  context.features.set('lighting', 'multiply')
  context.features.set('fog', false)
  assert.deepEqual([robot.material.defines.LIGHTING, robot.material.defines.FOG], [1, 0])
  assert.equal(robot.children[0].material.defines.FOG, 0)
  assert.deepEqual(movers.debugState().robot, pose)
})
