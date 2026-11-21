// The town's cat: one cat on the pavements, walking the same streets as the people (walkers.ts). Her walk is about
// 0.6 m/s: a 2013 pressure-walkway study of domestic cats averaged 0.61-0.63 m/s (read through a search summary, not the
// paper itself). Judged, with no study behind them: a startled cat trots off at 3 m/s, bolts from a moving car within
// 6 m or a person on foot within 2.5 m, and sits down at a junction one time in four for 5-15 s. She keeps to the
// pavement and turns at junctions as people do, so she is never on the road where a car would meet her; when a car is
// close she bolts, so the town stays a friendly toy and no cat is hit.
import { dist, ROAD_W, type Rng, type Town, type Vec } from './town.ts';

export const CAT_WALK_MPS = 0.6;
export const CAT_RUN_MPS = 3;
const STRIDE_M = 0.2; // judged: one step of a cat's walk, for the view's leg swing
const PAVEMENT = ROAD_W / 2 + 1.6; // the middle of the pavement, as walkers.ts
const KERB_M = ROAD_W / 2 + 2; // a cat stops this far from a junction's middle, as walkers.ts
const NOTICE_CAR_M = 6, NOTICE_FOOT_M = 2.5, MOVING_MPS = 0.8, BOLT_S = 4; // judged
const SIT_SHARE = 0.25, SIT_MIN_S = 5, SIT_MAX_S = 15; // judged: how often she sits down at a corner, and for how long
const SPAWN_MIN = 30, SPAWN_MAX = 160, DESPAWN = 220; // metres from the player: she turns up nearby and fades when far off

/** Something the cat can be scared by: a car (its speed as driven) or a person on foot. */
export type Threat = { x: number; z: number; speed: number; foot?: boolean };

export class Cat {
  x = 0;
  z = 0;
  heading = 0; // radians, the way she faces (+z is 0)
  speed = 0; // m/s now
  bolting = false;
  sitting = false;
  phase = 0; // the walk cycle, for the view's legs
  private town: Town;
  private rng: Rng;
  private edge = 0; // the road she is on
  private to = 0; // the node she is walking towards
  private along = 0; // metres along the edge from the node she came from
  private side: 1 | -1 = 1; // which pavement
  private left = 0; // seconds left in a sit or a bolt

  constructor(town: Town, rng: Rng, near: Vec) {
    this.town = town;
    this.rng = rng;
    this.place(near);
  }

  /** Walk on, sit, bolt, or turn up somewhere new if she is out of range. `focus` is where the player is. */
  step(dt: number, threats: readonly Threat[], focus: Vec) {
    if (dist(this, focus) > DESPAWN) {
      this.place(focus);
      return;
    }
    if (!this.bolting) {
      const scary = threats.find((t) => dist(t, this) < (t.foot ? NOTICE_FOOT_M : Math.abs(t.speed) > MOVING_MPS ? NOTICE_CAR_M : 0));
      if (scary) this.bolt(scary);
    }
    if (this.bolting || this.sitting) {
      this.left -= dt;
      if (this.left <= 0) {
        this.bolting = false;
        this.sitting = false;
      }
    }
    this.speed = this.sitting ? 0 : this.bolting ? CAT_RUN_MPS : CAT_WALK_MPS;
    if (this.speed > 0) {
      this.along += this.speed * dt;
      this.phase += (this.speed / STRIDE_M) * Math.PI * dt;
    }
    // Round the corner at the end of each road, a few times over in case one step covers more than one.
    for (let turns = 0; turns < 4 && this.along >= this.town.edges[this.edge].len; turns++) this.turn();
    this.pose();
  }

  /** Put her on a random pavement near `near`, walking away from the middle of the road she is on. */
  private place(near: Vec) {
    const { edges, nodes } = this.town;
    // Look for a road in the spawn band; if there is none (the player is far from every street), take the nearest road found.
    let pick = { k: 0, spot: near }, pickD = Infinity;
    for (let t = 0; t < 200; t++) {
      const k = Math.floor(this.rng() * edges.length);
      const e = edges[k], a = nodes[e.a], b = nodes[e.b], s = this.rng();
      const spot = { x: a.x + (b.x - a.x) * s, z: a.z + (b.z - a.z) * s };
      const d = dist(spot, near);
      if (d > SPAWN_MIN && d < SPAWN_MAX) { pick = { k, spot }; break; }
      if (d < pickD) { pickD = d; pick = { k, spot }; }
    }
    const { k, spot } = pick;
    const e = edges[k];
    this.edge = k;
    this.to = this.rng() < 0.5 ? e.a : e.b;
    const from = nodes[this.otherEnd(e, this.to)];
    this.along = Math.min(e.len - KERB_M - 1, Math.max(KERB_M + 1, dist(spot, from)));
    this.side = this.rng() < 0.5 ? 1 : -1;
    this.sitting = false;
    this.bolting = false;
    this.left = 0;
    this.pose();
  }

  /** Run off along the road, away from the threat: turn round if it is ahead of her. */
  private bolt(threat: Threat) {
    this.bolting = true;
    this.sitting = false;
    this.left = BOLT_S;
    const e = this.town.edges[this.edge], from = this.town.nodes[this.otherEnd(e, this.to)], to = this.town.nodes[this.to];
    const ahead = ((threat.x - this.x) * (to.x - from.x) + (threat.z - this.z) * (to.z - from.z)) / e.len;
    if (ahead > 0) {
      this.to = this.otherEnd(e, this.to);
      this.along = e.len - this.along;
    }
  }

  /** At the end of a road: carry on by a random road from this junction (or back, at a dead end), and maybe sit down. */
  private turn() {
    const e = this.town.edges[this.edge], node = this.to;
    const ways = this.town.adj[node].filter((a) => a.edge !== this.edge);
    const next = ways.length ? ways[Math.floor(this.rng() * ways.length)] : { to: this.otherEnd(e, node), edge: this.edge };
    this.edge = next.edge;
    this.to = next.to;
    this.along = KERB_M; // past the junction's kerb, on the new road
    if (!this.bolting && this.rng() < SIT_SHARE) {
      this.sitting = true;
      this.left = SIT_MIN_S + this.rng() * (SIT_MAX_S - SIT_MIN_S);
    }
  }

  private otherEnd(e: { a: number; b: number }, node: number): number {
    return e.a === node ? e.b : e.a;
  }

  /** Where she is on her pavement and which way she faces, from the road she is on. Same maths as walkers.ts. */
  private pose() {
    const e = this.town.edges[this.edge], b = this.town.nodes[this.to], a = this.town.nodes[this.otherEnd(e, this.to)];
    const dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len, off = PAVEMENT * this.side;
    this.x = a.x + dx * this.along + dz * off;
    this.z = a.z + dz * this.along - dx * off;
    this.heading = Math.atan2(dx, dz);
  }
}
