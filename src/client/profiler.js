// The profiler panel: where a frame's time goes, and a control for every
// registered feature. Plain DOM, like the HUD. Press P to open or close it.
//
// It exists so that the cost of a visual feature is measured instead of
// estimated (design.md D15): switch the feature off in the panel and watch
// the numbers move. What it shows:
//
//   graph     one bar per frame, newest on the right, with guide lines at
//             16.7 ms (60 FPS) and 33.3 ms (30 FPS, the floor)
//   frame     time from one frame to the next: everything, including what
//             the GPU and the browser did
//   sim       CPU time in the fixed ticks (input, prediction, Rapier)
//   scene     CPU time placing the player, the camera and the remote players
//   render    CPU time in renderer.render(): Three.js walking the scene and
//             issuing WebGL calls. NOT how long the GPU took to draw.
//   gpu       time the GPU spent drawing a recent frame (client/gpu-timer.js),
//             or "n/a" in a browser that does not allow measuring it
//   draws     draw calls and triangles of the last frame (renderer.info).
//             Draw calls cost CPU; triangles are comparatively cheap
//             (design.md section 2). A wireframe material draws each
//             triangle as three lines, which Three.js counts as lines and
//             not as triangles; drawnTriangles() counts them back, so the
//             wireframe view shows the triangles it draws instead of 0.
//   scale     the resolution scale and the drawing-buffer size it gives
//   features  one control per entry in the feature registry (client/features.js)
//
// The three CPU stages come from client/loop.js. They rarely add up to the
// frame time: the remainder is the browser, the GPU, and waiting for vsync. A
// frame that is long while all three stages are short is GPU-bound or simply
// waiting for the display; that is the case a lower resolution helps with.
//
// Using it with the mouse: opening the panel releases pointer lock, so the
// cursor is free for the controls. Click the game to look around again; the
// panel stays open, and Esc frees the mouse once more. In a headless
// screenshot nobody can press P, so `?panel` in the URL opens it at start.
//
// The numbers are averages over half a second, because a value that changes
// 60 times a second cannot be read. The graph is the place to see single
// frames. All of this runs whether or not the panel is open (it is a few
// additions per frame), so stats() always has numbers for window.debugState;
// only the drawing is skipped while it is closed.

const TOGGLE_KEY = 'KeyP' // a physical key position, like the movement keys in client/input.js

const STATS_WINDOW_MS = 500

// Graph geometry, in CSS pixels. One frame is one column, so 240 columns is
// four seconds at 60 FPS. 50 ms of frame time fills the height; longer frames
// are cut off at the top.
const GRAPH_WIDTH = 240
const GRAPH_HEIGHT = 60
const GRAPH_MAX_MS = 50
const GUIDES_MS = [1000 / 60, 1000 / 30]

// One hue for the bars; guides and labels stay grey so they recede behind them.
const GRAPH_BACKGROUND = '#111'
const BAR_COLOR = '#6cb4ff'
const GUIDE_COLOR = '#888'

/** Height of a frame time on the graph. */
function msToPixels(ms) {
  return Math.round((Math.min(ms, GRAPH_MAX_MS) / GRAPH_MAX_MS) * GRAPH_HEIGHT)
}

/**
 * The triangles of the last render() call, those drawn as wireframes
 * included. Three.js counts a wireframe (gl.LINES over an index of three
 * edges per triangle) as lines, three per triangle, and the scene draws no
 * other lines, so lines / 3 is the triangles drawn that way.
 *
 * @param {{ render: { triangles: number, lines: number } }} info  renderer.info
 * @returns {number}
 */
export function drawnTriangles(info) {
  return info.render.triangles + Math.round(info.render.lines / 3)
}

/**
 * @param {object} options
 * @param {HTMLElement} options.element   the empty, hidden container from index.html
 * @param {import('three').WebGLRenderer} options.renderer
 * @param {ReturnType<import('./features.js').createFeatures>} options.features
 * @param {ReturnType<import('./gpu-timer.js').createGpuTimer>} options.gpuTimer  null when unavailable
 * @param {boolean} [options.open]        start with the panel open
 */
