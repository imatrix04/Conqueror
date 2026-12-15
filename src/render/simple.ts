// Version légère d'un bâtiment à toit à deux pans (mode patate) : une dizaine de
// pièces au lieu de plusieurs centaines. Utilisée par les maisons et l'hôtel de ville.
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { applyTriangles } from './lowpoly';
import type { Parts } from './parts';

export interface Simple {
  /** Emprise des murs : largeur (le long du faîtage) et profondeur. */
  width: number;
  depth: number;
  /** Hauteur du haut du socle, du bord du toit et du faîte ; avancée de chaque pan. */
  wallBottom: number;
  eave: number;
  ridge: number;
  reach: number;
  door: { x: number; width: number; height: number };
  window?: { x: number; y: number; size: number };
  paint: {
    base: StandardMaterial;
    wall: StandardMaterial;
    roof: StandardMaterial;
    trim: StandardMaterial;
    door: StandardMaterial;
    glass: StandardMaterial;
  };
}

export function simpleBuilding(scene: Scene, parts: Parts, s: Simple): void {
  const { box, add } = parts;
  const { width, depth, wallBottom, eave, ridge, reach, paint } = s;
  const front = depth / 2;

  // Socle enfoncé dans le sol, murs, puis porte et fenêtre en façade.
  add(box(width + 0.1, wallBottom + 0.5, depth + 0.1), paint.base, 0, (wallBottom - 0.5) / 2, 0);
  add(box(width, eave - wallBottom, depth), paint.wall, 0, (wallBottom + eave) / 2, 0);
  const { door } = s;
  add(box(door.width + 0.2, door.height + 0.1, 0.06), paint.trim, door.x, wallBottom + (door.height + 0.1) / 2, front + 0.01);
  add(box(door.width, door.height, 0.08), paint.door, door.x, wallBottom + door.height / 2, front + 0.04);
  if (s.window) {
    const { x, y, size } = s.window;
    add(box(size + 0.12, size + 0.12, 0.05), paint.trim, x, y, front + 0.01);
    add(box(size, size, 0.07), paint.glass, x, y, front + 0.03);
  }

  // Toit à deux pans, dont les pignons sont fermés.
  const over = 0.25;
  const pitch = Math.atan2(ridge - eave, reach);
  const slope = Math.hypot(ridge - eave, reach);
  for (const side of [-1, 1]) {
    add(box(width + over * 2, 0.14, slope), paint.roof, 0, (ridge + eave) / 2 + 0.04, (side * reach) / 2).rotation.x = side * pitch;
  }
  for (const sx of [-1, 1]) {
    const x = (sx * width) / 2;
    const gable = new Mesh('gable', scene);
    const [a, b, c] = [[x, eave, -front], [x, eave, front], [x, ridge - 0.08, 0]];
    // Les deux sens : visible de dehors comme de dedans.
    applyTriangles(gable, [...a, ...b, ...c, ...a, ...c, ...b]);
    add(gable, paint.wall, 0, 0, 0);
  }
}
