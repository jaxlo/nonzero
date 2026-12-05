// A small promise-based wrapper around a `ws` client for tests.
//
// Game messages arrive as a stream, and a test usually wants to say "wait for
// the next message of type X". `next()` registers a one-shot waiter with a
// timeout so a broken server fails the test quickly instead of hanging the
// whole run.
import WebSocket from 'ws'

/**
 * @param {string} url
 * @param {object} [wsOptions] passed straight to the ws constructor
 */
export function connectTestClient(url, wsOptions = {}) {
  const ws = new WebSocket(url, wsOptions)
  const received = []
  const waiters = []

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString())
    received.push(msg)
    for (const waiter of [...waiters]) {
      if (waiter.predicate(msg)) {
        waiters.splice(waiters.indexOf(waiter), 1)
        waiter.resolve(msg)
      }
    }
  })

  const opened = new Promise((resolve, reject) => {
    ws.once('open', resolve)
    ws.once('error', reject)
  })
  const closed = new Promise((resolve) => {
    ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() }))
  })

  /**
   * Resolve with the first FUTURE message matching `predicate`.
   * Register the waiter before triggering the behaviour you expect.
   */
  function next(predicate, label = 'message', timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve: null }
      const timer = setTimeout(() => {
        const i = waiters.indexOf(waiter)
        if (i !== -1) waiters.splice(i, 1)
        reject(new Error(`timed out after ${timeoutMs}ms waiting for ${label}`))
      }, timeoutMs)
      waiter.resolve = (msg) => { clearTimeout(timer); resolve(msg) }
      waiters.push(waiter)
    })
  }

  const nextOfType = (type, timeoutMs) => next((m) => m.type === type, `'${type}'`, timeoutMs)

  return {
    ws,
    received,
    opened,
    closed,
    next,
    nextOfType,
    send: (obj) => ws.send(JSON.stringify(obj)),
    close: () => ws.close(),
  }
}