export function createProfiler({ element, renderer, features, gpuTimer, open = false }) {
  // --- Build the DOM once ---
  const graphBox = document.createElement('div')
  graphBox.className = 'graph'
  const graph = document.createElement('canvas')
  graph.width = GRAPH_WIDTH
  graph.height = GRAPH_HEIGHT
  graphBox.append(graph)
  for (const ms of GUIDES_MS) {
    const label = document.createElement('span')
    label.textContent = `${ms.toFixed(1)} ms`
    label.style.bottom = `${msToPixels(ms) + 1}px` // sits just above its line
    graphBox.append(label)
  }
  const text = document.createElement('pre')
  const controls = document.createElement('div')
  element.append(graphBox, text, controls)

  const ctx = graph.getContext('2d')
  ctx.fillStyle = GRAPH_BACKGROUND
  ctx.fillRect(0, 0, GRAPH_WIDTH, GRAPH_HEIGHT)

  // --- Statistics ---
  let sum = { frameMs: 0, simMs: 0, sceneMs: 0, renderMs: 0 }
  let frames = 0
  let latest = null // averages of the last complete window, see stats()

  /** Scroll the graph one pixel to the left and draw this frame in the freed column. */
  function drawBar(frameMs) {
    const x = GRAPH_WIDTH - 1
    ctx.drawImage(graph, -1, 0) // a canvas may be drawn onto itself; this is the scroll
    ctx.fillStyle = GRAPH_BACKGROUND
    ctx.fillRect(x, 0, 1, GRAPH_HEIGHT)
    ctx.fillStyle = BAR_COLOR
    ctx.fillRect(x, GRAPH_HEIGHT - msToPixels(frameMs), 1, msToPixels(frameMs))
    ctx.fillStyle = GUIDE_COLOR
    for (const ms of GUIDES_MS) ctx.fillRect(x, GRAPH_HEIGHT - msToPixels(ms), 1, 1)
  }

  function drawText() {
    const s = latest
    const canvas = renderer.domElement
    // "n/a": this browser cannot time the GPU. "...": it can, no result yet.
    const gpu = !gpuTimer ? 'n/a' : s.gpuMs === null ? '...' : `${s.gpuMs.toFixed(2)} ms`
    text.textContent = [
      `frame   ${s.frameMs.toFixed(1).padStart(6)} ms  ${Math.round(1000 / s.frameMs)} FPS`,
      `  sim   ${s.simMs.toFixed(2).padStart(6)} ms`,
      `  scene ${s.sceneMs.toFixed(2).padStart(6)} ms`,
      `  render${s.renderMs.toFixed(2).padStart(6)} ms`,
      `gpu     ${gpu.padStart(9)}`,
      `draws ${s.drawCalls}  triangles ${s.triangles}`,
      `scale ${renderer.getPixelRatio().toFixed(2)}  ${canvas.width} x ${canvas.height}`,
    ].join('\n')
  }

  // --- Feature controls ---
  // Rebuilt every time the panel opens, so a feature registered late still
  // gets its control and every control shows the current value.
  function buildControls() {
    controls.replaceChildren()
    for (const feature of features.list()) {
      const label = document.createElement('label')
      label.append(`${feature.name} `)
      if (feature.type === 'boolean') {
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.checked = feature.value
        box.addEventListener('change', () => features.set(feature.name, box.checked))
        label.append(box)
      } else if (feature.type === 'choice') {
        const select = document.createElement('select')
        for (const option of feature.options) select.append(new Option(option))
        select.value = feature.value
        select.addEventListener('change', () => features.set(feature.name, select.value))
        label.append(select)
      } else {
        const slider = document.createElement('input')
        slider.type = 'range'
        slider.min = feature.min
        slider.max = feature.max
        slider.step = feature.step
        slider.value = feature.value
        const shown = document.createElement('span')
        shown.textContent = ` ${feature.value}`
        slider.addEventListener('input', () => {
          features.set(feature.name, Number(slider.value))
          shown.textContent = ` ${slider.value}`
        })
        label.append(slider, shown)
      }
      controls.append(label)
    }
  }

  // --- Opening and closing ---
  function setOpen(value) {
    open = value
    element.hidden = !open
    if (!open) return
    buildControls()
    if (latest) drawText()
    document.exitPointerLock() // hand the mouse to the panel; harmless when not locked
  }

  window.addEventListener('keydown', (e) => {
    // Bare key only: Ctrl+P must stay the browser's print shortcut.
    if (e.code !== TOGGLE_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
    setOpen(!open)
  })

  setOpen(open)

  return {
    /**
     * Call once per frame with the timings of the frame that just ended
     * (the argument client/loop.js passes to onFrame).
     * @param {{ frameMs: number, simMs: number, sceneMs: number, renderMs: number }} timings
     */
    frame(timings) {
      for (const key in sum) sum[key] += timings[key]
      frames++
      if (open) drawBar(timings.frameMs)
      const gpuMs = gpuTimer ? gpuTimer.read() : null // every frame, so a finished query is freed promptly
      if (sum.frameMs < STATS_WINDOW_MS) return

      latest = {
        frameMs: sum.frameMs / frames,
        simMs: sum.simMs / frames,
        sceneMs: sum.sceneMs / frames,
        renderMs: sum.renderMs / frames,
        // Not averaged: the GPU timer's latest reading, and the counts of the
        // last render() call from renderer.info.
        gpuMs,
        drawCalls: renderer.info.render.calls,
        triangles: drawnTriangles(renderer.info),
      }
      sum = { frameMs: 0, simMs: 0, sceneMs: 0, renderMs: 0 }
      frames = 0
      if (open) drawText()
    },

    /** Averages over the last half second (see frame()), or null during the first half second. */
    stats() { return latest },
  }
}
