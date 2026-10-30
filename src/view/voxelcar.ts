// The player's car sculpted from its body profile (src/data/carprofiles.json, made by Qwen and checked by
// schemas/carprofiles.ts). The same CarRig contract as the block body in carmesh.ts: damage pads, pop-off
// parts, spinning wheels and the cockpit dash all behave identically; only the body is a cloud of voxels.
import * as THREE from 'three';
import profilesJson from '../data/carprofiles.json';
import type { Design, Driver } from '../save.ts';
import type { Car } from '../sim/economy.ts';
import { carProfileErrors, profileVsCar, type CarBodyProfile } from '../../schemas/carprofiles.ts';
import { box, buildCockpit, buildDriver, type Lookup } from './cockpit.ts';
import { carVoxels, shade, GLASS, GLASS_DIM, HEAD, TAIL, type VoxelModel } from './voxels.ts';
import { DEFAULT_PAINT, paintTexture, TAIL_DIM, type CarRig } from './carmesh.ts';

const byId = new Map<string, CarBodyProfile>();
for (const p of profilesJson as unknown as CarBodyProfile[]) if (!carProfileErrors(p).length) byId.set(p.id, p);

/** The profile for a car, if it exists and fits its metres; the scene falls back to the block body without one. */
export function voxelProfileFor(car: Car): CarBodyProfile | undefined {
  const p = byId.get(car.id);
  return p && !profileVsCar(p, car.size).length ? p : undefined;
}

/** The design's paint canvas sampled per voxel, colours rounded to a few buckets so few InstancedMeshes appear. */
function paintSampler(car: Car, design: Design, find: Lookup): (xm: number, ym: number, zm: number) => string {
  const [len, tall] = car.size;
  const tex = paintTexture(design, find);
  const cv = tex.image as HTMLCanvasElement;
  const data = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
  tex.dispose();
  const step = (n: number) => Math.round(n / 85) * 85;
  const cache = new Map<number, string>();
  return (xm, ym, zm) => {
    const u = Math.min(cv.width - 1, Math.max(0, Math.round((zm / len + 0.5) * (cv.width - 1))));
    const v = Math.min(cv.height - 1, Math.max(0, Math.round((1 - ym / tall) * (cv.height - 1))));
    const i = (v * cv.width + u) * 4;
    const key = (step(data[i]) << 16) | (step(data[i + 1]) << 8) | step(data[i + 2]);
    let hex = cache.get(key);
    if (!hex) { hex = `#${key.toString(16).padStart(6, '0')}`; cache.set(key, hex); }
    return hex;
  };
}

