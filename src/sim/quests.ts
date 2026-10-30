// Quests: the offer generator and one quest's lifecycle. Pay comes only from economy.ts, so generated
// text can never change it.
import type { Place, QuestText, QuestType } from '../../schemas/content.ts';
import { CARGO_BONUS, payout, QUEST_PAY, ROUTE_BANDS, TIP_BONUS, TRIAL_GRADES, trialKmh, type Car } from './economy.ts';
import { pointAt, route, type Route } from './route.ts';
import { dist, type Plot, type Rng, type Town, type Vec } from './town.ts';

export type Offer = {
  id: number; type: QuestType; title: string; text: string;
  start: Plot; end: Plot; startName: string; endName: string;
  routeKm: number; approachKm: number; litres: number; basePay: number; maxPay: number; route: Route;
  gates: Vec[]; goldSeconds: number;
};
export type QuestPhase = 'HeadingToStart' | 'Active';

const SAFETY = 1.3; // litres quoted on an offer include hard throttle
export const CARE_PER_BUMP = 0.2;
export const CARE_PER_HARD_STOP = 0.1;

export type QuestContent = { places: Place[]; quests: QuestText[] };

function bandKm(rng: Rng): { min: number; max: number } {
  let r = rng() * ROUTE_BANDS.reduce((s, b) => s + b.weight, 0);
  for (const b of ROUTE_BANDS) if ((r -= b.weight) <= 0) return b;
  return ROUTE_BANDS[0];
}

const TYPES = ['delivery', 'passenger', 'trial'] as const;
const pickType = (rng: Rng): QuestType => TYPES[Math.floor(rng() * 3)];

function maxGrade(type: QuestType) {
  return type === 'trial' ? TRIAL_GRADES[0].mult : type === 'delivery' ? 1 + CARGO_BONUS : 1 + TIP_BONUS;
}

export class QuestGenerator {
  private nextId = 1;
  private lastEnd: Plot | null = null;
  private recent: string[] = []; // job cards shown lately, so a list never repeats one
  private town: Town;
  private content: QuestContent;
  private rng: Rng;
  constructor(town: Town, content: QuestContent, rng: Rng) {
    this.town = town;
    this.content = content;
    this.rng = rng;
  }

  private place(p: Plot): string {
    const places = this.content.places;
    return places[this.town.plots.indexOf(p) % places.length]?.name ?? 'Town Square';
  }

  private make(type: QuestType, from: Vec, car: Car, start: Plot, end: Plot, r: Route): Offer {
    const { rng } = this;
    const routeKm = r.length / 1000;
    const approachKm = route(this.town, from, start.road).length / 1000;
    const pool = this.content.quests.filter((q) => q.type === type);
    const fresh = pool.filter((q) => !this.recent.includes(q.id));
    const card = (fresh.length ? fresh : pool)[Math.floor(rng() * (fresh.length || pool.length))];
    if (card) this.recent = [card.id, ...this.recent].slice(0, 6);
    const endName = this.place(end);
    const gateCount = type === 'trial' ? Math.max(2, Math.round(r.length / 350)) : 0;
    const gates = Array.from({ length: gateCount }, (_, i) => pointAt(r, (r.length * (i + 1)) / (gateCount + 1)));
    return {
      id: this.nextId++, type, title: card?.title ?? 'New job', text: (card?.text ?? 'Head to {dropoff}.').replace('{dropoff}', endName),
      start, end, startName: this.place(start), endName, routeKm, approachKm,
      litres: (routeKm + approachKm) * car.burn * SAFETY,
      basePay: payout(type, routeKm, 1, car.perkMult[type] ?? 1), maxPay: payout(type, routeKm, maxGrade(type), car.perkMult[type] ?? 1),
      route: r, gates, goldSeconds: (routeKm / trialKmh(car)) * 3600,
    };
  }

