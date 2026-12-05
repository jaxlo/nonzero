#!/usr/bin/env node
// Take a screenshot of a page in headless Firefox, so that work on the client
// can be LOOKED AT from a terminal (by a person, a script or an LLM agent).
//
//   node scripts/shot.mjs --url <url> --out <file.png> [--wait <ms>] [--size <W>x<H>]
//
// It writes two files:
//
//   <file.png>   what the page showed: the WebGL canvas AND the DOM on top of
//                it (HUD, panels), exactly as composited by the browser
//   <file.json>  what cannot be seen in a picture:
//                  errors   console.error calls and uncaught exceptions,
//                           which is where a shader that fails to compile or a
//                           module that fails to load shows up
//                  console  every other console line, prefixed with its level
//                  state    the result of window.debugState(), if the page
//                           defines it (the game does with ?debug, see
//                           src/client/debug.js), else null
//
// How it works
// ------------
// Firefox is started with its own throwaway profile and --remote-debugging-port,
// which makes it listen for WebDriver BiDi: a W3C standard protocol of JSON
// messages over a WebSocket (https://w3c.github.io/webdriver-bidi/). Seven
// commands are all this needs: open a session, subscribe to log entries,
// find the tab, size its viewport, navigate it, evaluate one expression,
// take the screenshot.
//
// Why not the simpler `firefox --screenshot`? It fires as soon as the page
// has loaded, before the game has connected or moved, and it cannot report
// console errors. Why not have the page upload its own canvas? Then the
// picture would lack the DOM, the client would carry upload code, and a page
// too broken to run that code would report nothing, which is exactly when a
// report is needed. Driving the browser from outside needs no cooperation
// from the page at all, so it works on any URL.
//
// Safety, because the maintainer's own Firefox may be running on this machine:
// --no-remote keeps this instance from talking to it, the profile is a fresh
// temporary directory that is deleted afterwards, and the only process ever
// signalled is the one spawned here, by its handle. Port 0 lets the OS pick a
// free debugging port, so several of these can run at the same time.
//
// No dependencies: Node's built-in WebSocket client (Node 22+) speaks to Firefox.
// The binary is `firefox` from the PATH; set FIREFOX to use another one.

import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const USAGE = 'usage: node scripts/shot.mjs --url <url> --out <file.png> [--wait <ms>] [--size <W>x<H>]'

// How long any single step (Firefox starting, one protocol command, the page
// load) may take before the run is abandoned. Generous, because a cold start
// on a busy machine takes seconds, but finite, because this runs unattended.
const STEP_TIMEOUT_MS = 30_000

/**
 * Parse the command line. Exported (and free of side effects) so it can be
 * tested without a browser.
 *
 * @param {string[]} argv  arguments after the script name
 * @returns {{ url: string, out: string, waitMs: number, width: number, height: number }}
 */
export function parseArgs(argv) {
  const opts = { url: '', out: '', wait: '3000', size: '1280x720' }
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '')
    if (!argv[i].startsWith('--') || !(name in opts)) throw new Error(`unknown argument "${argv[i]}"\n${USAGE}`)
    if (argv[i + 1] === undefined) throw new Error(`${argv[i]} needs a value\n${USAGE}`)
    opts[name] = argv[i + 1]
  }
  if (!opts.url || !opts.out) throw new Error(`--url and --out are required\n${USAGE}`)
  if (!opts.out.endsWith('.png')) throw new Error('--out must end in .png (the report is written next to it as .json)')

  const waitMs = Number(opts.wait)
  if (!Number.isFinite(waitMs) || waitMs < 0) throw new Error(`--wait must be a number of milliseconds, got "${opts.wait}"`)
  const size = /^(\d+)x(\d+)$/.exec(opts.size)
  if (!size) throw new Error(`--size must look like 1280x720, got "${opts.size}"`)

  return { url: opts.url, out: opts.out, waitMs, width: Number(size[1]), height: Number(size[2]) }
}

/** Reject if `promise` has not settled within STEP_TIMEOUT_MS. */
function withTimeout(promise, what) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), STEP_TIMEOUT_MS)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Wait for Firefox to announce its BiDi endpoint. It prints
 * "WebDriver BiDi listening on ws://127.0.0.1:<port>" on stderr once ready.
 */
function bidiAddress(firefox) {
  return new Promise((resolve, reject) => {
    let stderr = ''
    firefox.stderr.on('data', (chunk) => {
      stderr += chunk
      const match = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(stderr)
      if (match) resolve(match[1])
    })
    firefox.on('error', (err) => reject(new Error(`could not start Firefox: ${err.message}`)))
    firefox.on('exit', (code) => reject(new Error(`Firefox exited early (code ${code}):\n${stderr}`)))
  })
}

