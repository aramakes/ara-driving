// The tests the design document asks for, run against the real simulation with a scripted driver.
import { describe, expect, it } from 'vitest';
import type { Place, QuestText } from '../../schemas/content.ts';
import { runSession, table } from '../../tools/balance.ts';
import { CASUAL, SKILLED } from './autopilot.ts';
import { PlayerCar } from './car.ts';
import { CARS, payout } from './economy.ts';
import { FuelManager } from './fuel.ts';
import { Game, STEP, type GameEvent, type Wallet } from './game.ts';
import { QuestGenerator, type Offer } from './quests.ts';
import { aStar, buildManoeuvres, Navigator, route } from './route.ts';
import { dist, makeRng, Town } from './town.ts';

const places: Place[] = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `Place ${i}`, kind: 'shop' }));
const quests: QuestText[] = (['delivery', 'passenger', 'trial'] as const).map((type, i) => ({ id: `q${i}`, type, title: 'Job', text: 'Go to {dropoff}.' }));
const content = { places, quests };
const town = new Town();
const wallet = (points = 0): Wallet & { value: number } => ({
  value: points,
  points() { return this.value; },
  spend(n) { if (n > this.value) return false; this.value -= n; return true; },
  earn(n) { this.value += n; },
});

describe('town', () => {
  it('reaches every road from home', () => {
    for (const n of town.nodes) expect(aStar(town, 0, n.id).length).toBeGreaterThan(0);
  });
  it('keeps stations and home on roads, with six stations', () => {
    expect(town.stations.length).toBe(6);
    for (const s of [...town.stations, town.home]) expect(town.offRoad(s.road)).toBe(false);
    expect(town.plots.length).toBeGreaterThan(30);
  });
  it('lands no building on a road or a plot', () => {
    for (const p of [...town.plots, ...town.stations, town.home]) expect(town.boxAt(p.road.x, p.road.z, 2)).toBeNull();
  });
});

describe('payouts', () => {
  it('matches the design document worked examples', () => {
    expect(payout('delivery', 1.5, 1)).toBe(50);
    expect(payout('delivery', 1.5, 1.25)).toBe(63);
    expect(payout('passenger', 1.5, 1.3)).toBe(72);
    expect(payout('trial', 1.5, 1.5)).toBe(101);
  });
});

describe('fuel', () => {
  it('warns once per drop and re-arms after a refill', () => {
    const car = new PlayerCar('hatchback', 11);
    car.state = 'Driving';
    car.speed = 20;
    const f = new FuelManager();
    const seen: string[] = [];
    for (let i = 0; i < 40000 && car.fuel > 0; i++) for (const e of f.tick(STEP, car, { steer: 0, throttle: 1, brake: 0 }, 0.1)) seen.push(e.type === 'fuelLow' ? e.level : e.type);
    expect(seen).toEqual(['amber', 'red', 'tankEmpty']);
    f.add(car, 30);
    for (let i = 0; i < 40000 && car.fuel > 8; i++) for (const e of f.tick(STEP, car, { steer: 0, throttle: 1, brake: 0 }, 0.1)) seen.push(e.type === 'fuelLow' ? e.level : e.type);
    expect(seen.slice(3)).toEqual(['amber']);
  });
  it('burns about the table figure per km at half throttle', () => {
    const car = new PlayerCar('hatchback');
    car.state = 'Driving';
    car.speed = 16.7;
    const f = new FuelManager();
    const before = car.fuel;
    for (let i = 0; i < 3600; i++) f.tick(STEP, car, { steer: 0, throttle: 0.5, brake: 0 }, 0.1);
    const km = (16.7 * 60) / 1000;
    expect((before - car.fuel - 0.5) / km).toBeCloseTo(6, 0);
  });
});

describe('no dead end', () => {
  it('from every road node, with no fuel and no Points, a tow leads to a paying quest in range', () => {
    for (const carDef of CARS) for (const n of town.nodes.filter((_, i) => i % 7 === 0)) {
      const g = new Game(content, wallet(0), { carId: carDef.id, fuel: 0, seed: n.id + 1, town });
      g.player.place(n.x, n.z, 0);
      g.player.state = 'Stranded';
      g.acceptTow();
      expect(g.player.fuel).toBeCloseTo(carDef.tank * 0.25, 5);
      expect(g.player.state).toBe('Parked');
      const fits = g.offers.filter((o) => (o.routeKm + o.approachKm) * carDef.burn * 1.3 <= g.player.fuel);
      expect(fits.length, `${carDef.id} at node ${n.id}`).toBeGreaterThan(0);
    }
  });
  it('a broke player who rolls into a pump can still be towed', () => {
    const g = new Game(content, wallet(0), { fuel: 0, seed: 3, town });
    g.player.state = 'Stranded';
    expect(g.buyFuel(10)).toBe(0);
    g.acceptTow();
    expect(g.player.state).toBe('Parked');
  });
});

