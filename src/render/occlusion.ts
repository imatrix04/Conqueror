export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** Un arbre vu comme un cylindre : pied, largeur du feuillage et cime. */
export interface Occluder {
  x: number;
  z: number;
  radius: number;
  top: number;
}

/** Vrai si l'obstacle coupe la ligne de vue entre la caméra et le point regardé. */
export function hides(obstacle: Occluder, camera: Point3, target: Point3): boolean {
  const dx = camera.x - target.x;
  const dz = camera.z - target.z;
  const length = dx * dx + dz * dz;
  // Point de la ligne de vue le plus proche de l'axe de l'arbre, vu de dessus.
  const u = length > 0 ? Math.max(0, Math.min(1, ((obstacle.x - target.x) * dx + (obstacle.z - target.z) * dz) / length)) : 0;
  const distance = Math.hypot(target.x + dx * u - obstacle.x, target.z + dz * u - obstacle.z);
  return distance < obstacle.radius && target.y + (camera.y - target.y) * u < obstacle.top;
}
