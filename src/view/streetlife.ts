// What makes the town look lived in, drawn cheaply: instanced furniture, parked cars, people, and town traffic. Traffic and
// parked cars share three low-poly bodies, and traffic bends in the vertex shader from a per-car dent attribute,
// the same accordion as the player's foldSkin, so sixteen wrecks cost no more than sixteen clean cars.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Traffic } from '../sim/traffic.ts';
import { FURNITURE_KINDS, type Furniture, type ParkedCar, type Town, type Vec } from '../sim/town.ts';
import type { Walkers } from '../sim/walkers.ts';
import { TAIL_BRAKE, TAIL_DIM } from './carmesh.ts';
import type { Part } from '../../schemas/content.ts';
import { paintedMaterial, partsGeometry } from './parts.ts';

const part = (shape: Part['shape'], x: number, y: number, z: number, w: number, h: number, l: number, color: string): Part => ({ shape, x, y, z, w, h, l, color });

// White parts take each instance's tint, for hedges and containers.
const FURNITURE_PARTS: Record<(typeof FURNITURE_KINDS)[number], Part[]> = {
  bench: [part('box', 0, 0.42, 0, 1.7, 0.08, 0.45, '#8a5a34'), part('box', 0, 0.62, -0.2, 1.7, 0.42, 0.07, '#8a5a34'), part('box', -0.7, 0, 0, 0.09, 0.44, 0.44, '#33363d'), part('box', 0.7, 0, 0, 0.09, 0.44, 0.44, '#33363d')],
  bin: [part('cylinder', 0, 0, 0, 0.5, 0.95, 0.5, '#2f5d50'), part('cylinder', 0, 0.95, 0, 0.56, 0.1, 0.56, '#23262e')],
  planter: [part('box', 0, 0, 0, 1.1, 0.55, 1.1, '#8d8f98'), part('cone', 0, 0.55, 0, 1.15, 1, 1.15, '#3f9a57')],
  bollard: [part('cylinder', 0, 0, 0, 0.2, 0.95, 0.2, '#23262e'), part('cylinder', 0, 0.75, 0, 0.22, 0.08, 0.22, '#f4efd8')],
  cycle_rack: [part('box', -0.5, 0.4, 0, 0.06, 0.8, 0.7, '#9aa0ab'), part('box', 0.5, 0.4, 0, 0.06, 0.8, 0.7, '#9aa0ab'), part('box', 0, 0.55, 0, 1.1, 0.06, 0.06, '#9aa0ab')],
  bus_shelter: [part('box', 0, 2.3, 0, 3.4, 0.1, 1.5, '#3d4a5c'), part('box', 0, 0, -0.65, 3.3, 2.3, 0.05, '#a9d2e4'), part('box', -1.65, 0, 0, 0.06, 2.3, 1.4, '#3d4a5c'), part('box', 1.65, 0, 0, 0.06, 2.3, 1.4, '#3d4a5c'), part('box', 0, 0.45, -0.4, 2.2, 0.08, 0.34, '#8a5a34')],
  hedge: [part('box', 0, 0, 0, 1, 0.95, 0.6, '#ffffff')],
  container: [part('box', 0, 0, 0, 2.44, 2.6, 6.06, '#ffffff'), part('box', 0, 2.6, 0, 2.3, 0.05, 5.9, '#c9ccd2')],
  pallets: [part('box', 0, 0, 0, 1.2, 0.15, 1.2, '#a9794a'), part('box', 0, 0.15, 0, 1.1, 0.9, 1.1, '#c49a66'), part('box', 1.5, 0, 0.4, 1.2, 0.15, 1.2, '#a9794a'), part('box', 1.5, 0.15, 0.4, 1, 0.6, 1, '#b08a58')],
};

const PARKED_DRAWN = 60, PARKED_REFRESH_S = 1; // only the parked cars nearest the player are drawn, re-picked now and then

const hedgeGreens = ['#3f8a4d', '#4c9a58', '#37794a'], boxColours = ['#b0473a', '#3d6fa8', '#c28a2e', '#3f7f6a', '#6a6f78'];

