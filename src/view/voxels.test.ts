import { describe, expect, it } from 'vitest';
import type { CarBodyProfile } from '../../schemas/carprofiles.ts';
import { carVoxels, voxelSolid, voxelsFor, shade } from './voxels.ts';

const hatch = (): CarBodyProfile => ({
  id: 'hatchback',
  sill: 0.3,
  wheels: { radius: 0.32, width: 0.2, front: 0.74, rear: 0.26, track: 0.82 },
  panel: [{ z: 0, v: 0.62 }, { z: 0.2, v: 0.66 }, { z: 0.5, v: 0.68 }, { z: 0.8, v: 0.64 }, { z: 1, v: 0.5 }],
  width: [{ z: 0, v: 0.86 }, { z: 0.5, v: 0.9 }, { z: 1, v: 0.82 }],
  cabin: { front: 0.78, back: 0.3, width: 0.72, height: 0.9, belt: 0.55, rakeF: 0.09, rakeR: 0.07 },
});

const pickup = (): CarBodyProfile => ({
  ...hatch(),
  id: 'pickup',
  sill: 0.38,
  wheels: { radius: 0.38, width: 0.24, front: 0.76, rear: 0.24, track: 0.84 },
  panel: [{ z: 0, v: 0.5 }, { z: 0.25, v: 0.5 }, { z: 0.5, v: 0.55 }, { z: 0.8, v: 0.6 }, { z: 1, v: 0.52 }],
  cabin: { front: 0.8, back: 0.55, width: 0.7, height: 0.92, belt: 0.6, rakeF: 0.08, rakeR: 0.03 },
  bed: { front: 0.5, floor: 0.4 },
});

const allCells = (m: ReturnType<typeof carVoxels>['body']) => [...m.byColor.values()].flat();

describe('voxel solid basics', () => {
  it('keeps only the shell and shrinks the count', () => {
    const five = voxelSolid(5, 5, 5, 0.1, '#808080');
    expect(five.count).toBe(5 ** 3 - 3 ** 3);
    expect(voxelSolid(1, 1, 1, 1, '#808080').count).toBe(1);
  });
  it('spaces voxels and shades one in five', () => {
    expect(voxelsFor(3.8, 0.15)).toBe(25);
    expect(shade('#ffffff', 0.5)).toBe('#808080');
  });
});

describe('the sculptor', () => {
  it('builds a hatchback body of a sane size', () => {
    const c = carVoxels(hatch(), [3.8, 1.5, 1.8], '#d0443c');
    expect(c.body.count).toBeGreaterThan(800);
    expect(c.body.count).toBeLessThan(15000);
    expect(c.body.byColor.size).toBeGreaterThan(1);
    expect(c.wheels.length).toBe(4);
    expect(c.wheels[0]!.model.count).toBeGreaterThan(20);
  });

  it('is left-right symmetric', () => {
    const cells = allCells(carVoxels(hatch(), [3.8, 1.5, 1.8], '#d0443c').body);
    const xs = cells.map((cell) => cell[0]);
    const flip = Math.min(...xs) + Math.max(...xs);
    const set = new Set(cells.map((cell) => `${cell[0]},${cell[1]},${cell[2]}`));
    for (const cell of cells) expect(set.has(`${flip - cell[0]},${cell[1]},${cell[2]}`)).toBe(true);
  });

  it('floats nothing under the sill and nothing above the panel line', () => {
    const p = hatch(), size = [3.8, 1.5, 1.8] as const;
    const c = carVoxels(p, size, '#d0443c');
    const ny = voxelsFor(size[1], c.body.size);
    for (const cell of allCells(c.body)) {
      expect((cell[1] / (ny - 1)) * size[1]).toBeGreaterThanOrEqual(p.sill - 1e-9);
    }
    const maxY = Math.max(...allCells(c.body).map((cell) => cell[1]));
    expect((maxY / (ny - 1)) * size[1]).toBeLessThanOrEqual(0.9 * size[1] + c.body.size); // roof fraction caps it
  });

  it('tunnels wheel arches big enough for the wheels', () => {
    const p = hatch(), size = [3.8, 1.5, 1.8] as const;
    const c = carVoxels(p, size, '#d0443c');
    const ny = voxelsFor(size[1], c.body.size), nz = voxelsFor(size[0], c.body.size);
    const nxW = voxelsFor(size[2], c.body.size);
    const z0 = -Math.floor((nz - 1) / 2), x0 = -Math.floor((nxW - 1) / 2);
    const xC = Math.round(x0 + (nxW - 1) / 2); // the column nearest the centreline
    const set = new Set(allCells(c.body).map((cell) => `${cell[0]},${cell[1]},${cell[2]}`));
    for (const az of [p.wheels.rear, p.wheels.front]) {
      const z = Math.round(az * (nz - 1)) + z0;
      const y = Math.round((p.wheels.radius / size[1]) * (ny - 1));
      // right at the hub, the body has made room (the wheel sits there).
      expect(set.has(`${xC},${y},${z}`)).toBe(false);
      expect(set.has(`${xC},${Math.round(((p.wheels.radius + p.wheels.width / 2) / size[1]) * (ny - 1))},${z}`)).toBe(false);
    }
  });

  it('hollows the pickup bed but keeps its walls', () => {
    const p = pickup(), size = [4.8, 1.8, 1.95] as const;
    const c = carVoxels(p, size, '#3c6fd0');
    const ny = voxelsFor(size[1], c.body.size), nz = voxelsFor(size[0], c.body.size);
    const nxW = voxelsFor(size[2], c.body.size);
    const z0 = -Math.floor((nz - 1) / 2), x0 = -Math.floor((nxW - 1) / 2);
    const xC = Math.round(x0 + (nxW - 1) / 2);
    const set = new Set(allCells(c.body).map((cell) => `${cell[0]},${cell[1]},${cell[2]}`));
    const zMidBed = Math.round(0.12 * (nz - 1)) + z0; // between the tail lamp and the rear wheel, centre height: the tray is air
    const yTray = Math.round((0.8 / size[1]) * (ny - 1)); // 0.8 m: above the 0.72 m floor, under the 0.9 m wall top
    expect(set.has(`${xC},${yTray},${zMidBed}`)).toBe(false);
    // the bed floor is there under the tray: the surface sits right at the floor line
    const yFloor = Math.round(p.bed!.floor * (ny - 1));
    expect(set.has(`${xC},${yFloor},${zMidBed}`)).toBe(true);
  });

  it('gives each wheel a tyre, a rim and a hub, all round', () => {
    const c = carVoxels(hatch(), [3.8, 1.5, 1.8], '#d0443c');
    const w = c.wheels[0]!.model;
    expect(w.count).toBeGreaterThan(40);
    const xs = [...w.byColor.values()].flat().map((cell) => cell[0]);
    const ys = [...w.byColor.values()].flat().map((cell) => cell[1]);
    const spanY = Math.max(...ys) - Math.min(...ys), wantY = Math.round((c.wheelRadius * 2) / w.size);
    expect(spanY).toBeGreaterThanOrEqual(wantY - 1);
    expect(spanY).toBeLessThanOrEqual(wantY + 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(Math.round(c.wheelWidth / w.size) + 1);
  });
});
