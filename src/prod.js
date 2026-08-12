// Production entry point — serves static frontend and game server
// on their respective ports so the browser can reach both from the
// same origin.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, extname, join } from 'node:path'
import http from 'node:http'
import fs from 'node:fs'
import { URL } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DIST_DIR = join(__dirname, '..', 'dist')
const WS_PORT = 8787

// ── Static file server ──────────────────────────────────────
const MIME = {
  '.html': 'text/html',
  '.js':   'application/javascript',
  '.css':  'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
}

const server = http.createServer((req, res) => {
  // Strip leading slash; default to index.html
  let pathname = new URL(req.url, `http://${req.headers.host}`).pathname
  const filepath = join(DIST_DIR, pathname === '/' ? 'index.html' : pathname.slice(1))

  if (!filepath.startsWith(DIST_DIR)) {
    res.writeHead(403); return res.end()
  }

  fs.readFile(filepath, (err, data) => {
    if (err) {
      res.writeHead(404)
      return res.end('Not found')
    }
    const ext = extname(filepath)
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream')
    res.writeHead(200)
    res.end(data)
  })
})

server.listen(8080, () => console.log(`[prod] Serving static files on http://0.0.0.0:8080`))

// ── Game server (separate process, silent stdio by default) ─
const child = spawn('node', ['src/server/index.js'], {
  cwd: join(__dirname, '..'),
  env: { ...process.env, WS_PORT },
  stdio: ['ignore', 'inherit', 'inherit'],
  detached: false,
})

console.log(`[prod] Game server started (PID ${child.pid}) on ws://0.0.0.0:${WS_PORT}`)

process.on('SIGINT', () => {
  console.log('[prod] Shutting down…')
  child.kill('SIGTERM')
  server.close(() => process.exit(0))
})