function buildFurniture(group: THREE.Group, list: readonly Furniture[]) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scale = new THREE.Vector3(), c = new THREE.Color();
  for (const kind of FURNITURE_KINDS) {
    const of = list.filter((f) => f.kind === kind);
    if (!of.length) continue;
    const mesh = new THREE.InstancedMesh(partsGeometry(FURNITURE_PARTS[kind]), paintedMaterial(), of.length);
    of.forEach((f, i) => {
      mesh.setMatrixAt(i, m.compose(pos.set(f.x, 0, f.z), q.setFromAxisAngle(up, f.heading), scale.set(kind === 'hedge' ? f.len : 1, 1, 1)));
      const shade = (f.tint ?? (i * 0.37) % 1);
      mesh.setColorAt(i, c.set(kind === 'hedge' ? hedgeGreens[i % 3] : kind === 'container' ? boxColours[Math.floor(shade * 5)] : '#ffffff'));
    });
    mesh.frustumCulled = false;
    group.add(mesh);
  }
}

type CarShape = { body: [number, number][]; cabin: { rear: number; front: number; rearTop: number; frontTop: number; base: number; top: number }; half: number; van?: boolean };

// Side-on outlines of a town car, tail to nose, in metres; facing +z. Real cars of these kinds are 3.9-5 m long.
export const CAR_SHAPES: CarShape[] = [
  { body: [[-2.2, 0.3], [-2.2, 0.82], [-2.0, 0.92], [-1.3, 0.94], [0.95, 0.94], [1.9, 0.76], [2.2, 0.62], [2.2, 0.3]], cabin: { rear: -1.5, front: 1.0, rearTop: -0.95, frontTop: 0.2, base: 0.94, top: 1.44 }, half: 0.9 }, // saloon
  { body: [[-1.9, 0.3], [-1.9, 0.95], [-1.75, 1], [0.8, 1], [1.65, 0.8], [1.9, 0.66], [1.9, 0.3]], cabin: { rear: -1.82, front: 0.85, rearTop: -1.45, frontTop: 0.1, base: 1, top: 1.5 }, half: 0.87 }, // hatchback
  { body: [[-2.45, 0.32], [-2.45, 1.05], [1.15, 1.05], [2.0, 0.9], [2.35, 0.7], [2.35, 0.32]], cabin: { rear: -2.45, front: 1.2, rearTop: -2.45, frontTop: 0.55, base: 1.05, top: 2.05 }, half: 0.98, van: true }, // van
];
const WHEEL_R = 0.33;

