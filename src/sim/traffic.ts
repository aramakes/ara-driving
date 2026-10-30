// Town traffic: cars that keep to the left lane, take turns at junctions, queue, and pass a car left in their way.
// Only the cars near the player exist, so a car that drifts too far away is moved to a road closer by.
import { addCrush, crushLevel, sideOf, type PlayerCar, type Side } from './car.ts';
import { dist, type Rng, type Town, type Vec } from './town.ts';

const COUNT = 16;
const SPAWN_MIN = 220, SPAWN_MAX = 380, DESPAWN = 460;
const LANE = 3, PASS_LANE = -2;
const THINK_STEPS = 6; // the look-ahead is the costly part and does not need 60 Hz
const CAR_R = 1.15, HIT_R = 2.3, SIDE_GAP = 2.4;
const SLIDE_MPS2 = 7; // tyres skidding on dry tarmac, a friction of about 0.7
const WRECK_AT = 0.45, WRECK_S = 40; // this bent and a car can't drive on: it sits with its hazards on until recovery comes
const JUNCTION_M = 16, CLEAR_M = 14, TURN_MPS = 6.5, GIVE_UP_S = 4, PASS_AFTER_S = 3, PASS_HOLD_S = 3;
export const TRAFFIC_LENGTH = 4.1;

