// Shared input sampling and serialization format.
//
// Per netcode.md §2:
//   "Sample input every fixed tick, not every render frame"
//   "Never send raw mouse deltas as 'state' — send discrete input commands"
//
// For step 1 (no networking) this is used by both the client (keyboard)
// and the server (test input) to produce a uniform InputSnapshot that
// gets applied to the physics world at each fixed tick.

import { MOVEMENT_SPEED, IMPULSE_MULTIPLIER, FIXED_DT } from './constants.js'

/**
 * A snapshot of discrete input for a single fixed tick.
 * @typedef {Object} InputSnapshot
 * @property {number} tick         — the fixed-tick index this input belongs to
 * @property {boolean} forward     — W
 * @property {boolean} backward    — S
 * @property {boolean} left        — A
 * @property {boolean} right       — D
 * @property {number} yaw          — horizontal facing angle (radians)
 * @property {number} pitch        — vertical facing angle (radians)
 */

/**
 * Create an empty (all-false) input snapshot.
 * @param {number} tick
 * @returns {InputSnapshot}
 */
export function createEmptyInput(tick = 0) {
  return {
    tick,
    forward: false,
    backward: false,
    left: false,
    right: false,
    yaw: 0,
    pitch: 0,
  }
}

/**
 * Convert an InputSnapshot into a movement impulse vector (x, z) that can
 * be applied to a Rapier rigid body.
 *
 * The yaw rotation is applied so that "forward" always means "in the
 * direction the player is currently facing", matching the Three.js
 * convention used in the original code.
 *
 * @param {InputSnapshot} input
 * @returns {{x: number, z: number}}  — impulse vector (y is handled by gravity)
 */
export function inputToImpulse(input) {
  let moveX = 0
  let moveZ = 0

  if (input.forward) moveZ += 1
  if (input.backward) moveZ -= 1
  if (input.left) moveX -= 1
  if (input.right) moveX += 1

  // Normalize diagonal movement
  const lenSq = moveX * moveX + moveZ * moveZ
  if (lenSq > 0) {
    const len = Math.sqrt(lenSq)
    moveX /= len
    moveZ /= len
  }

  // Rotate the local movement vector into world space.
  //
  // Three.js uses a right-handed coordinate system. With the player's
  // forward = (sin(yaw), 0, cos(yaw)) and up = +Y, the player's *right* is
  //   right = forward × up = (-cos(yaw), 0, sin(yaw))
  // i.e. at yaw=0 (forward = +Z) the player's right is -X, NOT +X.
  //
  // So the local movement frame is (right=-X, forward=+Z). Mapping the
  // input intent (moveX = "right", moveZ = "forward") into that local
  // frame gives the local vector (-moveX, moveZ), which we then rotate
  // by yaw around the Y axis:
  //   worldX = (-moveX)·cos + moveZ·sin  =  moveZ·sin - moveX·cos
  //   worldZ = -(-moveX)·sin + moveZ·cos =  moveX·sin + moveZ·cos
  //
  // Using the previous (left-handed) convention here caused A/D to be
  // reversed at yaw 0/π and W/S to be reversed at yaw ±π/2.
  const sinYaw = Math.sin(input.yaw)
  const cosYaw = Math.cos(input.yaw)
  const rotatedX = moveZ * sinYaw - moveX * cosYaw
  const rotatedZ = moveX * sinYaw + moveZ * cosYaw

  // Scale by speed, fixed dt, and impulse multiplier — identical on both sides
  const scale = MOVEMENT_SPEED * FIXED_DT * IMPULSE_MULTIPLIER
  return {
    x: rotatedX * scale,
    z: rotatedZ * scale,
  }
}
