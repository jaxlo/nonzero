// Tests the PRODUCTION entry point (src/prod.js) as a real child process:
// static file serving, the WebSocket route, the baked level, and shutdown
// behaviour.
//
// It runs with PORT=0 (any free port) and a temporary dist directory, so no
// Vite build and no fixed port are needed. (PORT=0 only works because prod.js
// parses the variable explicitly; `Number(x) || 8080` would turn 0 into 8080
// and make this file collide with whatever else listens on that port.)
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { request } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { WS_PATH, LEVEL_NAME } from '../src/shared/constants.js'
import { connectTestClient } from './helpers/ws-client.js'
import { FLAT_FLOOR } from '../src/shared/physics.js'
import { writeLevelFiles } from './helpers/level-files.js'
import { STANDING } from './helpers/level.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

let child, port, distDir, exited, level

before(async () => {
  distDir = await mkdtemp(path.join(os.tmpdir(), 'nonzero-dist-'))
  await mkdir(path.join(distDir, 'assets'))
  await writeFile(path.join(distDir, 'index.html'), '<!DOCTYPE html><title>nonzero test</title>')
  await writeFile(path.join(distDir, 'assets', 'app-abc123.js'), 'console.log("built")')
  // A baked level, where the build puts it: the flat floor as a mesh, with one spawn point.
  level = await writeLevelFiles(path.join(distDir, 'baked', 'scenes'), LEVEL_NAME, {
    boxes: FLAT_FLOOR.boxes, spawns: [{ x: 3, y: 0, z: -2, yaw: 0 }],
  })

  child = spawn(process.execPath, ['src/prod.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: '0', NONZERO_DIST_DIR: distDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })))
  child.stderr.on('data', (d) => process.stderr.write(`[prod stderr] ${d}`))

  port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('prod.js did not report a listening port in time')), 15000)
    child.stdout.on('data', (d) => {
      const m = d.toString().match(/Listening on http:\/\/[^:]+:(\d+)/)
      if (m) { clearTimeout(timer); resolve(Number(m[1])) }
    })
    exited.then(({ code }) => reject(new Error(`prod.js exited early with code ${code}`)))
  })
})

after(async () => {
  if (child.exitCode === null) child.kill('SIGTERM')
  await exited
  await rm(distDir, { recursive: true, force: true })
})

/** Raw HTTP GET that sends `rawPath` verbatim (fetch would normalise it). */
function rawGet(rawPath) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => { body += c })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

test('serves index.html at / with no-cache', async () => {
  const res = await rawGet('/')
  assert.equal(res.status, 200)
  assert.match(res.headers['content-type'], /text\/html/)
  assert.equal(res.headers['cache-control'], 'no-cache')
  assert.match(res.body, /nonzero test/)
})

test('serves hashed assets with an immutable cache header and the right MIME type', async () => {
  const res = await rawGet('/assets/app-abc123.js')
  assert.equal(res.status, 200)
  assert.match(res.headers['content-type'], /javascript/)
  assert.equal(res.headers['cache-control'], 'public, max-age=31536000, immutable')
})

test('returns 404 for a missing file and 405 for non-GET methods', async () => {
  assert.equal((await rawGet('/does-not-exist.js')).status, 404)
  const post = await new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '/', method: 'POST' }, (res) => resolve(res.statusCode))
    req.on('error', reject)
    req.end()
  })
  assert.equal(post, 405)
})

test('never serves files outside the dist directory', async () => {
  // Several spellings of "go up one directory". Whatever the URL parser does
  // with them, none may read package.json from the project root.
  for (const attempt of ['/../package.json', '/%2e%2e/package.json', '/assets/..%5c..%5cpackage.json', '/assets/../../package.json']) {
    const res = await rawGet(attempt)
    assert.notEqual(res.status, 200, `${attempt} returned 200`)
    assert.doesNotMatch(res.body, /"name": "nonzero"/, `${attempt} leaked package.json`)
  }
})

test('accepts the game WebSocket on WS_PATH and refuses other upgrade paths', async () => {
  const good = connectTestClient(`ws://127.0.0.1:${port}${WS_PATH}`)
  const welcome = good.nextOfType('welcome')
  try {
    await good.opened
    assert.equal((await welcome).type, 'welcome')
  } finally {
    // Always close, even when the assertion fails: an open socket would keep
    // this file's process alive and turn one failure into a hung test run.
    good.close()
    await good.closed
  }

  const bad = connectTestClient(`ws://127.0.0.1:${port}/elsewhere`)
  await assert.rejects(bad.opened, /Unexpected server response: 404/)
})

test('plays on the baked level in the dist directory, and serves the same collision file to the page', async () => {
  const client = connectTestClient(`ws://127.0.0.1:${port}${WS_PATH}`)
  const welcome = client.nextOfType('welcome')
  try {
    await client.opened
    const { level: announced, spawn } = await welcome
    assert.deepEqual(announced, { name: LEVEL_NAME, hash: level.hash })
    assert.deepEqual(spawn, { x: 3, y: STANDING, z: -2, yaw: 0 }, 'standing at the level spawn point, facing its yaw')
  } finally {
    client.close()
    await client.closed
  }

  // The page fetches this URL (client/load-level.js). It must get the bytes
  // the server loaded, or the two would be on different levels.
  const served = await new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: `/baked/scenes/${LEVEL_NAME}.col.bin` }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }))
    }).on('error', reject).end()
  })
  assert.equal(served.status, 200)
  const onDisk = await readFile(path.join(distDir, 'baked', 'scenes', `${LEVEL_NAME}.col.bin`))
  assert.ok(served.body.equals(onDisk))

  // The same file gzipped for a browser that accepts it, and not sent again
  // to one that already holds it (its ETag).
  const get = (headers) => new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: `/baked/scenes/${LEVEL_NAME}.col.bin`, headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    }).on('error', reject).end()
  })
  const zipped = await get({ 'Accept-Encoding': 'gzip, br' })
  assert.equal(zipped.headers['content-encoding'], 'gzip')
  assert.ok(gunzipSync(zipped.body).equals(onDisk), 'gzipped body unpacks to the file')
  assert.ok(zipped.body.length < onDisk.length)
  assert.ok(zipped.headers.etag)
  const again = await get({ 'If-None-Match': zipped.headers.etag })
  assert.equal(again.status, 304)
  assert.equal(again.body.length, 0)
})

test('exits with code 0 on SIGTERM', { skip: process.platform === 'win32' && 'Node cannot deliver signals on Windows; kill() terminates the process' }, async () => {
  child.kill('SIGTERM')
  const { code } = await exited
  assert.equal(code, 0)
})