export type TrafficCar = {
  x: number; z: number; heading: number; speed: number; cruise: number; want: number; colour: number;
  edge: number; to: number; along: number; nextEdge: number; nextTo: number;
  lane: number; laneGoal: number; waiting: number; passing: number; holding: number; cool: number; braking: boolean;
  vx: number; vz: number; spin: number; // momentum from a hit: while it lasts the car slides instead of driving
  dents: Record<Side, number>; damage: number; wreck: number; // how bent it is, as on the player's car, and the seconds left until a wreck is recovered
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
      const c = { x: 0, z: 0, heading: 0, speed: 0, cruise: 0, want: 0, colour: rng(), edge: 0, to: 0, along: 0, nextEdge: 0, nextTo: 0, lane: LANE, laneGoal: LANE, waiting: 0, passing: 0, holding: -1, cool: 0, braking: false, vx: 0, vz: 0, spin: 0, dents: { front: 0, back: 0, left: 0, right: 0 }, damage: 0, wreck: 0 };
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
    c.vx = c.vz = c.spin = 0;
    c.dents = { front: 0, back: 0, left: 0, right: 0 };
    c.damage = c.wreck = 0;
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
      if (at >= 0 && o.wreck > 0) blocked = true; // a wreck in the lane is passed like anything else left in the way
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
      c.cool -= dt;
      if (c.wreck > 0 && (c.wreck -= dt) <= 0) this.place(c, player);
      if (Math.abs(c.vx) + Math.abs(c.vz) > 0.25 || Math.abs(c.spin) > 0.1) this.roll(c, dt);
      else this.drive(c, dt, thinking, player);

      const d = dist(c, player);
      if (d < HIT_R && d > 0) {
        const nx = (player.x - c.x) / d, nz = (player.z - c.z) / d, push = HIT_R - d;
        if (!this.town.boxAt(player.x + nx * push, player.z + nz * push, CAR_R)) { player.x += nx * push; player.z += nz * push; }
        if (c.cool <= 0) {
          const f = player.dir;
          const rvx = f.x * player.speed - Math.sin(c.heading) * c.speed - c.vx;
          const rvz = f.z * player.speed - Math.cos(c.heading) * c.speed - c.vz;
          const closing = rvx * nx + rvz * nz; // negative when they drive into each other
          impact = Math.max(impact, Math.abs(closing));
          this.lastCrash = { nx, nz };
          // Momentum carries through: two cars of about the same weight leave a crash at the average of their velocities, so a head-on stops both dead.
          const cvx = Math.sin(c.heading) * c.speed + c.vx, cvz = Math.cos(c.heading) * c.speed + c.vz;
          const pvx = f.x * player.speed, pvz = f.z * player.speed, mx = (cvx + pvx) / 2, mz = (cvz + pvz) / 2;
          player.speed = mx * f.x + mz * f.z;
          c.speed = 0;
          c.cool = 1.5;
          // Two cars of about the same weight share a collision: the plane where they meet acts as the wall, so each is
          // bent as if it had hit one at half the closing speed.
          const bent = crushLevel(Math.abs(closing) / 2), side = sideOf(-nx, -nz, c.heading);
          c.dents[side] = addCrush(c.dents[side], bent);
          c.damage = addCrush(c.damage, bent);
          if (c.damage >= WRECK_AT && c.wreck <= 0) { c.wreck = WRECK_S; this.release(c); }
          // A real accident (not a rub) hands the car the player's momentum; the slide across the contact face spins it.
          if (closing < -6) {
            c.vx = mx;
            c.vz = mz;
            const vt = rvx * -nz + rvz * nx; // tangential slip: dead centre spins nothing, a side-swipe spins hard
            c.spin = Math.max(-3.5, Math.min(3.5, (vt / CAR_R) * 0.4));
            c.cool = 2;
          }
        }
      }
    }
    this.separate();
    return impact;
  }

  /** The lane-following drive: think, speed up or slow, keep to the lane and steer along it. */
  private drive(c: TrafficCar, dt: number, thinking: boolean, player: PlayerCar) {
    if (c.wreck > 0) { c.speed = 0; return; }
    if (thinking) this.think(c, player);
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
  }

  /** A knocked car obeys momentum, not the lane: it slides, rotates, bounces off walls and slows. */
  private roll(c: TrafficCar, dt: number) {
    const nx = c.x + c.vx * dt, nz = c.z + c.vz * dt;
    if (this.town.boxAt(nx, nz, CAR_R)) { c.vx *= -0.3; c.vz *= -0.3; }
    else { c.x = nx; c.z = nz; }
    c.heading += c.spin * dt;
    const v = Math.hypot(c.vx, c.vz), slowed = v > 0 ? Math.max(0, v - SLIDE_MPS2 * dt) / v : 0; // friction is a steady force, not a share of the speed
    c.vx *= slowed;
    c.vz *= slowed;
    c.spin *= Math.max(0, 1 - 3 * dt);
    if (Math.abs(c.vx) + Math.abs(c.vz) < 0.25 && Math.abs(c.spin) < 0.1) this.settle(c);
  }

  /** Park a finished slide back on the nearest road, facing the way it points, ready to drive again. */
  private settle(c: TrafficCar) {
    c.vx = c.vz = c.spin = 0;
    let best: { d: number; edge: number; to: number; along: number; lane: number } | null = null;
    this.town.edges.forEach((e, i) => {
      const a = this.town.nodes[e.a], b = this.town.nodes[e.b];
      const dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len;
      const s = Math.max(0, Math.min(e.len, (c.x - a.x) * dx + (c.z - a.z) * dz));
      const d = dist(c, { x: a.x + dx * s, z: a.z + dz * s });
      if (!best || d < best.d) {
        const face = Math.sin(c.heading) * dx + Math.cos(c.heading) * dz >= 0; // which way along this edge is the car pointing
        const ux = face ? dx : -dx, uz = face ? dz : -dz; // its direction of travel on this edge
        const px = c.x - (a.x + dx * s), pz = c.z - (a.z + dz * s); // how far off the centre line it sits
        best = {
          d,
          edge: i,
          to: face ? e.b : e.a,
          along: face ? s : e.len - s,
          lane: Math.max(0.6, Math.min(3.5, px * uz - pz * ux)), // keep to its own left, never settle into oncoming lanes
        };
      }
    });
    const p = best!;
    c.edge = p.edge;
    c.to = p.to;
    c.along = Math.max(1, Math.min(this.town.edges[p.edge].len - 1, p.along));
    c.lane = p.lane;
    c.laneGoal = LANE;
    c.speed = 0;
    c.cool = 1.5; // the driver sits a moment before pulling away
    c.waiting = 0;
    c.passing = 0;
    this.release(c);
    this.pickNext(c);
  }

  /** Two cars that end up inside each other shove off, so a knock never welds them together. */
  private separate() {
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const a = this.cars[i], b = this.cars[j];
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d >= HIT_R || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d, half = (HIT_R - d) / 2;
        a.x -= nx * half;
        a.z -= nz * half;
        b.x += nx * half;
        b.z += nz * half;
        const closing = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (closing < 0) {
          a.vx += nx * closing * 0.5;
          a.vz += nz * closing * 0.5;
          b.vx -= nx * closing * 0.5;
          b.vz -= nz * closing * 0.5;
        }
      }
    }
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