/** A town car from its outline: flat-shaded, with painted pillars, separate panes of glass, bumpers and round wheels. White panels take each car's paint. */
export function carGeometry(shape: CarShape): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], white = new THREE.Color('#ffffff'), glass = new THREE.Color('#5f7f96'), rubber = new THREE.Color('#25282e'), silver = new THREE.Color('#c4c7cd');
  type P = [number, number, number];
  const tri = (a: P, b: P, c: P, colour: THREE.Color) => { pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) col.push(colour.r, colour.g, colour.b); };
  const face = (a: P, b: P, c: P, d: P, colour: THREE.Color) => { tri(a, b, c, colour); tri(a, c, d, colour); };
  /** A pane set into a four-cornered panel: u along it, v up it, nudged out so it sits proud of the paint. */
  const pane = (a: P, b: P, c: P, d: P, u0: number, u1: number, v0: number, v1: number, out: P) => {
    const at = (u: number, v: number): P => [0, 1, 2].map((k) => (a[k] + (b[k] - a[k]) * u) * (1 - v) + (d[k] + (c[k] - d[k]) * u) * v + out[k] * 0.012) as P;
    face(at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1), glass);
  };
  const { body, cabin: c, half } = shape;
  const waist = 0.62, across = (y: number) => half - Math.max(0, y - waist) * 0.28; // the sides draw in above the waist
  for (let i = 0; i < body.length; i++) {
    const [z0, y0] = body[i], [z1, y1] = body[(i + 1) % body.length];
    face([-across(y0), y0, z0], [-across(y1), y1, z1], [across(y1), y1, z1], [across(y0), y0, z0], white); // round the outline, across the car
  }
  for (const s of [1, -1]) for (let i = 1; i < body.length - 1; i++) { // the flanks, fanned from the first point
    const pt = (k: number): P => [s * across(body[k][1]), body[k][1], body[k][0]];
    if (s > 0) tri(pt(0), pt(i), pt(i + 1), white); else tri(pt(0), pt(i + 1), pt(i), white);
  }
  const low = across(c.base) - 0.03, high = low - 0.17, r = c.rear, f = c.front, rt = c.rearTop, ft = c.frontTop, y0 = c.base, y1 = c.top;
  face([-high, y1, rt], [-high, y1, ft], [high, y1, ft], [high, y1, rt], white); // the roof
  const screen: [P, P, P, P] = [[-low, y0, f], [low, y0, f], [high, y1, ft], [-high, y1, ft]], back: [P, P, P, P] = [[low, y0, r], [-low, y0, r], [-high, y1, rt], [high, y1, rt]];
  face(...screen, white);
  face(...back, white);
  pane(...screen, 0.07, 0.93, 0.08, 0.9, [0, 0.6, 0.8]);
  if (!shape.van) pane(...back, 0.1, 0.9, 0.12, 0.88, [0, 0.6, -0.8]);
  for (const s of [1, -1]) {
    const a: P = [s * low, y0, r], b: P = [s * low, y0, f], d: P = [s * high, y1, ft], e: P = [s * high, y1, rt];
    if (s > 0) face(a, b, d, e, white); else face(a, e, d, b, white);
    if (!shape.van) pane(a, b, d, e, 0.1, 0.5, 0.12, 0.88, [s, 0.2, 0]); // the rear door's window, then the B pillar
    pane(a, b, d, e, shape.van ? 0.56 : 0.54, 0.9, 0.12, 0.88, [s, 0.2, 0]);
    // A dark rubbing strip along the door bottoms.
    face([s * (half + 0.005), 0.42, Math.min(...body.map((p) => p[0])) + 0.15], [s * (half + 0.005), 0.42, Math.max(...body.map((p) => p[0])) - 0.15], [s * (half + 0.005), 0.5, Math.max(...body.map((p) => p[0])) - 0.15], [s * (half + 0.005), 0.5, Math.min(...body.map((p) => p[0])) + 0.15], rubber);
  }
  // Every face turned to look outward from the car's middle, so no panel is ever culled from the side you're looking at.
  const midZ = (Math.min(...body.map((p) => p[0])) + Math.max(...body.map((p) => p[0]))) / 2;
  for (let i = 0; i < pos.length; i += 9) {
    const ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2], vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = (pos[i] + pos[i + 3] + pos[i + 6]) / 3, cy = (pos[i + 1] + pos[i + 4] + pos[i + 7]) / 3 - 0.75, cz = (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3 - midZ;
    if (nx * cx + ny * cy + nz * cz >= 0) continue;
    for (let k = 0; k < 3; k++) [pos[i + 3 + k], pos[i + 6 + k]] = [pos[i + 6 + k], pos[i + 3 + k]];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const tinted = (geo: THREE.BufferGeometry, colour: THREE.Color) => {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    flat.deleteAttribute('uv');
    flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: flat.getAttribute('position').count }, () => [colour.r, colour.g, colour.b]).flat(), 3));
    return flat;
  };
  const zs = body.map((p) => p[0]), tail = Math.min(...zs), nose = Math.max(...zs), wheelZ = [tail + 0.8, nose - 0.72];
  const parts = wheelZ.flatMap((z) => [-1, 1].flatMap((s) => [
    tinted(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.22, 14).rotateZ(Math.PI / 2).translate(s * (half - 0.09), WHEEL_R, z), rubber),
    tinted(new THREE.CylinderGeometry(0.17, 0.17, 0.24, 10).rotateZ(Math.PI / 2).translate(s * (half - 0.09), WHEEL_R, z), silver),
  ]));
  for (const z of [tail - 0.03, nose + 0.03]) parts.push(tinted(new THREE.BoxGeometry(half * 2 - 0.08, 0.2, 0.1).translate(0, 0.42, z), rubber));
  for (const s of [1, -1]) {
    parts.push(tinted(new THREE.BoxGeometry(0.2, 0.09, 0.1).translate(s * (low + 0.09), c.base + 0.12, c.front - 0.28), rubber));
    parts.push(tinted(new THREE.BoxGeometry(0.38, 0.14, 0.05).translate(s * (half - 0.28), 0.7, tail - 0.01), new THREE.Color('#a12a26'))); // lamps of their own, for the cars that are parked
    parts.push(tinted(new THREE.BoxGeometry(0.36, 0.12, 0.05).translate(s * (half - 0.28), 0.56, nose + 0.01), new THREE.Color('#f5ecc8')));
  }
  return mergeGeometries([g, ...parts])!;
}

/** Each car's paint goes on its white panels only, so tyres, trim and glass keep their own colours. */
const paintOnlyPanels = (vertex: string) => vertex.replace('#include <color_vertex>', '#include <color_vertex>\n  if (color.r < 0.95 || color.g < 0.95 || color.b < 0.95) vColor.rgb = color.rgb;');

function parkedMaterial(): THREE.MeshLambertMaterial {
  const m = paintedMaterial();
  m.onBeforeCompile = (shader) => { shader.vertexShader = paintOnlyPanels(shader.vertexShader); };
  m.customProgramCacheKey = () => 'town-car-paint';
  return m;
}

