// The binary file format for the baked lighting colormap: written by the
// bake (Node) and read by the client (browser), which is why it lives in
// shared/, next to mesh-format.js.
//
// A colormap in memory is what bake/colormap.js builds (its header explains
// what the numbers mean):
//
//   { data, entries, lightLevels, keyframes, sky }
//
//   data   Uint8Array, RGBA, entries x lightLevels x keyframes texels in the
//          order of a 3D texture (entry varies fastest)
//   sky    Uint8Array, nine bytes per keyframe: the RGB of the sky's zenith,
//          of its horizon, and of the fog
//
// Layout of the file, every number little-endian:
//
//   offset  size                  content
//   0       4                     the ASCII letters "NZCM" (magic number)
//   4       4                     format version, uint32 (currently 1)
//   8       4                     entries, uint32 (256)
//   12      4                     light levels, uint32 (32)
//   16      4                     keyframes K, uint32 (4)
//   20      entries*levels*K*4    data
//   ...     K*9                   sky
//
// The sizes are in the file, not assumed, so the client builds its texture
// from what the bake really wrote. As in mesh-format.js, the magic number
// catches a wrong file (an HTML error page), the version a stale one, and
// the length check a truncated download.

const MAGIC = 0x4d435a4e // "NZCM" when written little-endian
export const COLORMAP_VERSION = 1
const HEADER_BYTES = 20
const SKY_BYTES_PER_KEYFRAME = 9

/** Pack a colormap into a Uint8Array. */
export function encodeColormap({ data, entries, lightLevels, keyframes, sky }) {
  const dataBytes = entries * lightLevels * keyframes * 4
  const skyBytes = keyframes * SKY_BYTES_PER_KEYFRAME
  if (data.length !== dataBytes || sky.length !== skyBytes) {
    throw new Error(`colormap has ${data.length} data bytes and ${sky.length} sky bytes; ${entries} x ${lightLevels} x ${keyframes} needs ${dataBytes} and ${skyBytes}`)
  }
  const bytes = new Uint8Array(HEADER_BYTES + dataBytes + skyBytes)
  const view = new DataView(bytes.buffer)
  ;[MAGIC, COLORMAP_VERSION, entries, lightLevels, keyframes].forEach((value, i) => view.setUint32(i * 4, value, true))
  bytes.set(data, HEADER_BYTES)
  bytes.set(sky, HEADER_BYTES + dataBytes)
  return bytes
}

/** Unpack a colormap from a Uint8Array or an ArrayBuffer. Throws if it is not a valid colormap file. */
export function decodeColormap(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.byteLength < HEADER_BYTES || view.getUint32(0, true) !== MAGIC) {
    throw new Error('not a colormap file (wrong magic number)')
  }
  const version = view.getUint32(4, true)
  if (version !== COLORMAP_VERSION) {
    throw new Error(`colormap file is version ${version} but this code reads version ${COLORMAP_VERSION}; run "npm run bake" again`)
  }
  const [entries, lightLevels, keyframes] = [8, 12, 16].map((offset) => view.getUint32(offset, true))
  const dataBytes = entries * lightLevels * keyframes * 4
  const expected = HEADER_BYTES + dataBytes + keyframes * SKY_BYTES_PER_KEYFRAME
  if (bytes.byteLength !== expected) {
    throw new Error(`colormap file is ${bytes.byteLength} bytes but its header promises ${expected}; it is truncated or corrupt`)
  }
  // Copies, so the colormap does not keep the whole file buffer alive. (Not
  // slice(): on a Node Buffer that returns a view, not a copy.)
  return {
    data: new Uint8Array(bytes.subarray(HEADER_BYTES, HEADER_BYTES + dataBytes)),
    entries,
    lightLevels,
    keyframes,
    sky: new Uint8Array(bytes.subarray(HEADER_BYTES + dataBytes)),
  }
}
