import type * as THREE from 'three';

/**
 * Disposes procedural geometries and materials owned by a temporary effect/object tree.
 * Textures are deliberately left untouched because textures are shared across instances.
 */
export function disposeProceduralTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.Sprite;
    if ((mesh as THREE.Mesh).isMesh && mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = (mesh as THREE.Mesh).material;
    if (!mat) return;
    if (Array.isArray(mat)) {
      for (const m of mat) m.dispose();
    } else {
      mat.dispose();
    }
  });
}
