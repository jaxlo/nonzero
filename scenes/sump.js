// The Sump: the plaza of design.md section 6, as the scene the game loads.
//
// It is put together from three things, so that it is complete and walkable
// from the first day and can then be built by many authors at once:
//
//   1. the GREYBOX: every solid volume and ramp of the measured blockout
//      (scenes/sump.blockout.js) as a plain box, slab, deck or wedge, with
//      the blockout's spawns, landmarks (as points) and cameras (as views).
//      src/bake/greybox.js writes it;
//   2. one FRAGMENT per zone, scenes/sump/<key>.js, each owned by one author:
//      what it `replaces` of the greybox is taken out, and its placements,
//      ladders (design.md D28), points and camera views are added. A fragment that is never filled
//      leaves its zone as greybox;
//   3. three fragments that own no zone: 'props' places every prop the
//      blockout lists (stubs from assets/props/ until the real ones exist),
//      'foliage' lays plants over everything, and 'extras' places the
//      assets nothing else used (design.md, "Unused assets placed").
//
// The fragment keys and the blockout zones they own. A fragment may replace
// greybox placements of its own zones only (composeScene checks it):
//
//   C     the Root and the sunken court           C
//   M     market lane                             M
//   A1P   the alley and the pocket yard           A1, P
//   TF    service trench and footbridge           T, F
//   K     catwalk loop and ramp R1                K, R1
//   G     roof garden                             G
//   D     cart depot                              D
//   SO    service lane, overlook, the basin       S, O, site
//   B12   stack housing and tenement              B1, B2
//   B3    hab block and ramp R2                   B3, R2
//   props every prop of the blockout              (none)
//   foliage  plants over every zone               (none)
//   extras   the otherwise unused assets          (none)
//
// docs/authoring.md is the guide for the authors of the fragments and their
// assets. This file should not need editing to fill a zone.

import { sump } from './sump.blockout.js'
import { composeScene, greybox } from '../src/bake/greybox.js'
import C from './sump/C.js'
import M from './sump/M.js'
import A1P from './sump/A1P.js'
import TF from './sump/TF.js'
import K from './sump/K.js'
import G from './sump/G.js'
import D from './sump/D.js'
import SO from './sump/SO.js'
import B12 from './sump/B12.js'
import B3 from './sump/B3.js'
import props from './sump/props.js'
import foliage from './sump/foliage.js'
import extras from './sump/extras.js'

export const ZONES_OF = {
  C: ['C'],
  M: ['M'],
  A1P: ['A1', 'P'],
  TF: ['T', 'F'],
  K: ['K', 'R1'],
  G: ['G'],
  D: ['D'],
  SO: ['S', 'O', 'site'],
  B12: ['B1', 'B2'],
  B3: ['B3', 'R2'],
  props: [],
  foliage: [],
  extras: [],
}

export const FRAGMENTS = { C, M, A1P, TF, K, G, D, SO, B12, B3, props, foliage, extras }

export default composeScene('sump', greybox(sump), FRAGMENTS, ZONES_OF)
