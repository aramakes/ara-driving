// The town: a seeded road graph on a 3 km square, buildings between the roads, stations, home and place plots.
// Pure data, no rendering, so tests and headless runs use the same town the player sees.
export type Vec = { x: number; z: number };
export type RoadNode = Vec & { id: number };
export type Edge = { a: number; b: number; len: number };
export type Box = { x: number; z: number; hx: number; hz: number; h: number; hue: number };
export type Plot = Vec & { node: number; road: Vec };

export const SIZE = 3000;
export const ROAD_W = 12;
export const PLOT_SOLID = 7; // half the footprint of a place's building
const N = 11;

export function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export type Rng = ReturnType<typeof makeRng>;

export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);

export class Town {
  nodes: RoadNode[] = [];
  edges: Edge[] = [];
  adj: { to: number; edge: number }[][] = [];
  boxes: Box[] = [];
  trees: Vec[] = [];
  home!: Plot;
  stations: Plot[] = [];
  plots: Plot[] = [];
  spots: Vec[] = []; // hiding places for finds, off the road but reachable
  rough = -1; // the street taken up by today's roadworks or parade, or -1
  private cells = new Map<number, Box[]>();

  constructor(seed = 7) {
    const rng = makeRng(seed);
    this.roads(rng);
    this.sites();
    this.scenery(rng);
    this.hide(makeRng(seed + 1)); // its own stream, so adding spots leaves the town's layout alone
    for (const p of this.plots) this.index({ x: p.x, z: p.z, hx: PLOT_SOLID, hz: PLOT_SOLID, h: 0, hue: 0 }); // the building drawn on a plot is solid
    const open = this.flood();
    this.spots = this.spots.filter((s) => open.has(this.gridKey(s.x, s.z)));
  }

  private gridKey = (x: number, z: number) => Math.round(x / 6) * 10000 + Math.round(z / 6);

  // Every 6 m cell a car can get to from home, so nothing is ever hidden behind a closed row of buildings.
  private flood(): Set<number> {
    const start = this.home.road, seen = new Set([this.gridKey(start.x, start.z)]), todo = [start];
    while (todo.length) {
      const { x, z } = todo.pop()!;
      for (const [a, b] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) {
        const nx = x + a, nz = z + b, k = this.gridKey(nx, nz);
        if (nx < 4 || nz < 4 || nx > SIZE - 4 || nz > SIZE - 4 || seen.has(k) || this.boxAt(nx, nz, 2)) continue;
        seen.add(k);
        todo.push({ x: nx, z: nz });
      }
    }
    return seen;
  }

