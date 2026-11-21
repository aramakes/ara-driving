import { describe, expect, it } from 'vitest';
import { CAT_RUN_MPS, CAT_WALK_MPS, Cat, type Threat } from './cat.ts';
import { dist, makeRng, ROAD_W, Town, type Vec } from './town.ts';

const town = new Town();
const roadDist = (p: Vec) => Math.min(...town.edges.map((e) => town.segDist(p, e)));
const DT = 1 / 30;
const focusAt = (c: Vec): Vec => ({ x: c.x, z: c.z });
const nearJunction = (p: Vec) => town.nodes.some((n) => dist(n, p) < 16);

describe('the cat on the pavement', () => {
  it('walks at the speed a walkway study found for domestic cats', () => {
    // A 2013 pressure-walkway study averaged 0.61-0.63 m/s, so the walk is set in that range.
    expect(CAT_WALK_MPS).toBeGreaterThanOrEqual(0.55);
    expect(CAT_WALK_MPS).toBeLessThanOrEqual(0.7);
    const c = new Cat(town, makeRng(4), { x: 1200, z: 1650 });
    const seen = new Set<number>();
    for (let i = 0; i < 3000; i++) {
      c.step(DT, [], focusAt(c));
      seen.add(Number(c.speed.toFixed(3)));
    }
    expect([...seen].every((s) => s === 0 || s === CAT_WALK_MPS)).toBe(true);
    expect(seen.has(CAT_WALK_MPS)).toBe(true);
  });

  it('stays on the pavement, away from the road, except at a junction', () => {
    const c = new Cat(town, makeRng(4), { x: 1200, z: 1650 });
    for (let i = 0; i < 6000; i++) {
      c.step(DT, [], focusAt(c));
      if (!nearJunction(c)) expect(roadDist(c), `${c.x},${c.z}`).toBeGreaterThan(ROAD_W / 2 - 0.5);
    }
  });

  it('sits down now and then at a corner, and walks on again', () => {
    const c = new Cat(town, makeRng(8), { x: 1200, z: 1650 });
    let sitting = 0, walking = 0;
    for (let i = 0; i < 30 * 60 * 20; i++) { // twenty minutes with nothing to scare her
      c.step(DT, [], focusAt(c));
      if (c.sitting) sitting++;
      else walking++;
    }
    expect(sitting).toBeGreaterThan(0);
    expect(walking).toBeGreaterThan(sitting);
  });
});

describe('what scares the cat', () => {
  it('bolts from a moving car close by', () => {
    const c = new Cat(town, makeRng(2), { x: 1200, z: 1650 });
    const car: Threat = { x: c.x + 3, z: c.z, speed: 10 };
    c.step(DT, [car], focusAt(c));
    expect(c.bolting).toBe(true);
    expect(c.speed).toBe(CAT_RUN_MPS);
  });

  it('does not bolt from a parked car, or from a moving car far off', () => {
    const c = new Cat(town, makeRng(2), { x: 1200, z: 1650 });
    c.step(DT, [{ x: c.x + 3, z: c.z, speed: 0 }], focusAt(c));
    expect(c.bolting).toBe(false);
    c.step(DT, [{ x: c.x + 20, z: c.z, speed: 10 }], focusAt(c));
    expect(c.bolting).toBe(false);
  });

  it('bolts from a person on foot who comes right up to her, but not one further off', () => {
    const c = new Cat(town, makeRng(2), { x: 1200, z: 1650 });
    c.step(DT, [{ x: c.x + 4, z: c.z, speed: 0, foot: true }], focusAt(c));
    expect(c.bolting).toBe(false);
    c.step(DT, [{ x: c.x + 1.5, z: c.z, speed: 0, foot: true }], focusAt(c));
    expect(c.bolting).toBe(true);
  });

  it('runs away from what scared her, and stops running after a few seconds', () => {
    const c = new Cat(town, makeRng(2), { x: 1200, z: 1650 });
    const car: Threat = { x: c.x + 3, z: c.z, speed: 10 };
    c.step(DT, [car], focusAt(c));
    const before = dist(car, c);
    for (let i = 0; i < 30; i++) c.step(DT, [car], focusAt(c));
    expect(dist(car, c)).toBeGreaterThan(before);
    for (let i = 0; i < 30 * 6; i++) c.step(DT, [], focusAt(c));
    expect(c.bolting).toBe(false);
  });
});

describe('where the cat turns up', () => {
  it('moves to a new pavement when the player goes far from her', () => {
    const c = new Cat(town, makeRng(6), { x: 1200, z: 1650 });
    const far = town.nodes.reduce((a, b) => (dist(b, c) > dist(a, c) ? b : a)); // the town's furthest corner from her
    c.step(DT, [], far);
    expect(dist(c, far)).toBeLessThan(200);
    expect(roadDist(c)).toBeGreaterThan(ROAD_W / 2 - 0.5);
  });
});
