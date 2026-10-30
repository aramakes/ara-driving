// People on the pavements. Only those near the player exist, as with traffic. Speeds come from pedestrian studies: about
// 1.2 m/s for design, 1.55 for young adults, 1.0-1.1 for older people. Town centres are busy and works estates nearly
// empty; the shares are judged, as the surveys found give no counts. This stays a friendly game on purpose: anyone in
// the car's way gets out of it, so a pedestrian is never hit.
import type { PlayerCar } from './car.ts';
import { districtAt, type DistrictId } from './districts.ts';
import { dist, ROAD_W, type Rng, type Town, type Vec } from './town.ts';

export const WALK_MPS: [number, number] = [1.05, 1.55];
const COUNT = 70, SPAWN_MIN = 45, SPAWN_MAX = 210, DESPAWN = 250;
const PAVEMENT = ROAD_W / 2 + 1.6; // the middle of the 3 m pavement
export const STRIDE_M = 0.75;
const NOTICE_M = 9, CLEAR_M = 1.9, STEP_ASIDE_M = 2.6, STEP_ASIDE_MPS = 4; // how far off they see a car coming, and how they get out of the way
const BUSY: Record<DistrictId, number> = { oldtown: 1, business: 0.8, garden: 0.25, works: 0.08 };

export type Walker = { x: number; z: number; heading: number; speed: number; edge: number; to: number; along: number; side: 1 | -1; aside: number; phase: number; shirt: number; legs: number; tall: number };

export class Walkers {
  people: Walker[] = [];
  private town: Town;
  private rng: Rng;

  constructor(town: Town, rng: Rng, near: Vec) {
    this.town = town;
    this.rng = rng;
    for (let i = 0; i < COUNT; i++) {
      const w: Walker = { x: 0, z: 0, heading: 0, speed: 0, edge: 0, to: 0, along: 0, side: 1, aside: 0, phase: rng() * 6.28, shirt: rng(), legs: rng(), tall: 0.92 + rng() * 0.16 };
      this.place(w, near);
      this.people.push(w);
    }
  }

  private place(w: Walker, near: Vec) {
    const { edges, nodes } = this.town;
    let k = 0, spot = near;
    for (let t = 0; t < 60; t++) {
      k = Math.floor(this.rng() * edges.length);
      const e = edges[k], a = nodes[e.a], b = nodes[e.b], s = this.rng();
      spot = { x: a.x + (b.x - a.x) * s, z: a.z + (b.z - a.z) * s };
      const d = dist(spot, near);
      if (d > SPAWN_MIN && d < SPAWN_MAX && this.rng() < BUSY[districtAt(spot.x, spot.z)]) break;
    }
    const e = edges[k];
    w.edge = k;
    w.to = this.rng() < 0.5 ? e.a : e.b;
    const from = nodes[e.a === w.to ? e.b : e.a];
    w.along = Math.min(e.len - 1, dist(spot, from));
    w.side = this.rng() < 0.5 ? 1 : -1;
    w.speed = WALK_MPS[0] + this.rng() * (WALK_MPS[1] - WALK_MPS[0]);
    w.aside = 0;
    this.pose(w);
  }

  private pose(w: Walker) {
    const e = this.town.edges[w.edge], b = this.town.nodes[w.to], a = this.town.nodes[e.a === w.to ? e.b : e.a];
    const dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len, off = (PAVEMENT + w.aside) * w.side;
    w.x = a.x + dx * w.along + dz * off;
    w.z = a.z + dz * w.along - dx * off;
    w.heading = Math.atan2(dx, dz);
  }

  step(dt: number, player: PlayerCar) {
    for (const w of this.people) {
      const d = dist(w, player);
      if (d > DESPAWN) { this.place(w, player); continue; }
      const coming = d < NOTICE_M && Math.abs(player.speed) > 0.8, want = coming ? STEP_ASIDE_M : 0;
      w.aside += Math.max(-STEP_ASIDE_MPS * dt, Math.min(STEP_ASIDE_MPS * dt, want - w.aside));
      const stopped = d < NOTICE_M * 0.6 && Math.abs(player.speed) > 0.8;
      if (!stopped) {
        w.along += w.speed * dt;
        w.phase += ((w.speed / STRIDE_M) * Math.PI) * dt;
      }
      const e = this.town.edges[w.edge];
      if (w.along >= e.len) {
        const on = this.town.adj[w.to].filter((n) => n.edge !== w.edge), next = on.length ? on[Math.floor(this.rng() * on.length)] : { to: e.a === w.to ? e.b : e.a, edge: w.edge };
        w.edge = next.edge;
        w.to = next.to;
        w.along = 0.5;
      }
      this.pose(w);
      const near = dist(w, player);
      if (near < CLEAR_M && near > 0) { // a car on the pavement: they're always quicker than it
        w.x = player.x + ((w.x - player.x) / near) * CLEAR_M;
        w.z = player.z + ((w.z - player.z) / near) * CLEAR_M;
      }
    }
  }
}
