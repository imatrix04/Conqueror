import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

// Style du jeu : couleurs unies et facettes nettes, sans textures.

export function flatMaterial(scene: Scene, name: string, hex: string): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = Color3.FromHexString(hex);
  material.specularColor = Color3.Black();
  return material;
}

/** Donne au maillage son matériau et des facettes visibles. */
export function facet(mesh: Mesh, material: StandardMaterial): Mesh {
  if (mesh.isVerticesDataPresent(VertexBuffer.NormalKind)) mesh.convertToFlatShadedMesh();
  mesh.material = material;
  return mesh;
}

/** Applique à un maillage des triangles décrits par leurs positions (9 nombres chacun). */
export function applyTriangles(mesh: Mesh, positions: number[], normals?: number[], colors?: number[], updatable = false): void {
  const data = new VertexData();
  data.positions = positions;
  data.indices = Array.from({ length: positions.length / 3 }, (_, i) => i);
  if (normals) {
    data.normals = normals;
  } else {
    data.normals = [];
    VertexData.ComputeNormals(positions, data.indices, data.normals);
  }
  if (colors) data.colors = colors;
  data.applyToMesh(mesh, updatable);
}