/** The same paint, with a dent attribute that folds the car up in the vertex shader. */
function bendingMaterial(): THREE.MeshLambertMaterial {
  const m = paintedMaterial();
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = paintOnlyPanels(shader.vertexShader)
      .replace('#include <common>', '#include <common>\nattribute vec4 dent;\nfloat fold(float s, float edge, float d) { float start = edge - d * 2.3; if (s <= start || d <= 0.0) return s; return start + (s - start) * 0.565; }')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { float z = transformed.z, x = transformed.x;
          transformed.z = fold(z, 2.05, dent.x * 0.46);
          transformed.z = -fold(-transformed.z, 2.05, dent.y * 0.4);
          transformed.x = fold(x, 0.9, dent.z * 0.2);
          transformed.x = -fold(-transformed.x, 0.9, dent.w * 0.2);
          float top = step(0.75, transformed.y);
          transformed.y += sin(z * 21.0) * top * (dent.x * step(0.9, z) + dent.y * step(z, -0.9)) * 0.06; }`);
  };
  m.customProgramCacheKey = () => 'town-car-dent';
  return m;
}

export class StreetLife {
  private cars: THREE.InstancedMesh[] = [];
  private tails: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  private dents: THREE.InstancedBufferAttribute[] = [];
  private torso: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private legs: [THREE.InstancedMesh, THREE.InstancedMesh];
  private clock = 0;
  private parked: THREE.InstancedMesh[] = [];
  private parkedList: readonly ParkedCar[];
  private parkedClock = 0;

  constructor(scene: THREE.Scene, town: Town, traffic: Traffic, walkers: Walkers) {
    const group = new THREE.Group();
    scene.add(group);
    buildFurniture(group, town.furniture);
    const c = new THREE.Color(), n = traffic.cars.length, kinds = CAR_SHAPES.length;
    this.parkedList = town.parked;
    const lamp = mergeGeometries([-1, 1].map((s) => new THREE.BoxGeometry(0.36, 0.13, 0.05).translate(s * 0.6, 0, 0)))!;
    this.tails = new THREE.InstancedMesh(lamp, new THREE.MeshBasicMaterial({ color: '#ffffff' }), n);
    this.heads = new THREE.InstancedMesh(lamp, new THREE.MeshBasicMaterial({ color: '#ffffff' }), n);
    CAR_SHAPES.forEach((shape, k) => {
      const body = carGeometry(shape), drive = body.clone(), mine = traffic.cars.filter((_, i) => i % kinds === k);
      const parked = new THREE.InstancedMesh(body, parkedMaterial(), PARKED_DRAWN);
      parked.setColorAt(0, c.set('#ffffff'));
      parked.count = 0;
      parked.frustumCulled = false;
      group.add(parked);
      this.parked.push(parked);
      const dents = new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 4), 4);
      dents.setUsage(THREE.DynamicDrawUsage);
      drive.setAttribute('dent', dents);
      const cars = new THREE.InstancedMesh(drive, bendingMaterial(), mine.length);
      mine.forEach((car, i) => cars.setColorAt(i, c.setHSL(car.colour, 0.45, 0.6)));
      cars.frustumCulled = false;
      cars.castShadow = true;
      group.add(cars);
      this.cars.push(cars);
      this.dents.push(dents);
    });
    traffic.cars.forEach((_, i) => {
      this.tails.setColorAt(i, c.set(TAIL_DIM));
      this.heads.setColorAt(i, c.set('#fff3c0'));
    });
    for (const mesh of [this.tails, this.heads]) { mesh.frustumCulled = false; group.add(mesh); }

    // A person, about 1.7 m: separate legs so they can swing, tinted per person.
    const people = walkers.people.length, shirt = new THREE.BoxGeometry(0.44, 0.62, 0.24).translate(0, 1.16, 0), skull = new THREE.SphereGeometry(0.12, 10, 8).translate(0, 1.6, 0), leg = new THREE.BoxGeometry(0.16, 0.84, 0.17).translate(0, -0.42, 0);
    const skin = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    this.torso = new THREE.InstancedMesh(shirt, new THREE.MeshLambertMaterial({ color: '#ffffff' }), people);
    this.head = new THREE.InstancedMesh(skull, skin, people);
    this.legs = [new THREE.InstancedMesh(leg, new THREE.MeshLambertMaterial({ color: '#ffffff' }), people), new THREE.InstancedMesh(leg, new THREE.MeshLambertMaterial({ color: '#ffffff' }), people)];
    const skins = ['#f1c7a6', '#e0ac82', '#b67a50', '#8a5636', '#5f3a24'];
    walkers.people.forEach((w, i) => {
      this.torso.setColorAt(i, c.setHSL(w.shirt, 0.55, 0.55));
      this.head.setColorAt(i, c.set(skins[Math.floor(w.legs * 5)]));
      for (const l of this.legs) l.setColorAt(i, c.setHSL(0.6, 0.25, 0.2 + w.legs * 0.25));
    });
    for (const mesh of [this.torso, this.head, ...this.legs]) { mesh.frustumCulled = false; group.add(mesh); }
  }

  /** Keep the nearest parked cars drawn. Cheap enough at once a second: a plain scan of a list of hundreds. */
  private nearParked(near: Vec) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
    const close = this.parkedList.map((p) => ({ p, d: (p.x - near.x) ** 2 + (p.z - near.z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, PARKED_DRAWN);
    this.parked.forEach((mesh, k) => {
      const mine = close.filter(({ p }) => Math.floor(p.colour * 977) % this.parked.length === k);
      mine.forEach(({ p }, i) => {
        mesh.setMatrixAt(i, m.compose(pos.set(p.x, 0, p.z), q.setFromAxisAngle(up, p.heading), one));
        mesh.setColorAt(i, c.setHSL(p.colour, 0.3 + p.colour * 0.25, 0.42 + ((p.colour * 7) % 1) * 0.3));
      });
      mesh.count = mine.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    });
  }

  draw(dt: number, traffic: Traffic, walkers: Walkers, length: number, near: Vec) {
    this.clock += dt;
    if ((this.parkedClock -= dt) <= 0) { this.parkedClock = PARKED_REFRESH_S; this.nearParked(near); }
    const m = new THREE.Matrix4(), c = new THREE.Color(), blink = this.clock % 1 < 0.5;
    const kinds = CAR_SHAPES.length;
    traffic.cars.forEach((car, i) => {
      const k = i % kinds, at = Math.floor(i / kinds), half = k === 2 ? length / 2 + 0.35 : k === 1 ? length / 2 - 0.15 : length / 2 + 0.15;
      this.cars[k].setMatrixAt(at, m.makeRotationY(car.heading).setPosition(car.x, 0, car.z));
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading), d = car.dents;
      this.dents[k].setXYZW(at, d.front, d.back, d.left, d.right);
      const hazard = car.wreck > 0, rear = half + 0.03 - d.back * 0.4, nose = half + 0.03 - d.front * 0.46;
      this.tails.setMatrixAt(i, m.makeRotationY(car.heading).setPosition(car.x - fx * rear, 0.78, car.z - fz * rear));
      this.tails.setColorAt(i, c.set(hazard ? (blink ? '#ff9a1f' : TAIL_DIM) : car.braking ? TAIL_BRAKE : TAIL_DIM));
      this.heads.setMatrixAt(i, m.makeRotationY(car.heading).setPosition(car.x + fx * nose, d.front > 0.6 ? -5 : 0.62, car.z + fz * nose)); // a smashed nose has no lamps
      this.heads.setColorAt(i, c.set(hazard ? (blink ? '#ff9a1f' : '#54504a') : '#fff3c0'));
    });
    for (const k of this.cars.keys()) this.dents[k].needsUpdate = this.cars[k].instanceMatrix.needsUpdate = true;
    this.tails.instanceMatrix.needsUpdate = this.heads.instanceMatrix.needsUpdate = true;
    this.tails.instanceColor!.needsUpdate = this.heads.instanceColor!.needsUpdate = true;

    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(1, 0, 0), swing = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    walkers.people.forEach((w, i) => {
      const bob = Math.abs(Math.sin(w.phase)) * 0.03, sway = Math.sin(w.phase) * 0.5;
      q.setFromAxisAngle(up, w.heading);
      s.setScalar(w.tall);
      this.torso.setMatrixAt(i, m.compose(p.set(w.x, bob, w.z), q, s));
      this.head.setMatrixAt(i, m);
      this.legs.forEach((l, k) => {
        const off = (k ? 0.11 : -0.11) * w.tall;
        swing.setFromAxisAngle(side, k ? sway : -sway).premultiply(q);
        p.set(w.x + Math.cos(w.heading) * off, 0.84 * w.tall + bob, w.z - Math.sin(w.heading) * off);
        l.setMatrixAt(i, m.compose(p, swing, s));
      });
    });
    for (const mesh of [this.torso, this.head, ...this.legs]) mesh.instanceMatrix.needsUpdate = true;
  }
}
