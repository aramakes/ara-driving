/**
 * The cars as voxels (the way armored-tactics builds its world): a solid of whole
 * voxels, only its shell kept, one voxel in five a shade darker. Pure — no three
 * here; src/view/voxelcar.ts meshes these models into a CarRig. The sculptor reads
 * a car profile (schemas/carprofiles.ts) and its metres, so every shape stays true
 * to the car's size.
 */
import type { CarBodyProfile, ProfileKey } from '../../schemas/carprofiles.ts';

export type VoxelCell = readonly [number, number, number];

/** Voxels grouped by colour: positions in voxel units (x across, y up from the ground, z nose-ward), size world units each. */
export interface VoxelModel {
  readonly byColor: ReadonlyMap<string, readonly VoxelCell[]>;
  /** World units per voxel. */
  readonly size: number;
  /** Voxels in all (for the tests and a sanity check). */
  readonly count: number;
  /** A key that changes when the model would look different (to rebuild only then). */
  readonly key: string;
  /** How much of its cell each voxel fills (absent: 0.98, a hairline between voxels). */
  readonly fill?: number;
}

/** A colour a shade darker (k 0..1 of the way to black). */
export function shade(color: string, k: number): string {
  const n = Number.parseInt(color.slice(1), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) * (1 - k));
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

/** A small stable hash of a voxel. */
function spot(x: number, y: number, z: number): number {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return (h ^ (h >>> 15)) >>> 0;
}

/** How many voxels of `size` span `length` (at least one). */
export const voxelsFor = (length: number, size: number): number => Math.max(1, Math.round(length / size));

/** Keep only the shell of a cell test: a voxel buried on all six sides never shows. */
function shellOnly(has: BoundedHas): VoxelCell[] {
  const out: VoxelCell[] = [];
  for (let x = has.min[0]; x <= has.max[0]; x++)
    for (let y = has.min[1]; y <= has.max[1]; y++)
      for (let z = has.min[2]; z <= has.max[2]; z++) {
        if (!has(x, y, z)) continue;
        if (has(x - 1, y, z) && has(x + 1, y, z) && has(x, y - 1, z) && has(x, y + 1, z) && has(x, y, z - 1) && has(x, y, z + 1)) continue;
        out.push([x, y, z]);
      }
  return out;
}

/** Bounds a cell test answers inside, for the shell pass. */
interface Bounds { min: [number, number, number]; max: [number, number, number] }
type BoundedHas = ((x: number, y: number, z: number) => boolean) & Bounds;

/**
 * A solid `nx` x `ny` x `nz` voxels, `size` world units each, of the cells
 * `inside(x, y, z)` keeps (x and z counted from the middle, y from the ground),
 * only those on its surface; one voxel in five a shade darker. `color` may pick a colour per voxel.
 */
export function voxelSolid(nx: number, ny: number, nz: number, size: number, color: string | ((x: number, y: number, z: number) => string | null), inside: (x: number, y: number, z: number) => boolean = () => true): VoxelModel {
  const x0 = -Math.floor((nx - 1) / 2), z0 = -Math.floor((nz - 1) / 2);
  const has: BoundedHas = Object.assign(
    (x: number, y: number, z: number) => x >= x0 && x < x0 + nx && y >= 0 && y < ny && z >= z0 && z < z0 + nz && inside(x, y, z),
    { min: [x0, 0, z0] as [number, number, number], max: [x0 + nx - 1, ny - 1, z0 + nz - 1] as [number, number, number] },
  );
  const byColor = new Map<string, VoxelCell[]>();
  let count = 0;
  for (const [x, y, z] of shellOnly(has)) {
    const base = typeof color === 'string' ? color : color(x, y, z);
    if (base === null) continue;
    const c = spot(x, y, z) % 5 === 0 ? shade(base, 0.14) : base;
    byColor.set(c, [...(byColor.get(c) ?? []), [x, y, z]]);
    count++;
  }
  return { byColor, size, count, key: `solid|${nx}x${ny}x${nz}|${size}|${typeof color === 'string' ? color : 'fn'}` };
}

/** The line's height (v) at z, lerping between its points. */
function at(keys: readonly ProfileKey[], z: number): number {
  let lo = keys[0], hi = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) if (z >= keys[i].z && z <= keys[i + 1].z) { lo = keys[i]; hi = keys[i + 1]; break; }
  const t = hi.z === lo.z ? 0 : (z - lo.z) / (hi.z - lo.z);
  return lo.v + (hi.v - lo.v) * t;
}

// The non-paint slots, exported so the mesh builder knows which voxels need glow materials.
export const GLASS = '#9fd4e8', GLASS_DIM = '#8fc4d8', TRIM = '#3a3a40', HEAD = '#fff2c0', TAIL = '#c8322a', ARCH = '#26262a';
const TIRE = '#1b1b1f', TIRE_DIM = '#171719', RIM = '#c8c8cc', RIM_DIM = '#b0b0b4', HUB = '#8a8a90';

/** A car sculpted from its profile: the body, and each wheel as its own model (hub at its centre). */
export interface CarVoxels {
  readonly body: VoxelModel;
  /** Wheel models centred on their hubs (x across, y up, z along the car); place them at these metres. */
  readonly wheels: { readonly model: VoxelModel; readonly x: number; readonly z: number; readonly front: boolean }[];
  readonly wheelRadius: number;
  readonly wheelWidth: number;
}

/**
 * Sculpt a car: voxels about `vox` across (default: a 26-deep grid on the body's smaller span).
 * `paint` colours the body panels from the voxel's position in metres; glass, trim, lights, arches and tyres come from their own slots.
 */
