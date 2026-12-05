// The profiler's arithmetic (client/profiler.js). The panel itself is DOM
// and is checked with screenshots (docs/looking.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawnTriangles } from '../src/client/profiler.js'

test('a wireframe counts as the triangles it draws, not as 0', () => {
  // How Three.js's renderer.info counts one draw of 12 triangles, filled and
  // as a wireframe: the wireframe is an index of three edges (six indices)
  // per triangle, drawn as gl.LINES, two indices per line.
  assert.equal(drawnTriangles({ render: { triangles: 12, lines: 0 } }), 12)
  assert.equal(drawnTriangles({ render: { triangles: 0, lines: (12 * 6) / 2 } }), 12)
  assert.equal(drawnTriangles({ render: { triangles: 5, lines: 36 } }), 17)
})
