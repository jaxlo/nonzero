// GPU timing: how long the graphics card took to draw a frame.
//
// performance.now() around renderer.render() only measures the CPU side:
// WebGL calls return as soon as the commands are queued, and the GPU executes
// them later. The only way to learn the GPU's own time from inside a page is
// the WebGL2 extension EXT_disjoint_timer_query_webgl2: wrap some commands in
// a "time elapsed" query and the driver reports, some frames later, how many
// nanoseconds they took to execute.
//
// Browsers are free not to offer the extension, and several do not: precise
// timers can be abused to spy on other pages, so it comes and goes with
// browser security policy. Chromium usually has it. Firefox hides it unless
// `webgl.enable-privileged-extensions` is switched on in about:config, and
// then offers it under the older name EXT_disjoint_timer_query; on a WebGL2
// context both names work the same way, so both are tried. Without either,
// createGpuTimer() returns null and the profiler shows "n/a". The fallback is
// then to compare the frame time with a feature on and off (design.md D15),
// which only shows a difference once frames are slower than the display's
// refresh interval.
//
// Three details of the API shape this module:
//
// - A result is never available in the frame that asked for it, so read()
//   returns the most recent finished measurement, a few frames old.
// - Only one "time elapsed" query can be active at a time, and unread queries
//   pile up in the driver. So there is at most one query in flight: begin()
//   does nothing until the previous result has been read. Not every frame is
//   measured; for a profiler readout that is plenty.
// - "Disjoint" means something disturbed the GPU's clock while a query ran
//   (the laptop switched graphics cards or throttled, for instance), making
//   the result meaningless. The flag is checked before a result is used and
//   such a result is thrown away.

/**
 * @param {WebGL2RenderingContext} gl
 * @returns {null | { begin(): void, end(): void, read(): number | null }}
 *   null when the browser does not offer the extension
 */
export function createGpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') ?? gl.getExtension('EXT_disjoint_timer_query')
  if (!ext) return null

  let query = null      // the one query in flight, until its result has been read
  let measuring = false // true between begin() and end()
  let lastMs = null

  return {
    /** Start measuring, unless the previous measurement is still outstanding. */
    begin() {
      if (query) return
      query = gl.createQuery()
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
      measuring = true
    },

    /** Stop measuring. Safe to call when begin() did nothing. */
    end() {
      if (!measuring) return
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      measuring = false
    },

    /**
     * Collect the result if it has arrived. Call once per frame.
     * @returns {number | null} GPU milliseconds of the latest finished measurement, null before the first
     */
    read() {
      if (query && !measuring && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        // Reading the disjoint flag also clears it, so it describes this query only.
        const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT)
        if (!disjoint) lastMs = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6 // nanoseconds
        gl.deleteQuery(query)
        query = null
      }
      return lastMs
    },
  }
}
