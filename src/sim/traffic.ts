// Town traffic: cars that keep to the left lane, take turns at junctions, queue, and pass a car left in their way.
// Only the cars near the player exist, so a car that drifts too far away is moved to a road closer by.
import type { PlayerCar } from './car.ts';
import { dist, type Rng, type Town, type Vec } from './town.ts';

const COUNT = 16;
const SPAWN_MIN = 220, SPAWN_MAX = 380, DESPAWN = 460;
const LANE = 3, PASS_LANE = -2;
const THINK_STEPS = 6; // the look-ahead is the costly part and does not need 60 Hz
const CAR_R = 1.15, HIT_R = 2.3, SIDE_GAP = 2.4;
const JUNCTION_M = 16, CLEAR_M = 14, TURN_MPS = 6.5, GIVE_UP_S = 4, PASS_AFTER_S = 3, PASS_HOLD_S = 3;
export const TRAFFIC_LENGTH = 4.1;

export type TrafficCar = {
  x: number; z: number; heading: number; speed: number; cruise: number; want: number; colour: number;
  edge: number; to: number; along: number; nextEdge: number; nextTo: number;
  lane: number; laneGoal: number; waiting: number; passing: number; holding: number; cool: number; braking: boolean;
};

export class Traffic {
  cars: TrafficCar[] = [];
  private town: Town;
  private rng: Rng;
  private ticks = 0;
  lastCrash: { nx: number; nz: number } | null = null; // the normal of this step's hit on the player, if any
  private held = new Map<number, TrafficCar>(); // junction -> the car crossing it

  constructor(town: Town, rng: Rng, near: Vec) {
    this.town = town;
    this.rng = rng;
    for (let i = 0; i < COUNT; i++) {
      const c = { x: 0, z: 0, heading: 0, speed: 0, cruise: 0, want: 0, colour: rng(), edge: 0, to: 0, along: 0, nextEdge: 0, nextTo: 0, lane: LANE, laneGoal: LANE, waiting: 0, passing: 0, holding: -1, cool: 0, braking: false };
      this.place(c, near);
      this.cars.push(c);
    }
  }

  private edgeEnds(edge: number, to: number) {
    const e = this.town.edges[edge], b = this.town.nodes[to], a = this.town.nodes[e.a === to ? e.b : e.a];
    return { a, b, len: e.len, dx: (b.x - a.x) / e.len, dz: (b.z - a.z) / e.len };
  }

  private pickNext(c: TrafficCar) {
    const onward = this.town.adj[c.to].filter((w) => w.edge !== c.edge), clear = onward.filter((w) => w.edge !== this.town.rough);
    const ways = clear.length ? clear : onward;
    const w = ways.length ? ways[Math.floor(this.rng() * ways.length)] : { to: this.town.edges[c.edge].a === c.to ? this.town.edges[c.edge].b : this.town.edges[c.edge].a, edge: c.edge };
    c.nextEdge = w.edge;
    c.nextTo = w.to;
  }

  private place(c: TrafficCar, near: Vec) {
    const { edges, nodes } = this.town;
    let k = Math.floor(this.rng() * edges.length);
    for (let t = 0; t < 40; t++) {
      const e = edges[k], d = dist({ x: (nodes[e.a].x + nodes[e.b].x) / 2, z: (nodes[e.a].z + nodes[e.b].z) / 2 }, near);
      if (d > SPAWN_MIN && d < SPAWN_MAX) break;
      k = Math.floor(this.rng() * edges.length);
    }
    this.release(c);
    c.edge = k;
    c.to = this.rng() < 0.5 ? edges[k].a : edges[k].b;
    c.along = edges[k].len * (0.2 + this.rng() * 0.5);
    c.cruise = c.speed = c.want = 10 + this.rng() * 4;
    c.lane = c.laneGoal = LANE;
    c.waiting = c.passing = 0;
    this.pickNext(c);
    const p = this.lanePoint(c, c.along), q = this.lanePoint(c, c.along + 2);
    c.x = p.x;
    c.z = p.z;
    c.heading = Math.atan2(q.x - p.x, q.z - p.z);
  }

  private release(c: TrafficCar) {
    if (c.holding >= 0 && this.held.get(c.holding) === c) this.held.delete(c.holding);
    c.holding = -1;
  }

  /** A point in this car's lane, `s` metres along its edge, running on to the next edge past the end. */
  private lanePoint(c: TrafficCar, s: number): Vec {
    let e = this.edgeEnds(c.edge, c.to);
    if (s > e.len) { s -= e.len; e = this.edgeEnds(c.nextEdge, c.nextTo); }
    return { x: e.a.x + e.dx * s + e.dz * c.lane, z: e.a.z + e.dz * s - e.dx * c.lane }; // +dz,-dx is the driver's left
  }

