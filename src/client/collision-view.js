// The `collisionMesh` feature: draw what the player actually collides with.
//
// The level is drawn from one mesh and collided with from another (design.md
// D9; for most assets the two are the same triangles, for a lamp or a
// railing the collision is a simpler shape). When a player seems to stand in
// the air, walk through a post or bump into nothing, the first question is
// where the collision mesh really is, and this view answers it: it draws the
// very vertices and triangles that were handed to the physics world
// (shared/level.js), on top of whatever else is in the scene.
//
// Each triangle is coloured by the direction it faces (Three.js's "normal
// material"), so floors, walls and ramps can be told apart without any
// lighting. Only the outside of a surface is drawn: seen from behind, a wall
// is invisible, which is exactly what a camera inside a wall would show.
//
// Off by default. When the page runs on the flat floor (no baked level) there
// is no mesh, and the feature does nothing.

import * as THREE from 'three'

/**
 * Register the `collisionMesh` feature.
 *
 * @param {object} context  see "Registering features" in client/features.js
 * @param {ReturnType<import('./features.js').createFeatures>} context.features
 * @param {THREE.Scene} context.scene
 * @param {import('../shared/physics.js').Level} context.level  what the physics world was built from
 */
export function registerCollisionView({ features, scene, level }) {
  let mesh = null // built the first time the view is switched on
  features.boolean('collisionMesh', false, (on) => {
    if (on && mesh === null && level.vertices) {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(level.vertices, 3))
      geometry.setIndex(new THREE.BufferAttribute(level.indices, 1))
      // flatShading takes each triangle's own direction instead of
      // per-vertex normals, which this geometry does not have. The polygon
      // offset pulls the view a hair toward the camera: most collision
      // triangles ARE the drawn ones (src/bake/asset.js), and at exactly the
      // same depth the drawn world would win and hide them.
      const material = new THREE.MeshNormalMaterial({ flatShading: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
      mesh = new THREE.Mesh(geometry, material)
      scene.add(mesh)
    }
    if (mesh) mesh.visible = on
  })
}
