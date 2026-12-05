// A mossy boulder: the demo of ORGANIC shapes.
//
// Three techniques from src/bake/sdf.js, which together cover most natural
// forms (rocks, trunks, roots, mounds):
//
// - smoothUnion melts a few overlapping spheres into one lump with no
//   creases where they meet;
// - displace roughens the lump with noise so it does not look inflated;
// - subtract with a halfSpace slices it flat at ground level (y = 0), so it
//   sits on the floor instead of balancing on a point.
//
// The moss is just another sphere in the blend, placed high: a union shows
// the material of whichever part is nearest, so the top of the rock comes
// out green without any extra geometry rules.
//
// All variation comes from `rng`, so the same seed always gives the same
// rock and a different seed gives a different one.
//
// `soft: true` asks the mesher for rounded edges and no merging of flat
// areas (src/bake/mesher.js, "Soft meshes"). Without it the mesher keeps
// every crease it finds, which is right for a building and wrong here: the
// rim where the rock meets the ground would come out as a knife edge, and
// the even facets, which are the look of a rock in this game, would not.

import { displace, halfSpace, smoothUnion, sphere, subtract, translate } from '../src/bake/sdf.js'

export default {
  soft: true,

  build({ size = 1.6 } = {}, rng) {
    const lumps = []
    for (let i = 0; i < 4; i++) {
      const radius = size * rng.range(0.4, 0.6)
      const x = size * rng.range(-0.45, 0.45)
      const z = size * rng.range(-0.45, 0.45)
      // Centres sit a little below their radius so every lump reaches the ground.
      lumps.push(translate([x, radius * 0.7, z], sphere(radius, 'stone')))
    }
    const moss = translate([0, size * 0.75, 0], sphere(size * 0.4, 'moss'))

    const lump = smoothUnion(size * 0.3, ...lumps, moss)
    const rock = displace({ amplitude: size * 0.08, wavelength: size * 0.45, seed: Math.floor(rng.next() * 1000) }, lump)
    return subtract(rock, halfSpace([0, 1, 0], 0))
  },
}
