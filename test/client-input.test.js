// Tests for the client input module using fake window/document/canvas objects
// built from Node's EventTarget. No browser needed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createInput } from '../src/client/input.js'

function fakeBrowser() {
  const win = new EventTarget()
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null })
  const canvas = Object.assign(new EventTarget(), {
    requestPointerLock() { doc.pointerLockElement = canvas; doc.dispatchEvent(new Event('pointerlockchange')) },
  })
  const key = (type, code, key = code) => win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, key }))
  const mouse = (dx, dy) => doc.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: dx, movementY: dy }))
  const unlockPointer = () => { doc.pointerLockElement = null; doc.dispatchEvent(new Event('pointerlockchange')) }
  return { win, doc, canvas, key, mouse, unlockPointer }
}

test('WASD are tracked by physical key code, independent of the character produced', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  b.key('keydown', 'KeyW', 'z') // AZERTY: the key in the W position produces "z"
  b.key('keydown', 'KeyD', 'D') // Shift held: uppercase character
  assert.deepEqual(input.sample(0), { seq: 0, forward: true, backward: false, left: false, right: true, yaw: 0, reset: false, jump: false })
  b.key('keyup', 'KeyW', 'z')
  assert.equal(input.sample(1).forward, false)
  assert.equal(input.sample(1).right, true)
  input.destroy()
})

test('losing window focus releases every held key', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  b.key('keydown', 'KeyW'); b.key('keydown', 'KeyA')
  b.win.dispatchEvent(new Event('blur'))
  const s = input.sample(0)
  assert.equal(s.forward, false)
  assert.equal(s.left, false)
  input.destroy()
})

test('leaving pointer lock (Esc) releases every held key', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  b.canvas.dispatchEvent(new Event('click'))
  assert.equal(input.isPointerLocked(), true)
  b.key('keydown', 'KeyS')
  b.unlockPointer()
  assert.equal(input.isPointerLocked(), false)
  assert.equal(input.sample(0).backward, false)
  input.destroy()
})

test('mouse movement turns the camera only while the pointer is locked, and pitch is clamped', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  b.mouse(100, 0)
  assert.equal(input.getYaw(), 0, 'ignored before lock')
  b.canvas.dispatchEvent(new Event('click'))
  b.mouse(100, 0)
  assert.ok(input.getYaw() > 0 && input.getYaw() < 2 * Math.PI, 'yaw wrapped into [0, 2PI)')
  b.mouse(0, -100000)
  assert.ok(input.getPitch() < Math.PI / 2, 'pitch clamped below vertical')
  b.mouse(0, 100000)
  assert.ok(input.getPitch() > -Math.PI / 2, 'pitch clamped above vertical')
  input.destroy()
})

test('setYaw (the facing of the spawn point, on welcome) sets the sampled yaw, wrapped into [0, 2PI)', () => {
  const input = createInput(fakeBrowser())
  input.setYaw(Math.PI)
  assert.equal(input.sample(0).yaw, Math.PI)
  input.setYaw(-Math.PI / 2)
  assert.equal(input.getYaw(), 1.5 * Math.PI)
  input.destroy()
})

test('a sample carries the live yaw at the moment it is taken', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  b.canvas.dispatchEvent(new Event('click'))
  b.mouse(50, 0)
  assert.equal(input.sample(0).yaw, input.getYaw())
  assert.notEqual(input.sample(0).yaw, 0)
  input.destroy()
})

test('pressing R requests a reset on exactly one sample; auto-repeat does not repeat it', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  b.key('keydown', 'KeyR')
  b.win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'KeyR', repeat: true }))
  b.win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'KeyR', repeat: true }))
  assert.equal(input.sample(0).reset, true, 'the first sample after the press carries the reset')
  assert.equal(input.sample(1).reset, false, 'and only that one')
  b.key('keyup', 'KeyR')
  b.key('keydown', 'KeyR')
  assert.equal(input.sample(2).reset, true, 'a new press requests a new reset')
  input.destroy()
})

test('1 and 2, on the digit row or the keypad, request an emote once per press, outside the sampled input', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  assert.equal(input.takeEmote(), null)
  b.key('keydown', 'Digit1', '!') // Shift held, or another layout: the code is what counts
  assert.equal(input.takeEmote(), 'wave')
  assert.equal(input.takeEmote(), null, 'collected once')
  b.key('keydown', 'Numpad2')
  b.win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'Numpad2', repeat: true }))
  assert.equal(input.takeEmote(), 'pushups')
  assert.equal(input.takeEmote(), null, 'auto-repeat does not repeat it')
  b.key('keydown', 'Numpad1')
  b.key('keydown', 'Digit2')
  assert.equal(input.takeEmote(), 'pushups', 'the last press wins')
  assert.deepEqual(input.sample(0), { seq: 0, forward: false, backward: false, left: false, right: false, yaw: 0, reset: false, jump: false })
  input.destroy()
})

test('pressing Space requests a jump on exactly one sample; holding it does not repeat it', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  b.key('keydown', 'Space', ' ')
  b.win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'Space', repeat: true }))
  const first = input.sample(0)
  assert.equal(first.jump, true, 'the first sample after the press carries the jump')
  assert.equal(first.reset, false, 'and no reset')
  assert.equal(input.sample(1).jump, false, 'and only that one')
  b.key('keyup', 'Space', ' ')
  b.key('keydown', 'Space', ' ')
  assert.equal(input.sample(2).jump, true, 'a new press requests a new jump')
  input.destroy()
})

test('key combinations with Ctrl, Alt or Meta are left to the browser', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  const combo = (code, mods) => b.win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code, ...mods }))
  combo('KeyR', { ctrlKey: true })  // reload, not respawn
  combo('KeyR', { metaKey: true })  // Cmd+R on macOS
  combo('KeyW', { ctrlKey: true })  // close tab, not walk
  combo('KeyD', { altKey: true })
  const s = input.sample(0)
  assert.equal(s.reset, false)
  assert.equal(s.forward, false)
  assert.equal(s.right, false)
  // A key pressed bare and released while a modifier is held is still released.
  b.key('keydown', 'KeyW')
  assert.equal(input.sample(1).forward, true)
  b.win.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyW', ctrlKey: true }))
  assert.equal(input.sample(2).forward, false, 'W must not stick')
  input.destroy()
})

test('destroy() removes the listeners', () => {
  const b = fakeBrowser()
  const input = createInput(b)
  input.destroy()
  b.key('keydown', 'KeyW')
  assert.equal(input.sample(0).forward, false)
})
