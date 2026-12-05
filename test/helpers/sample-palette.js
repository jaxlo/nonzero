// A small stand-in palette for tests of the colormap. The real palette, with
// the names assets use, is owned by the bake; this one only needs to cover
// the cases the colormap treats differently: greys from black to white,
// dull and saturated colours of every hue, and emissive entries.
export const SAMPLE_PALETTE = [
  { name: 'black', rgb: [0, 0, 0] },
  { name: 'asphalt', rgb: [52, 54, 60] },
  { name: 'concrete.dark', rgb: [96, 98, 102] },
  { name: 'concrete', rgb: [146, 146, 140] },
  { name: 'concrete.light', rgb: [190, 188, 178] },
  { name: 'white', rgb: [255, 255, 255] },
  { name: 'rust', rgb: [140, 70, 40] },
  { name: 'brick', rgb: [122, 60, 52] },
  { name: 'wood', rgb: [110, 82, 54] },
  { name: 'soil', rgb: [70, 56, 44] },
  { name: 'paint.yellow', rgb: [214, 170, 40] },
  { name: 'moss', rgb: [84, 112, 52] },
  { name: 'leaf', rgb: [58, 140, 64] },
  { name: 'leaf.dark', rgb: [30, 78, 48] },
  { name: 'steel.blue', rgb: [70, 96, 120] },
  { name: 'glass', rgb: [60, 120, 140] },
  { name: 'awning.red', rgb: [170, 40, 44] },
  { name: 'pure.blue', rgb: [0, 0, 255] },
  { name: 'neon.magenta', rgb: [255, 40, 200], emissive: true },
  { name: 'neon.cyan', rgb: [40, 240, 255], emissive: true },
  { name: 'neon.green', rgb: [80, 255, 110], emissive: true },
  { name: 'neon.amber', rgb: [255, 170, 30], emissive: true },
]