  private roads(rng: Rng) {
    const at = (i: number, j: number) => i * N + j;
    const span = (SIZE - 2 * 150) / (N - 1);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const edgeI = i === 0 || i === N - 1, edgeJ = j === 0 || j === N - 1;
      const jitter = () => (rng() - 0.5) * 70;
      this.nodes.push({ id: at(i, j), x: 150 + i * span + (edgeI ? 0 : jitter()), z: 150 + j * span + (edgeJ ? 0 : jitter()) });
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const border = (k: number) => k === 0 || k === N - 1;
      // Dropping a few inner links gives longer blocks, so the grid does not read as graph paper.
      if (i < N - 1 && (border(j) || rng() > 0.14)) this.link(at(i, j), at(i + 1, j));
      if (j < N - 1 && (border(i) || rng() > 0.14)) this.link(at(i, j), at(i, j + 1));
    }
    this.connect();
    this.adj = this.nodes.map(() => []);
    this.edges.forEach((e, k) => { this.adj[e.a].push({ to: e.b, edge: k }); this.adj[e.b].push({ to: e.a, edge: k }); });
  }

  private link(a: number, b: number) {
    this.edges.push({ a, b, len: dist(this.nodes[a], this.nodes[b]) });
  }

  // The border ring always survives, but an inner node can lose every link; tie it to its nearest neighbour.
  private connect() {
    const seen = new Set([0]), stack = [0];
    const near = (n: number) => this.edges.filter((e) => e.a === n || e.b === n).map((e) => (e.a === n ? e.b : e.a));
    while (stack.length) for (const m of near(stack.pop()!)) if (!seen.has(m)) { seen.add(m); stack.push(m); }
    for (const n of this.nodes) {
      if (seen.has(n.id)) continue;
      const best = [...seen].sort((p, q) => dist(this.nodes[p], n) - dist(this.nodes[q], n))[0];
      this.link(n.id, best);
      seen.add(n.id);
    }
  }

  // A plot sits on the verge of an edge's midpoint, set back from the road.
  private plotAt(edge: Edge, side: 1 | -1, setback = 26, t = 0.5): Plot {
    const a = this.nodes[edge.a], b = this.nodes[edge.b];
    const dx = (b.x - a.x) / edge.len, dz = (b.z - a.z) / edge.len;
    const road = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    return { x: road.x - dz * side * setback, z: road.z + dx * side * setback, node: edge.a, road };
  }

  private sites() {
    const nearest = (x: number, z: number) => this.edges.reduce((best, e) => {
      const m = { x: (this.nodes[e.a].x + this.nodes[e.b].x) / 2, z: (this.nodes[e.a].z + this.nodes[e.b].z) / 2 };
      return dist(m, { x, z }) < dist(this.mid(best), { x, z }) ? e : best;
    }, this.edges[0]);
    this.home = this.plotAt(nearest(SIZE / 2, SIZE / 2), 1, 30);
    const spots: [number, number][] = [[750, 750], [2250, 750], [750, 2250], [2250, 2250], [1500, 450], [1500, 2550]];
    this.stations = spots.map(([x, z]) => this.plotAt(nearest(x, z), -1, 24));
    const taken = [this.home, ...this.stations];
    this.edges.forEach((e, k) => {
      if (k % 2) return;
      const p = this.plotAt(e, k % 4 ? 1 : -1, 18, 0.5);
      if (e.len > 120 && taken.every((t) => dist(t, p) > 60)) this.plots.push(p);
    });
  }

  private mid(e: Edge): Vec {
    return { x: (this.nodes[e.a].x + this.nodes[e.b].x) / 2, z: (this.nodes[e.a].z + this.nodes[e.b].z) / 2 };
  }

  private scenery(rng: Rng) {
    const clear = [this.home, ...this.stations, ...this.plots];
    const onRoad = (x: number, z: number, m: number) => this.edges.some((e) => this.segDist({ x, z }, e) < m);
    const roadFree = (x: number, z: number, hx: number, hz: number) => [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, b]) => !onRoad(x + a * hx, z + b * hz, ROAD_W / 2 + 3));
    // Buildings face the street: walk each side of each road and fill the frontage, leaving gaps for trees.
    for (const e of this.edges) {
      const a = this.nodes[e.a], b = this.nodes[e.b];
      const ux = (b.x - a.x) / e.len, uz = (b.z - a.z) / e.len, alongX = Math.abs(ux) > Math.abs(uz);
      for (const side of [1, -1]) {
        for (let along = 22; along < e.len - 22;) {
          const halfLong = 9 + rng() * 11, depth = 7 + rng() * 8;
          along += halfLong;
          const off = ROAD_W / 2 + 7 + depth;
          const x = a.x + ux * along - uz * side * off, z = a.z + uz * along + ux * side * off;
          const hx = alongX ? halfLong : depth, hz = alongX ? depth : halfLong, r = Math.max(hx, hz);
          along += halfLong + 3 + rng() * 6;
          if (rng() < 0.16 || x < 20 || z < 20 || x > SIZE - 20 || z > SIZE - 20) continue;
          if (clear.some((c) => dist(c, { x, z }) < r + 18)) continue;
          if (!roadFree(x, z, hx, hz) || this.boxAt(x, z, r + 2)) continue;
          const box = { x, z, hx, hz, h: 7 + rng() * rng() * 30, hue: rng() };
          this.boxes.push(box);
          this.index(box);
        }
      }
    }
    for (let t = 0; t < 2400 && this.trees.length < 700; t++) {
      const x = 20 + rng() * (SIZE - 40), z = 20 + rng() * (SIZE - 40);
      if (!onRoad(x, z, ROAD_W / 2 + 3) && !this.boxAt(x, z, 4) && clear.every((c) => dist(c, { x, z }) > 22)) this.trees.push({ x, z });
    }
  }

  // Away from the road and spread across the whole town.
  private hide(rng: Rng) {
    const clear = [this.home, ...this.stations, ...this.plots];
    for (let t = 0; t < 6000 && this.spots.length < 48; t++) {
      const p = { x: 40 + rng() * (SIZE - 80), z: 40 + rng() * (SIZE - 80) };
      const road = Math.min(...this.edges.map((e) => this.segDist(p, e)));
      if (road < 14 || road > 70 || this.boxAt(p.x, p.z, 5)) continue;
      if (clear.every((c) => dist(c, p) > 30) && this.spots.every((s) => dist(s, p) > 130)) this.spots.push(p);
    }
  }

  segDist(p: Vec, e: Edge): number {
    const a = this.nodes[e.a], b = this.nodes[e.b];
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (e.len * e.len)));
    return Math.hypot(p.x - (a.x + (b.x - a.x) * t), p.z - (a.z + (b.z - a.z) * t));
  }

  private key = (x: number, z: number) => Math.floor(x / 60) * 1000 + Math.floor(z / 60);
  private index(b: Box) {
    for (let x = b.x - b.hx; x <= b.x + b.hx + 60; x += 60) for (let z = b.z - b.hz; z <= b.z + b.hz + 60; z += 60) {
      const k = this.key(x, z);
      if (!this.cells.has(k)) this.cells.set(k, []);
      if (!this.cells.get(k)!.includes(b)) this.cells.get(k)!.push(b);
    }
  }

  /** The building a circle at (x, z) touches, if any. */
  boxAt(x: number, z: number, r: number): Box | null {
    for (const b of this.cells.get(this.key(x, z)) ?? []) if (Math.abs(x - b.x) < b.hx + r && Math.abs(z - b.z) < b.hz + r) return b;
    return null;
  }

  offRoad(p: Vec): boolean {
    return !this.edges.some((e) => Math.abs(p.x - (this.nodes[e.a].x + this.nodes[e.b].x) / 2) < e.len && this.segDist(p, e) < ROAD_W / 2 + 1);
  }

  nearestStation(p: Vec): Plot {
    return this.stations.reduce((b, s) => (dist(s, p) < dist(b, p) ? s : b));
  }

  roughAt(p: Vec): boolean {
    return this.rough >= 0 && this.segDist(p, this.edges[this.rough]) < ROAD_W / 2 + 1;
  }

  /** The closest point on any road, and the edge it lies on. */
  snap(p: Vec): { point: Vec; edge: number } {
    let best = { d: Infinity, edge: 0, point: p };
    this.edges.forEach((e, k) => {
      const a = this.nodes[e.a], b = this.nodes[e.b];
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (e.len * e.len)));
      const point = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      const d = dist(point, p);
      if (d < best.d) best = { d, edge: k, point };
    });
    return { point: best.point, edge: best.edge };
  }
}