/**
 * A minimal WebDriver BiDi client: send(method, params) resolves with the
 * command's result, and every event Firefox pushes goes to onEvent.
 * Commands and their replies are matched by a numeric id.
 */
async function connectBidi(address, onEvent) {
  const ws = new WebSocket(`${address}/session`)
  await withTimeout(new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(new Error(`could not connect to ${address}`))
  }), 'the BiDi connection')

  const pending = new Map() // id -> { resolve, reject }
  let nextId = 1
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.type === 'event') return onEvent(msg)
    const waiter = pending.get(msg.id)
    if (!waiter) return
    pending.delete(msg.id)
    if (msg.type === 'success') waiter.resolve(msg.result)
    else waiter.reject(new Error(`${msg.error}: ${msg.message}`))
  }

  return {
    send(method, params) {
      const id = nextId++
      const reply = new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
      ws.send(JSON.stringify({ id, method, params }))
      return withTimeout(reply, method)
    },
    close() { ws.close() },
  }
}

async function main() {
  const { url, out, waitMs, width, height } = parseArgs(process.argv.slice(2))
  const started = Date.now()

  const profile = await mkdtemp(path.join(tmpdir(), 'nonzero-shot-'))
  const firefox = spawn(process.env.FIREFOX || 'firefox', [
    '--headless', '--no-remote', '--profile', profile,
    '--remote-debugging-port', '0', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  // 'error' instead of 'exit' is what a Firefox that could not be started emits.
  const exited = new Promise((resolve) => firefox.once('exit', resolve).once('error', resolve))

  // Stop OUR Firefox (by handle, never by name) and remove its profile.
  // SIGTERM lets it shut its child processes down; SIGKILL is the fallback.
  async function cleanUp() {
    firefox.kill('SIGTERM')
    const hung = setTimeout(() => firefox.kill('SIGKILL'), 5000)
    await exited
    clearTimeout(hung)
    await rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => cleanUp().finally(() => process.exit(1)))
  }

  try {
    const errors = []
    const consoleLines = []
    const bidi = await connectBidi(await withTimeout(bidiAddress(firefox), 'Firefox to start'), (event) => {
      if (event.method !== 'log.entryAdded') return
      const { level, text } = event.params
      if (level === 'error') errors.push(text)
      else consoleLines.push(`${level}: ${text}`)
    })

    await bidi.send('session.new', { capabilities: {} })
    await bidi.send('session.subscribe', { events: ['log.entryAdded'] })
    const tree = await bidi.send('browsingContext.getTree', {})
    const context = tree.contexts[0].context
    // The viewport is set here rather than with --window-size, which is not
    // exact: the headless window keeps room for browser chrome.
    await bidi.send('browsingContext.setViewport', { context, viewport: { width, height } })
    // 'complete' = wait for the load event. The game keeps running after it;
    // --wait is how long to let it run before looking.
    await bidi.send('browsingContext.navigate', { context, url, wait: 'complete' })
    await sleep(waitMs)

    // State first, picture second: reading the state takes a millisecond,
    // the screenshot a few hundred, so this order keeps the two closest to
    // the same moment. The state travels as a JSON string so that whatever
    // the page returns arrives as plain data, and a page without the hook
    // yields null.
    const evaluated = await bidi.send('script.evaluate', {
      expression: 'typeof window.debugState === "function" ? JSON.stringify(window.debugState()) : "null"',
      target: { context },
      awaitPromise: false,
    })
    const shot = await bidi.send('browsingContext.captureScreenshot', { context })
    bidi.close()

    let state = null
    if (evaluated.type === 'success') state = JSON.parse(evaluated.result.value)
    else errors.push(`debugState() threw: ${evaluated.exceptionDetails.text}`)

    const jsonPath = out.replace(/\.png$/, '.json')
    await mkdir(path.dirname(path.resolve(out)), { recursive: true })
    await writeFile(out, Buffer.from(shot.data, 'base64'))
    const report = { url, width, height, waitMs, tookMs: Date.now() - started, errors, console: consoleLines, state }
    await writeFile(jsonPath, JSON.stringify(report, null, 2) + '\n')

    console.log(`wrote ${out} and ${jsonPath} in ${report.tookMs} ms`)
    console.log(errors.length === 0 ? 'page errors: none' : `page errors (${errors.length}):\n  ${errors.join('\n  ')}`)
  } finally {
    await cleanUp()
  }
}

// Run only when executed directly, not when a test imports parseArgs.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`shot failed: ${err.message}`)
    process.exitCode = 1
  })
}
