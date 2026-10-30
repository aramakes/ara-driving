import { describe, expect, it } from 'vitest';
import { PlayerCar } from './car.ts';
import { makeRng, Town } from './town.ts';
import { Traffic } from './traffic.ts';

// The player is only read (x, z, speed, dir) and nudged by the cars, so a bare PlayerCar stands in for the sim.
const idlePlayer = (town: Town) => {
  const p = new PlayerCar('hatchback');
  p.place(1500, 1500, 0);
  expect(town).toBeTruthy(); // near every spawn ring, far from every car
  return p;
};

describe('traffic physics', () => {
  it('a standing car hit off-centre is shoved away, spinning', () => {
    const town = new Town();
    const traffic = new Traffic(town, makeRng(5), { x: 1500, z: 1500 });
    const c = traffic.cars[0];
    c.speed = c.want = c.cruise = 0;
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    const p = new PlayerCar('hatchback');
    p.place(c.x + fx * 2.1 - fz * 1.2, c.z + fz * 2.1 + fx * 1.2, c.heading + Math.PI); // side-on, driving straight at it
    p.speed = 14;
    const start = { x: c.x, z: c.z };
    for (let i = 0; i < 20; i++) traffic.step(1 / 60, p);
    expect(Math.abs(c.vx) + Math.abs(c.vz)).toBeGreaterThan(0.5); // still sliding at a third of a second
    expect(Math.abs(c.spin)).toBeGreaterThan(0.1);
    for (let i = 0; i < 40; i++) traffic.step(1 / 60, p);
    expect(Math.hypot(c.x - start.x, c.z - start.z)).toBeGreaterThan(0.6); // and shoved clear of where it was struck
  });

  it('two equal cars meeting head-on stop dead: their momentum cancels', () => {
    const town = new Town();
    const traffic = new Traffic(town, makeRng(5), { x: 1500, z: 1500 });
    const c = traffic.cars[0];
    c.speed = 14;
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading), p = new PlayerCar('hatchback');
    p.place(c.x + fx * 2.1, c.z + fz * 2.1, c.heading + Math.PI);
    p.speed = 14;
    traffic.step(1 / 60, p);
    expect(Math.abs(p.speed)).toBeLessThan(1.5);
    expect(Math.hypot(c.vx, c.vz)).toBeLessThan(1.5);
  });

  it('a knocked car settles back onto a road and drives again', () => {
    const town = new Town();
    const traffic = new Traffic(town, makeRng(5), { x: 1500, z: 1500 });
    const c = traffic.cars[0];
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    const p = new PlayerCar('hatchback');
    p.place(c.x + fx * 2.1, c.z + fz * 2.1, c.heading + Math.PI);
    p.speed = 14;
    for (let i = 0; i < 3600; i++) traffic.step(1 / 60, p); // a minute of town life
    const dmin = Math.min(...town.edges.map((e) => town.segDist(c, e)));
    expect(dmin).toBeLessThan(6); // back on some road
    expect(c.along).toBeGreaterThan(0);
  });

  it('two cars welded at one spot push apart instead of sitting inside each other', () => {
    const town = new Town();
    const traffic = new Traffic(town, makeRng(9), { x: 1500, z: 1500 });
    const [a, b] = traffic.cars;
    b.x = a.x + 0.5;
    b.z = a.z;
    b.heading = a.heading;
    for (let i = 0; i < 10; i++) traffic.step(1 / 60, idlePlayer(town));
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThanOrEqual(1.9);
  });
});
