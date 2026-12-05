// The binary file format for baked meshes: one buffer, written by the bake
// (Node) and read by the client (browser), which is why it lives in shared/.
//
// A mesh in memory is { positions, materials }:
//   positions  Float32Array, nine numbers per triangle (three corners, x y z
//              each), in metres, counter-clockwise seen from outside
//   materials  Uint8Array, one palette index per triangle
//
// Layout of the file, every number little-endian:
//
//   offset  size             content
//   0       4                the ASCII letters "NZMH" (magic number)
//   4       4                format version, uint32 (currently 1)
//   8       4                triangle count N, uint32
//   12      N * 36           positions, float32
//   12+36N  N                materials, uint8
//
// The magic number catches a wrong file (an HTML error page, say) and the
// version catches a stale one: when the layout changes, bump MESH_VERSION and
// old files are refused with a clear message instead of being drawn as
// garbage. decodeMesh also checks the length, so a truncated download fails
// loudly.
//
// This is the simplest layout that is correct, not the smallest. Positions as
// 32-bit floats cost 36 bytes per triangle; quantising them to 16-bit
// integers within the mesh's bounding box (design.md D16) roughly halves
// that, and is a later change to this one file plus a version bump.
//
// Numbers are read and written through a DataView with an explicit byte
// order, so the format does not depend on the machine that runs the code.

const MAGIC = 0x484d5a4e // "NZMH" when written little-endian
export const MESH_VERSION = 1
const HEADER_BYTES = 12

/** Pack a mesh into a Uint8Array. */
export function encodeMesh({ positions, materials }) {
  const triangles = materials.length
  if (positions.length !== triangles * 9) {
    throw new Error(`mesh has ${positions.length} position numbers for ${triangles} triangles; expected ${triangles * 9}`)
  }
  const bytes = new Uint8Array(HEADER_BYTES + triangles * 36 + triangles)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, MAGIC, true)
  view.setUint32(4, MESH_VERSION, true)
  view.setUint32(8, triangles, true)
  for (let i = 0; i < positions.length; i++) {
    view.setFloat32(HEADER_BYTES + i * 4, positions[i], true)
  }
  bytes.set(materials, HEADER_BYTES + triangles * 36)
  return bytes
}

/** Unpack a mesh from a Uint8Array or an ArrayBuffer. Throws if it is not a valid mesh file. */
export function decodeMesh(data) {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.byteLength < HEADER_BYTES || view.getUint32(0, true) !== MAGIC) {
    throw new Error('not a mesh file (wrong magic number)')
  }
  const version = view.getUint32(4, true)
  if (version !== MESH_VERSION) {
    throw new Error(`mesh file is version ${version} but this code reads version ${MESH_VERSION}; run "npm run bake" again`)
  }
  const triangles = view.getUint32(8, true)
  const expected = HEADER_BYTES + triangles * 36 + triangles
  if (bytes.byteLength !== expected) {
    throw new Error(`mesh file is ${bytes.byteLength} bytes but its header promises ${expected}; it is truncated or corrupt`)
  }
  const positions = new Float32Array(triangles * 9)
  for (let i = 0; i < positions.length; i++) {
    positions[i] = view.getFloat32(HEADER_BYTES + i * 4, true)
  }
  // A copy, so the mesh does not keep the whole file buffer alive.
  const materials = new Uint8Array(bytes.subarray(HEADER_BYTES + triangles * 36))
  return { positions, materials }
}
