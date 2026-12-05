// A tiny plain-DOM heads-up display: frame rate, player count and netcode
// diagnostics. No framework; it rewrites one element's text once a second.
//
// The netcode numbers are there for anyone working on prediction: on a healthy
// link "corrections" should stay at zero while standing, walking and turning,
// and "pending" (predicted ticks the server has not acknowledged yet) should
// hover around the round-trip time in ticks.
//
// A `problem` (a sentence, or null) is something the player must not miss,
// such as running on another level than the server: it is put in front of
// the numbers and the whole line turns red.

export function createHud(element) {
  let frames = 0
  let lastReport = performance.now()
  let fps = 0

  return {
    /** Call once per rendered frame. */
    frame() {
      frames++
    },

    /**
     * Refresh the text if a second has passed.
     * @param {() => { players: number, pingMs: number, corrections: number, pending: number, connected: boolean, problem?: string | null }} getStats
     */
    update(getStats) {
      const now = performance.now()
      const elapsed = now - lastReport
      if (elapsed < 1000) return
      fps = Math.round((frames * 1000) / elapsed)
      frames = 0
      lastReport = now

      const s = getStats()
      const numbers = s.connected
        ? `${fps} FPS | players ${s.players} | ping ${Math.round(s.pingMs)} ms | corrections ${s.corrections} | pending ${s.pending}`
        : `${fps} FPS | disconnected`
      element.textContent = s.problem ? `${s.problem} | ${numbers}` : numbers
      element.style.color = s.problem ? '#ff5555' : ''
    },
  }
}