/** Forward is +z. The body is one InstancedMesh per colour; wheels are groups so steering and spinning work. */
export function buildVoxelCar(car: Car, design: Design, driver: Driver, find: Lookup): CarRig {
  const [len, tall, wide] = car.size;
  const p = voxelProfileFor(car) ?? byId.get('hatchback')!;
  const sculpt = carVoxels(p, car.size, paintSampler(car, design, find));
  const vs = sculpt.body.size, fill = sculpt.body.fill ?? 0.97;

  const root = new THREE.Group(), body = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: '#23262e' });
  const basePaint = find(design.paint)?.colors[0] ?? DEFAULT_PAINT;
  const kit = find(design.body);
  const trim = kit ? new THREE.MeshLambertMaterial({ color: kit.colors[0] }) : dark;
  const heads = new THREE.MeshBasicMaterial({ color: '#fff3c0' }), tails = new THREE.MeshBasicMaterial({ color: TAIL_DIM });
  const glassMat = new THREE.MeshLambertMaterial({ color: '#8fd0ea', transparent: true, opacity: 0.32 });

  const mats = new Map<string, THREE.Material>();
  const matFor = (color: string): THREE.Material => {
    if (color === TAIL || color === shade(TAIL, 0.14)) return tails; // the brake swap reaches every tail voxel
    if (color === HEAD || color === shade(HEAD, 0.14)) return heads;
    if (color === GLASS || color === GLASS_DIM || color === shade(GLASS, 0.14) || color === shade(GLASS_DIM, 0.14)) return glassMat;
    let m = mats.get(color);
    if (!m) { m = new THREE.MeshLambertMaterial({ color }); mats.set(color, m); }
    return m;
  };

  const geo = new THREE.BoxGeometry(1, 1, 1);
  const matrix = new THREE.Matrix4();
  const instance = (model: VoxelModel, off: (x: number, y: number, z: number) => [number, number, number]): THREE.InstancedMesh[] => {
    const meshes: THREE.InstancedMesh[] = [];
    for (const [color, cells] of model.byColor) {
      const mesh = new THREE.InstancedMesh(geo, matFor(color), cells.length);
      cells.forEach(([x, y, z], i) => {
        const [px, py, pz] = off(x, y, z);
        matrix.makeScale(vs * fill, vs * fill, vs * fill);
        matrix.setPosition(px, py, pz);
        mesh.setMatrixAt(i, matrix);
      });
      mesh.castShadow = true;
      meshes.push(mesh);
    }
    return meshes;
  };

  // x and z cells count from the middle, y from the ground: the body sits on the world floor.
  for (const mesh of instance(sculpt.body, (x, y, z) => [x * vs, (y + 0.5) * vs, z * vs])) body.add(mesh);

  // Body kits and the taxi sign stay plain boxes on top of the voxels, as on the block body.
  const roof = p.cabin.height * tall, belt = p.cabin.belt * tall;
  const cabLen = (p.cabin.front - p.cabin.back) * len, cabZ = ((p.cabin.front + p.cabin.back) / 2 - 0.5) * len;
  if (kit?.style === 'spoiler' || kit?.style === 'signature') {
    body.add(box(wide * 0.92, 0.07, 0.34, trim, 0, p.sill + (roof - p.sill) * 0.55, -len * 0.45));
    for (const s of [-1, 1]) body.add(box(0.07, 0.34, 0.2, trim, (s * wide) / 3, p.sill + (roof - p.sill) * 0.55 - 0.18, -len * 0.45));
  }
  if (kit?.style === 'sport_kit' || kit?.style === 'signature') {
    body.add(box(wide * 1.02, 0.12, len * 1.02, trim, 0, p.sill - 0.02, 0));
    body.add(box(wide * 0.9, 0.08, 0.2, trim, 0, p.sill + 0.02, len / 2 + 0.08));
  }
  if (kit?.style === 'signature') for (const s of [-1, 1]) body.add(box(0.05, 0.1, len * 0.86, new THREE.MeshBasicMaterial({ color: kit.colors[1] }), (s * wide) / 2 + s * 0.03, (p.sill + belt) / 2, 0));
  if (car.id === 'taxi') body.add(box(0.7, 0.2, 0.26, new THREE.MeshLambertMaterial({ color: '#ffd23e', emissive: '#a07a00' }), 0, roof + 0.14, cabZ));

  // Damage under the paint: bruises per face, bumpers and mirrors the DamageRig can pop off.
  const bruise = new THREE.MeshLambertMaterial({ color: '#3a2e2b' });
  const frontTop = p.panel[p.panel.length - 1].v * tall, backTop = p.panel[0].v * tall;
  const midTop = p.panel[Math.floor(p.panel.length / 2)].v * tall, halfW = Math.max(...p.width.map((k) => k.v)) * wide / 2;
  const crush = {
    front: box(wide * 0.78, (frontTop - p.sill) * 0.55, 0.1, bruise, 0, p.sill + (frontTop - p.sill) * 0.3, len / 2 + 0.02),
    back: box(wide * 0.78, (backTop - p.sill) * 0.55, 0.1, bruise, 0, p.sill + (backTop - p.sill) * 0.3, -len / 2 - 0.02),
    left: box(0.1, (midTop - p.sill) * 0.55, len * 0.64, bruise, -halfW - 0.02, p.sill + (midTop - p.sill) * 0.3, 0),
    right: box(0.1, (midTop - p.sill) * 0.55, len * 0.64, bruise, halfW + 0.02, p.sill + (midTop - p.sill) * 0.3, 0),
  };
  for (const pad of Object.values(crush)) { pad.visible = false; body.add(pad); }
  const fragile: { mesh: THREE.Object3D; side: 'front' | 'back' | 'left' | 'right' }[] = [];
  const paintBox = new THREE.MeshLambertMaterial({ color: basePaint });
  for (const s of [-1, 1]) {
    const b = box(wide * 0.94, 0.16, 0.16, paintBox, 0, p.sill + 0.09, s * (len / 2 + 0.05));
    body.add(b);
    fragile.push({ mesh: b, side: s > 0 ? 'front' : 'back' });
  }
  for (const s of [-1, 1]) {
    const mirror = new THREE.Group();
    mirror.add(box(0.12, 0.05, 0.05, dark, s * 0.06, 0, 0));
    mirror.add(box(0.05, 0.15, 0.13, trim, s * 0.16, 0.03, 0));
    mirror.position.set(s * wide / 2, belt + (roof - belt) * 0.55, cabZ + cabLen * 0.42);
    body.add(mirror);
    fragile.push({ mesh: mirror, side: s > 0 ? 'right' : 'left' });
  }
  root.add(body);

  const seat = buildDriver(driver, find);
  seat.position.set(-wide * 0.2, p.sill + 0.12, cabZ - cabLen * 0.06);
  body.add(seat);

  // Voxel wheels: a steer group holding a roll group, so rig.front steers and rig.wheels spins.
  const wheels: THREE.Object3D[] = [], front: THREE.Object3D[] = [];
  for (const w of sculpt.wheels) {
    const cells = [...w.model.byColor.values()].flat();
    const cY = Math.max(...cells.map((cell) => cell[1])) / 2; // the hub plane, in voxel indices
    const steer = new THREE.Group(), roll = new THREE.Group();
    for (const mesh of instance(w.model, (x, y, z) => [x * vs, (y - cY) * vs, z * vs])) roll.add(mesh);
    steer.add(roll);
    steer.position.set(w.x, sculpt.wheelRadius, w.z - len / 2);
    root.add(steer);
    wheels.push(roll);
    if (w.front) front.push(steer);
  }

  // Seen only from the cockpit camera, which hides the body. Everything sits below the sightline.
  const skin = new THREE.MeshLambertMaterial({ color: basePaint });
  const { dash, dashCanvas, dashTex, hands, eye } = buildCockpit(car.size, { floor: p.sill, deck: belt - p.sill, cabZ, cabLen }, skin, dark, driver, find);
  root.add(dash);
  return { root, body, wheels, front, dash, dashCanvas, dashTex, hands, eye, tails, heads, crush, fragile };
}
