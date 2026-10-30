// The inside of the car that both rig builders share: the driver sat in the body, and the dash only the
// cockpit camera sees (the body hides itself there). Positions come in as metres from the caller.
import * as THREE from 'three';
import type { CatalogueItem } from '../../schemas/content.ts';
import type { Driver } from '../save.ts';

export type Lookup = (id?: string) => CatalogueItem | undefined;

export const box = (w: number, h: number, l: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);
  mesh.position.set(x, y, z);
  return mesh;
};

export function buildDriver(driver: Driver, find: Lookup): THREE.Group {
  const g = new THREE.Group();
  const outfit = find(driver.outfit), cap = find(driver.cap), glasses = find(driver.sunglasses);
  const skin = new THREE.MeshLambertMaterial({ color: '#e9b48c' });
  const top = new THREE.MeshLambertMaterial({ color: outfit?.colors[0] ?? '#3d6fd1' });
  g.add(box(0.46, 0.5, 0.3, top, 0, 0.25, 0));
  if (outfit) g.add(box(0.48, 0.14, 0.32, new THREE.MeshLambertMaterial({ color: outfit.colors[1] }), 0, 0.3, 0));
  if (outfit?.style === 'costume') g.add(box(0.7, 0.42, 0.06, new THREE.MeshLambertMaterial({ color: outfit.colors[1] }), 0, 0.3, -0.18));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), skin);
  head.position.y = 0.68;
  g.add(head);
  if (cap) { g.add(box(0.38, 0.1, 0.38, new THREE.MeshLambertMaterial({ color: cap.colors[0] }), 0, 0.82, 0)); g.add(box(0.3, 0.04, 0.16, new THREE.MeshLambertMaterial({ color: cap.colors[0] }), 0, 0.78, 0.22)); }
  if (glasses) g.add(box(0.3, 0.07, 0.04, new THREE.MeshLambertMaterial({ color: glasses.colors[0] }), 0, 0.7, 0.16));
  return g;
}

/** Where the cabin sits, in metres: floor height, panel-deck height, roof height, cabin centre along z, cabin length. */
export type Cabin = { floor: number; deck: number; roof: number; cabZ: number; cabLen: number };

/** The cockpit-view dash: frame, bonnet, screen, wheel and hands. Returns its eye point too. */
export function buildCockpit(size: readonly [number, number, number], cab: Cabin, skin: THREE.Material, dark: THREE.Material, driver: Driver, find: Lookup): { dash: THREE.Group; dashCanvas: HTMLCanvasElement; dashTex: THREE.CanvasTexture; hands: THREE.Group; eye: { x: number; y: number; z: number } } {
  const [len, , wide] = size;
  const dash = new THREE.Group();
  const eye = { x: -wide * 0.2, y: cab.roof - 0.2, z: cab.cabZ - cab.cabLen * 0.12 };
  const shield = cab.cabZ + cab.cabLen * 0.45;
  const cabH = cab.roof - cab.floor - cab.deck;
  const frame = new THREE.MeshLambertMaterial({ color: '#2b2f3a' });
  dash.add(box(wide * 0.98, 0.14, 0.5, frame, 0, eye.y - 0.3, shield - 0.2));
  dash.add(box(wide * 0.92, 0.1, len / 2 - shield, skin, 0, eye.y - 0.36, (shield + len / 2) / 2));
  for (const s of [-1, 1]) dash.add(box(0.07, cabH, 0.07, frame, (s * wide) / 2.3, cab.floor + cab.deck + cabH / 2, shield));
  dash.add(box(wide * 0.9, 0.08, 0.3, frame, 0, cab.roof + 0.02, shield - 0.1));
  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 256;
  dashCanvas.height = 96;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), new THREE.MeshBasicMaterial({ map: dashTex }));
  panel.rotation.y = Math.PI;
  panel.position.set(eye.x + 0.34, eye.y - 0.18, shield - 0.42);
  dash.add(panel);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 18), dark);
  wheel.position.set(eye.x, eye.y - 0.3, eye.z + 0.58);
  dash.add(wheel);
  const hands = new THREE.Group();
  const gloves = find(driver.gloves);
  const hand = new THREE.MeshLambertMaterial({ color: gloves?.colors[0] ?? '#e9b48c' });
  for (const s of [-1, 1]) hands.add(box(0.06, 0.07, 0.06, hand, s * 0.17, 0, 0));
  hands.position.copy(wheel.position);
  dash.add(hands);
  dash.visible = false;
  return { dash, dashCanvas, dashTex, hands, eye };
}