export function carVoxels(p: CarBodyProfile, size: readonly [number, number, number], paint: string | ((xm: number, ym: number, zm: number) => string), vox?: number): CarVoxels {
  const [len, tall, wide] = size;
  const vs = vox ?? Math.min(tall, wide) / 26;
  const nx = voxelsFor(wide, vs), ny = voxelsFor(tall, vs), nz = voxelsFor(len, vs);
  const x0 = -Math.floor((nx - 1) / 2), z0 = -Math.floor((nz - 1) / 2);
  const zfOf = (z: number) => (nz === 1 ? 0.5 : (z - z0) / (nz - 1));
  const ymOf = (y: number) => (ny === 1 ? 0 : (y / (ny - 1)) * tall);
  const xmOf = (x: number) => (nx === 1 ? 0 : ((x - x0) / (nx - 1) - 0.5) * wide);
  const wheelR = p.wheels.radius, axleR = wheelR + vs * 1.5, belt = p.cabin.belt * tall, roof = p.cabin.height * tall;
  const axles = [p.wheels.rear, p.wheels.front];

  const inside = (x: number, y: number, z: number) => {
    const ym = ymOf(y), xm = xmOf(x), zf = zfOf(z), zm = zf * len;
    if (ym < p.sill) return false; // open underneath: the sill is the floor
    if (ym > at(p.panel, zf) * tall) return false; // under the top line
    if (Math.abs(xm) > at(p.width, zf) * wide / 2) return false; // inside the width line
    for (const az of axles) {
      const dy = ym - wheelR, dz = zm - az * len;
      if (dy * dy + dz * dz < axleR * axleR) return false; // a wheel arch, tunnelled right through
    }
    // The cabin: a glass house with raked ends, standing on the body.
    if (zf > p.cabin.back - p.cabin.rakeR && zf < p.cabin.front + p.cabin.rakeF && ym > belt) {
      if (ym > roof) return false;
      const t = (ym - belt) / Math.max(0.01, roof - belt);
      if (zm > (p.cabin.front - t * p.cabin.rakeF) * len) return false; // windshield leans back
      if (zm < (p.cabin.back + t * p.cabin.rakeR) * len) return false; // rear glass leans back
      if (Math.abs(xm) > p.cabin.width * wide / 2) return false; // narrower than the body
    }
    // A pickup's bed: an open tray from the tail to bed.front.
    if (p.bed && zm < p.bed.front * len && ym > p.bed.floor * tall) {
      if (Math.abs(xm) < at(p.width, zf) * wide / 2 - vs * 2) return false; // the walls stay, the tray is empty
    }
    return true;
  };

  const color = (x: number, y: number, z: number): string => {
    const ym = ymOf(y), xm = xmOf(x), zf = zfOf(z), zm = zf * len;
    for (const az of axles) {
      const dy = ym - wheelR, dz = zm - az * len;
      if (dy * dy + dz * dz < axleR * axleR + vs * 2) return ARCH; // the arch's dark lining
    }
    if (zf > p.cabin.back - p.cabin.rakeR && zf < p.cabin.front + p.cabin.rakeF && ym > belt && ym <= roof) {
      if (Math.abs(xm) > p.cabin.width * wide / 2 - vs * 2) return TRIM; // the window frames
      return spot(x, y, z) % 3 === 0 ? GLASS_DIM : GLASS;
    }
    if (zm > len - vs * 2 && ym > roof * 0.5) return HEAD; // headlamps at the nose corners
    if (zm < vs * 2 && ym > p.sill) return TAIL; // tail lamps across the tail
    return typeof paint === 'function' ? paint(xm, ym, zm) : paint;
  };

  const body = Object.assign(voxelSolid(nx, ny, nz, vs, color, inside), { key: `car|${p.id}|${typeof paint === 'function' ? 'fn' : paint}|${vs}`, fill: 0.97 });

  const wr = Math.max(2, Math.round(wheelR / vs)), wn = voxelsFor(p.wheels.width, vs), rV = wheelR / vs;
  const wheel = Object.assign(voxelSolid(wn, wr * 2 + 1, wr * 2 + 1, vs, (x, y, z) => {
    const c = wr, rr = y - c, rz = z, d = Math.hypot(rr, rz);
    if (d > rV) return null;
    if (d > rV - 1.5) return TIRE; // the tread band
    if (d > rV * 0.55) return TIRE_DIM; // sidewall
    const spoke = ((Math.round(Math.atan2(rr, rz) / (Math.PI / 3)) % 2) + 2) % 2 === 0 && d < rV * 0.55;
    if (d <= rV * 0.2) return HUB;
    return spoke ? RIM : d <= rV * 0.55 ? RIM_DIM : TIRE_DIM;
  }, (x, y, z) => {
    const c = wr, rr = y - c, rz = z;
    return rr * rr + rz * rz <= rV * rV + rV * 0.5;
  }), { key: `wheel|${wheelR}|${p.wheels.width}|${vs}` });

  const xTrack = (p.wheels.track * wide) / 2;
  return {
    body,
    wheels: [
      { model: wheel, x: xTrack, z: p.wheels.front * len, front: true },
      { model: wheel, x: -xTrack, z: p.wheels.front * len, front: true },
      { model: wheel, x: xTrack, z: p.wheels.rear * len, front: false },
      { model: wheel, x: -xTrack, z: p.wheels.rear * len, front: false },
    ],
    wheelRadius: wheelR,
    wheelWidth: p.wheels.width,
  };
}
