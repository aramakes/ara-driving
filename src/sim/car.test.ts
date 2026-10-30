// The crash record and the damage it leaves sit on the car itself, tested against one hand-built wall.
import { describe, expect, it } from 'vitest';
import { DAMAGE_FULL_MPS, NEUTRAL, PlayerCar } from './car.ts';
import type { Box, Town } from './town.ts';

const wall: Box = { x: 0, z: 12, hx: 3, hz: 3, h: 8, hue: 0 };
const town = {
  boxAt: (x: number, z: number, r: number): Box | null =>
    Math.abs(x - wall.x) < wall.hx + r && Math.abs(z - wall.z) < wall.hz + r ? wall : null,
  offRoad: () => false,
  roughAt: () => false,
} as unknown as Town;

const driveIntoWall = (car: PlayerCar, launch: number, throttle: number): number => {
  car.place(0, 0, 0); // facing +z, straight at the wall
  car.state = 'Driving';
  car.speed = launch;
  for (let i = 0; i < 600; i++) {
    const impact = car.step(1 / 60, { steer: 0, throttle, brake: 0 }, town);
    if (impact > 0) return impact;
  }
  return 0;
};

describe('crash damage', () => {
  it('records the hit, with the wall normal pointing back at the car', () => {
    const car = new PlayerCar('hatchback');
    const impact = driveIntoWall(car, 14, 1);
    expect(impact).toBeGreaterThan(0);
    expect(car.hit).not.toBeNull();
    expect(car.hit!.nz).toBe(-1); // the wall is ahead, so its normal comes back at the nose
    expect(car.hit!.speed).toBe(impact);
    expect(car.damage).toBeCloseTo(impact / DAMAGE_FULL_MPS, 6);
  });
  it('clears the hit on the next clean step', () => {
    const car = new PlayerCar('hatchback');
    expect(driveIntoWall(car, 14, 1)).toBeGreaterThan(0);
    car.speed = 0;
    car.step(1 / 60, NEUTRAL, town);
    expect(car.hit).toBeNull();
  });
  it('a soft knock barely marks it', () => {
    const car = new PlayerCar('hatchback');
    driveIntoWall(car, 6, 0); // coasting in, so the wall gets a gentle tap
    expect(car.damage).toBeGreaterThan(0);
    expect(car.damage).toBeLessThan(0.2);
  });
  it('wears down, but never past a write-off', () => {
    const car = new PlayerCar('hatchback');
    car.place(0, 6, 0); // close to the wall and rolling
    car.state = 'Driving';
    for (let i = 0; i < 40; i++) {
      car.speed = DAMAGE_FULL_MPS;
      car.step(1 / 60, NEUTRAL, town);
    }
    expect(car.damage).toBe(1);
  });
  it('puts the dent on the face that took the blow', () => {
    const car = new PlayerCar('hatchback');
    driveIntoWall(car, 14, 1);
    expect(car.dents.front).toBeCloseTo(car.damage, 6);
    expect(car.dents.back + car.dents.left + car.dents.right).toBe(0);
  });
  it('old damage arrives as a dented nose', () => {
    const car = new PlayerCar('hatchback');
    car.setDamage(0.5);
    expect(car.dents.front).toBeCloseTo(0.5, 6);
    expect(car.dents.left).toBe(0);
  });
  it('the pump thins every dent in the same proportion', () => {
    const car = new PlayerCar('hatchback');
    driveIntoWall(car, 14, 1);
    const dent = car.dents.front;
    car.mend(car.damage / 2);
    expect(car.dents.front).toBeCloseTo(dent / 2, 6);
    expect(car.damage).toBeCloseTo(dent / 2, 6);
  });
});