  private think(c: TrafficCar, player: PlayerCar) {
    const dt = THINK_STEPS / 60, e = this.edgeEnds(c.edge, c.to), left = e.len - c.along;
    let want = c.cruise, blocked = false;

    if ((left < 25 && c.nextEdge !== c.edge) || c.edge === this.town.rough) want = Math.min(want, TURN_MPS);
    if (left < JUNCTION_M) {
      const holder = this.held.get(c.to);
      if (!holder) { this.held.set(c.to, c); c.holding = c.to; }
      else if (holder !== c && c.waiting < GIVE_UP_S) { want = left < 11 ? 0 : Math.min(want, 4); c.waiting += dt; }
    }

    const fx = Math.sin(c.heading), fz = Math.cos(c.heading), gap = 9 + c.speed * 1.3;
    const ahead = (o: Vec) => {
      const dx = o.x - c.x, dz = o.z - c.z, along = dx * fx + dz * fz;
      return along > 0 && along < gap && Math.abs(dx * fz - dz * fx) < SIDE_GAP ? along : -1;
    };
    for (const o of this.cars) {
      if (o === c) continue;
      const at = ahead(o);
      if (at >= 0) want = Math.min(want, at < 7 ? 0 : o.speed);
    }
    const toPlayer = ahead(player);
    if (toPlayer >= 0) {
      want = Math.min(want, toPlayer < 7 ? 0 : Math.max(0, player.speed));
      blocked = true;
    }

    // Left waiting behind a stopped player, a driver eventually pulls out and goes round.
    c.waiting = blocked && c.speed < 1 ? c.waiting + dt : c.want > 0 ? 0 : c.waiting;
    if (c.waiting > PASS_AFTER_S && blocked) { c.laneGoal = PASS_LANE; c.passing = PASS_HOLD_S; c.waiting = 0; }
    if ((c.passing -= dt) <= 0 && c.laneGoal !== LANE) c.laneGoal = LANE;
    if (c.laneGoal === PASS_LANE && !blocked) want = Math.max(want, 6);

    c.want = want;
    c.braking = want < c.speed - 0.5;
    if (dist(c, player) > DESPAWN) this.place(c, player);
  }

  /** Moves every car and returns the speed of any impact with the player this step. */
  step(dt: number, player: PlayerCar): number {
    const thinking = this.ticks++ % THINK_STEPS === 0;
    let impact = 0;
    this.lastCrash = null;
    for (const c of this.cars) {
      if (thinking) this.think(c, player);
      c.cool -= dt;
      c.speed += Math.max(-9 * dt, Math.min(3 * dt, (c.cool > 0 ? 0 : c.want) - c.speed));
      c.along += c.speed * dt;
      c.lane += Math.max(-2 * dt, Math.min(2 * dt, c.laneGoal - c.lane));
      const len = this.town.edges[c.edge].len;
      if (c.along >= len) {
        c.along -= len;
        c.edge = c.nextEdge;
        c.to = c.nextTo;
        this.pickNext(c);
      }
      if (c.holding >= 0 && c.holding !== c.to && c.along > CLEAR_M) this.release(c);

      const t = this.lanePoint(c, c.along + 6);
      let err = Math.atan2(t.x - c.x, t.z - c.z) - c.heading;
      while (err > Math.PI) err -= 2 * Math.PI;
      while (err < -Math.PI) err += 2 * Math.PI;
      c.heading += Math.max(-2.4 * dt, Math.min(2.4 * dt, err));
      c.x += Math.sin(c.heading) * c.speed * dt;
      c.z += Math.cos(c.heading) * c.speed * dt;

      const d = dist(c, player);
      if (d < HIT_R && d > 0) {
        const nx = (player.x - c.x) / d, nz = (player.z - c.z) / d, push = HIT_R - d;
        if (!this.town.boxAt(player.x + nx * push, player.z + nz * push, CAR_R)) { player.x += nx * push; player.z += nz * push; }
        if (c.cool <= 0) {
          const f = player.dir;
          impact = Math.max(impact, Math.hypot(f.x * player.speed - Math.sin(c.heading) * c.speed, f.z * player.speed - Math.cos(c.heading) * c.speed));
          this.lastCrash = { nx, nz };
          player.speed *= 0.45;
          c.speed = 0;
          c.cool = 1.5;
        }
      }
    }
    return impact;
  }

  /** The nearest car squarely in the way of a point heading along `dir`, within `range` metres. */
  blocker(p: Vec, dir: Vec, range: number): { gap: number; speed: number } | null {
    let best: { gap: number; speed: number } | null = null;
    for (const c of this.cars) {
      const dx = c.x - p.x, dz = c.z - p.z, along = dx * dir.x + dz * dir.z;
      if (along > 0 && along < range && Math.abs(dx * dir.z - dz * dir.x) < 1.8 && (!best || along < best.gap)) best = { gap: along, speed: c.speed };
    }
    return best;
  }
}
