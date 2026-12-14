import type { Point3 } from './occlusion';

/**
 * Distance, le long d'un rayon, du premier point dans un cylindre vertical
 * (un arbre vu à la louche), ou `null` si le rayon le manque.
 */
export function rayCylinder(
  origin: Point3,
  direction: Point3,
  cylinder: { x: number; z: number; radius: number; bottom: number; top: number },
): number | null {
  const ox = origin.x - cylinder.x;
  const oz = origin.z - cylinder.z;
  const a = direction.x ** 2 + direction.z ** 2;
  const b = 2 * (ox * direction.x + oz * direction.z);
  const c = ox ** 2 + oz ** 2 - cylinder.radius ** 2;
  const discriminant = b * b - 4 * a * c;
  if (a === 0 || discriminant < 0) return null;
  let enter = (-b - Math.sqrt(discriminant)) / (2 * a);
  let leave = (-b + Math.sqrt(discriminant)) / (2 * a);
  // Restreint le passage dans le cercle à la partie située entre le pied et la cime.
  if (direction.y !== 0) {
    const t1 = (cylinder.bottom - origin.y) / direction.y;
    const t2 = (cylinder.top - origin.y) / direction.y;
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
  } else if (origin.y < cylinder.bottom || origin.y > cylinder.top) return null;
  return leave >= Math.max(enter, 0) ? Math.max(enter, 0) : null;
}