  private build(type: QuestType, from: Vec, car: Car, band: { min: number; max: number }, maxApproachKm: number): Offer | null {
    const { town, rng } = this;
    const nearby = town.plots.filter((p) => { const d = dist(p, from) / 1000; return d > 0.04 && d < maxApproachKm * 0.8; });
    for (let t = 0; t < 12 && nearby.length; t++) {
      const start = nearby[Math.floor(rng() * nearby.length)];
      const ends = town.plots.filter((p) => { const d = dist(p, start) / 1000; return p !== start && p !== this.lastEnd && d > band.min * 0.5 && d < band.max; });
      if (!ends.length) continue;
      const end = ends[Math.floor(rng() * ends.length)];
      const r = route(town, start.road, end.road);
      if (r.length / 1000 < band.min || r.length / 1000 > band.max) continue;
      const o = this.make(type, from, car, start, end, r);
      if (o.approachKm <= maxApproachKm) return o;
    }
    return null;
  }

  /** Three offers near the player, one of each kind where possible. If none fits the tank, the shortest job replaces one. */
  offers(from: Vec, car: Car, fuel: number): Offer[] {
    const out: Offer[] = [];
    const first = Math.floor(this.rng() * 3);
    for (let t = 0; t < 40 && out.length < 3; t++) {
      // One of each kind on the list, so there is always a choice of how to drive.
      const o = this.build(TYPES[(first + out.length) % 3], from, car, bandKm(this.rng), 1.2);
      if (o && !out.some((p) => p.end === o.end)) out.push(o);
    }
    while (out.length < 3) out.push(this.cheapest(from, car, out));
    if (!out.some((o) => o.litres <= fuel)) out[0] = this.cheapest(from, car, out.slice(1));
    this.lastEnd = null;
    return out;
  }

  /** The shortest job from here, found by search rather than luck: this is what keeps a broke player moving. */
  private cheapest(from: Vec, car: Car, taken: Offer[]): Offer {
    const byDist = (p: Vec) => (a: Plot, b: Plot) => dist(a, p) - dist(b, p);
    let best: { start: Plot; end: Plot; r: Route; km: number } | null = null;
    for (const start of [...this.town.plots].sort(byDist(from)).slice(0, 5)) {
      const ends = this.town.plots.filter((p) => p !== start && !taken.some((o) => o.end === p) && dist(p, start) > 200).sort(byDist(start)).slice(0, 4);
      for (const end of ends) {
        const r = route(this.town, start.road, end.road);
        const km = (route(this.town, from, start.road).length + r.length) / 1000;
        if (r.length >= 250 && (!best || km < best.km)) best = { start, end, r, km };
      }
    }
    const b = best!; // the town test proves plots are close enough for this to exist
    return this.make(pickType(this.rng), from, car, b.start, b.end, b.r);
  }

  noteFinished(end: Plot) { this.lastEnd = end; }
}

export class ActiveQuest {
  phase: QuestPhase = 'HeadingToStart';
  care = 1;
  elapsed = 0;
  gate = 0;
  offer: Offer;
  constructor(offer: Offer) { this.offer = offer; }

  get target(): Vec {
    if (this.phase === 'HeadingToStart') return this.offer.start.road;
    if (this.offer.type === 'trial' && this.gate < this.offer.gates.length) return this.offer.gates[this.gate];
    return this.offer.end.road;
  }

  onBump() { this.care = Math.max(0, this.care - CARE_PER_BUMP); }
  onHardStop() { if (this.offer.type === 'passenger') this.care = Math.max(0, this.care - CARE_PER_HARD_STOP); }

  /** Pay and grade name at the finish; pay 0 means the trial was missed. */
  finish(car: Car): { pay: number; grade: string } {
    const { type, routeKm, goldSeconds } = this.offer;
    const perk = car.perkMult[type] ?? 1;
    if (type === 'trial') {
      const g = TRIAL_GRADES.find((x) => this.elapsed <= goldSeconds * x.within);
      return g ? { pay: payout(type, routeKm, g.mult, perk), grade: g.name } : { pay: 0, grade: 'Missed' };
    }
    const bonus = (type === 'delivery' ? CARGO_BONUS : TIP_BONUS) * this.care;
    return { pay: payout(type, routeKm, 1 + bonus, perk), grade: this.care > 0.75 ? 'Spotless' : this.care > 0.35 ? 'Decent' : 'Rough' };
  }

  get overTime(): boolean {
    return this.offer.type === 'trial' && this.phase === 'Active' && this.elapsed > this.offer.goldSeconds * TRIAL_GRADES[2].within;
  }
}

export { QUEST_PAY };