describe('quest generator', () => {
  it('always gives three offers, one affordable, across many seeds', () => {
    const rng = makeRng(5);
    for (let s = 0; s < 400; s++) {
      const gen = new QuestGenerator(town, content, makeRng(s));
      const node = town.nodes[Math.floor(rng() * town.nodes.length)];
      const car = CARS[s % CARS.length];
      const fuel = Math.max(rng() * car.tank, car.tank * 0.25);
      const offers: Offer[] = gen.offers(node, car, fuel);
      expect(offers.length).toBe(3);
      expect(offers.some((o) => o.litres <= fuel), `${car.id} at node ${node.id} on ${fuel} L`).toBe(true);
    }
  });
  it('quotes pay from the formula only', () => {
    const gen = new QuestGenerator(town, content, makeRng(1));
    for (const o of gen.offers(town.home, CARS[0], 40)) expect(o.basePay).toBe(payout(o.type, o.routeKm, 1));
  });
});

describe('fast travel and tow', () => {
  it('keeps a waypoint routed after a tow', () => {
    const g = new Game(content, wallet(50), { fuel: 0, seed: 2, town });
    g.setWaypoint(town.nodes[3]);
    g.player.state = 'Stranded';
    g.acceptTow();
    expect(g.nav).not.toBeNull();
    expect(g.nav!.route.length).toBeGreaterThan(100);
  });
  it('fast travel is free, burns nothing and forfeits the quest', () => {
    const w = wallet(100);
    const g = new Game(content, w, { seed: 2, town });
    const log: GameEvent[] = [];
    g.on((e) => log.push(e));
    g.accept(g.offers[0].id);
    g.player.place(100, 100, 0);
    const fuel = g.player.fuel;
    g.fastTravel('station');
    expect(g.quest).toBeNull();
    expect(log.some((e) => e.type === 'questFailed')).toBe(true);
    expect(w.value).toBe(100);
    expect(g.player.fuel).toBe(fuel);
    expect(dist(g.player, g.town.nearestStation(g.player))).toBeLessThan(40);
  });
  it('sells only what the balance and tank allow', () => {
    const w = wallet(7);
    const g = new Game(content, w, { fuel: 20, seed: 2, town });
    expect(g.buyFuel(15)).toBe(7);
    expect(w.value).toBe(0);
    expect(g.player.fuel).toBe(27);
  });
});

describe('refuelling after a tow', () => {
  it('can buy fuel at home, so a towed player with Points never runs dry on the way to a station', () => {
    const w = wallet(100);
    const g = new Game(content, w, { fuel: 0, seed: 6, town });
    g.player.place(100, 100, 0);
    g.player.state = 'Stranded';
    g.acceptTow();
    expect(g.canRefuel).toBe(true);
    g.beginRefuel();
    expect(g.buyFuel(30)).toBe(30);
    expect(g.player.fuel).toBeCloseTo(40, 5);
    g.endRefuel();
    expect(g.player.state).toBe('Parked');
  });
});

describe('time trial', () => {
  it('reroutes through the checkpoints still to come', () => {
    const g = new Game(content, wallet(0), { seed: 9, town });
    const trial = g.offers.find((o) => o.type === 'trial')!;
    g.accept(trial.id);
    g.player.place(trial.start.road.x, trial.start.road.z, 0);
    g.step();
    expect(g.quest!.phase).toBe('Active');
    g.player.place(200, 200, 0); // far off the course
    for (let i = 0; i < 200; i++) g.step();
    const r = g.nav!.route;
    for (const gate of trial.gates) expect(Math.min(...r.points.map((p) => dist(p, g.town.snap(gate).point) ))).toBeLessThan(400);
    const near = (p: { x: number; z: number }) => r.points.some((q, i) => i && dist(q, p) + dist(r.points[i - 1], p) < dist(q, r.points[i - 1]) + 1);
    for (const gate of trial.gates) expect(near(gate)).toBe(true);
  });
});

describe('voice routing', () => {
  it('calls each cue once and in order, and none after its junction', () => {
    const r = route(town, town.nodes[0], town.nodes[120]);
    const nav = new Navigator(r);
    const cues: string[] = [];
    for (let along = 0; along <= r.length; along += 2) {
      const i = r.cum.findIndex((c) => c >= along);
      const a = r.points[Math.max(0, i - 1)], b = r.points[i], t = i ? (along - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1]) : 0;
      const cue = nav.step({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, 15);
      if (cue) { cues.push(cue.key); expect(cue.manoeuvre.at).toBeGreaterThan(along - 3); }
    }
    expect(new Set(cues).size).toBe(cues.length);
    expect(cues.at(-1)).toBe('end:reached');
  });
  it('names turns from the driver\'s seat', () => {
    // Heading +z (the camera looks that way) with +x on the driver's left, as car.ts steers it.
    const pts = [{ x: 0, z: 0 }, { x: 0, z: 100 }, { x: 100, z: 100 }];
    expect(buildManoeuvres(pts, [0, 100, 200])[0].kind).toBe('left');
  });
});

describe('a played session', () => {
  it('a scripted driver finishes quests and earns Points', () => {
    const s = runSession(town, 'hatchback', CASUAL, 11);
    expect(s.quests).toBeGreaterThan(1);
    expect(s.earned).toBeGreaterThan(50);
  });
  it('holds the economy to the design document', () => {
    for (const style of [CASUAL, SKILLED]) {
      const rows = table(town, style, 12);
      for (const r of rows) {
        expect(r.share, `${r.id} fuel share`).toBeGreaterThan(10);
        expect(r.share, `${r.id} fuel share`).toBeLessThan(45);
        expect(r.net / rows[0].net, `${r.id} net vs Hatchback`).toBeLessThan(1.3);
      }
    }
  }, 120000);
});
