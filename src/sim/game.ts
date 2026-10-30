// The game director: owns the simulation, runs it in fixed steps and emits events. It knows nothing about
// screens or sound, so tests and headless reviews run the same rules the player gets.
import { NEUTRAL, PlayerCar, type DriveIntent, type DriveState } from './car.ts';
import { carById, FUEL_PRICE, HOME_TOPUP_PCT } from './economy.ts';
import { FuelManager } from './fuel.ts';
import { ActiveQuest, QuestGenerator, type Offer, type QuestContent } from './quests.ts';
import { Navigator, route, routeVia, type Cue } from './route.ts';
import { dist, makeRng, Town, type Plot, type Vec } from './town.ts';

export const STEP = 1 / 60;
const STOP_ZONE = 16, GATE_ZONE = 20, STATION_ZONE = 16, HOME_ZONE = 18, STOP_MPS = 3;
const OFF_ROUTE_M = 25, OFF_ROUTE_S = 2, REROUTE_COOLDOWN_S = 10;
const HARD_STOP_MPS2 = 11, BUMP_MPS = 4;

export type GameEvent =
  | { type: 'fuelLow'; level: 'amber' | 'red' }
  | { type: 'tankEmpty' }
  | { type: 'cue'; cue: Cue }
  | { type: 'recalculating' }
  | { type: 'driveState'; state: DriveState }
  | { type: 'questStarted'; offer: Offer }
  | { type: 'questPhase'; label: string }
  | { type: 'questDone'; offer: Offer; pay: number; grade: string }
  | { type: 'questFailed'; offer: Offer; reason: string }
  | { type: 'points'; points: number }
  | { type: 'bump'; speed: number }
  | { type: 'offers' };

/** Where Points live. The app backs this with the shared profile; tests use a number. */
export type Wallet = { points(): number; spend(n: number): boolean; earn(n: number): void };

export class Game {
  town: Town;
  player: PlayerCar;
  fuel = new FuelManager();
  quest: ActiveQuest | null = null;
  offers: Offer[] = [];
  nav: Navigator | null = null;
  waypoint: Vec | null = null;
  time = 0;
  private gen: QuestGenerator;
  private handlers: ((e: GameEvent) => void)[] = [];
  private lastState: DriveState = 'Parked';
  private offRoute = 0;
  private lastReroute = -99;
  private lastSpeed = 0;
  private wallet: Wallet;

  constructor(content: QuestContent, wallet: Wallet, opts: { carId?: string; fuel?: number; seed?: number; town?: Town } = {}) {
    this.wallet = wallet;
    this.town = opts.town ?? new Town();
    this.player = new PlayerCar(opts.carId ?? 'hatchback', opts.fuel);
    this.gen = new QuestGenerator(this.town, content, makeRng(opts.seed ?? Date.now() % 100000));
    this.goHome();
    this.refreshOffers();
  }

  on(h: (e: GameEvent) => void) { this.handlers.push(h); }
  private emit(e: GameEvent) { for (const h of this.handlers) h(e); }

  /** Facing the road from a plot, so the first press of the pedal drives out. */
  private parkAt(p: Plot) {
    this.player.place(p.road.x, p.road.z, Math.atan2(p.road.x - p.x, p.road.z - p.z) + Math.PI / 2);
    this.player.state = 'Parked';
    this.setNav(this.waypoint); // a waypoint survives the trip, routed from the new spot
  }

  private goHome() {
    this.parkAt(this.town.home);
    this.homeTopUp();
  }

  private homeTopUp() {
    const floor = this.player.car.tank * HOME_TOPUP_PCT;
    if (this.player.fuel < floor) this.fuel.add(this.player, floor - this.player.fuel);
  }

  refreshOffers() {
    this.offers = this.gen.offers(this.player, this.player.car, this.player.fuel);
    this.emit({ type: 'offers' });
  }

  setCar(id: string, fuel?: number) {
    this.player.car = carById(id);
    this.player.fuel = Math.min(fuel ?? this.player.car.tank, this.player.car.tank);
    this.refreshOffers();
  }

  private setNav(target: Vec | null) {
    this.nav = target ? new Navigator(route(this.town, this.player, target, this.player.dir)) : null;
  }

  setWaypoint(p: Vec | null) {
    this.waypoint = p ? this.town.snap(p).point : null;
    if (!this.quest) this.setNav(this.waypoint);
  }

  routeToStation() {
    this.waypoint = { ...this.town.nearestStation(this.player).road };
    if (!this.quest) this.setNav(this.waypoint);
  }

  accept(id: number) {
    const offer = this.offers.find((o) => o.id === id);
    if (!offer || this.quest) return;
    this.quest = new ActiveQuest(offer);
    this.waypoint = null;
    this.setNav(offer.start.road);
    this.emit({ type: 'questStarted', offer });
  }

  private endQuest() {
    this.quest = null;
    this.setNav(this.waypoint);
    this.refreshOffers();
  }

  failQuest(reason: string) {
    if (!this.quest) return;
    const offer = this.quest.offer;
    this.emit({ type: 'questFailed', offer, reason });
    this.endQuest();
  }

  /** Free and burns nothing. Any active quest is forfeited; the app confirms that first. */
  fastTravel(to: 'home' | 'station') {
    this.failQuest('You fast travelled');
    if (to === 'home') this.goHome();
    else this.parkAt(this.town.nearestStation(this.player));
    this.refreshOffers();
  }

  acceptTow() {
    if (this.player.state !== 'Stranded') return;
    this.failQuest('The tow ended the job');
    this.goHome();
    this.refreshOffers();
  }

  get atStation(): Plot | null {
    const s = this.town.nearestStation(this.player);
    return dist(s, this.player) < STATION_ZONE + 10 || dist(s.road, this.player) < STATION_ZONE ? s : null;
  }

  /** Home has a pump too: a towed player with Points must never need a station out of range. */
  get canRefuel(): boolean {
    const atPump = this.atStation !== null || dist(this.town.home.road, this.player) < HOME_ZONE;
    return atPump && Math.abs(this.player.speed) < STOP_MPS && (this.player.state === 'Driving' || this.player.state === 'Parked' || this.player.state === 'Coasting' || this.player.state === 'Stranded');
  }

  beginRefuel() {
    if (this.canRefuel) { this.player.speed = 0; this.player.state = 'Refuelling'; }
  }

  /** Buys up to `litres`, limited by the tank and the balance. Returns litres bought. */
  buyFuel(litres: number): number {
    const room = this.player.car.tank - this.player.fuel;
    const bought = Math.min(litres, room, this.wallet.points() / FUEL_PRICE);
    const cost = Math.ceil(bought * FUEL_PRICE); // part litres round up, so a fill-up reaches the brim
    if (bought <= 0 || !this.wallet.spend(cost)) return 0;
    this.fuel.add(this.player, bought);
    this.emit({ type: 'points', points: this.wallet.points() });
    return bought;
  }

  endRefuel() {
    if (this.player.state !== 'Refuelling') return;
    this.player.state = this.player.fuel > 0 ? 'Parked' : 'Stranded';
    this.refreshOffers();
  }

  step(intent: DriveIntent = NEUTRAL) {
    this.time += STEP;
    const p = this.player;
    this.lastSpeed = p.speed;
    const impact = p.step(STEP, intent, this.town);
    if (impact > BUMP_MPS) { this.quest?.onBump(); this.emit({ type: 'bump', speed: impact }); }
    else if ((this.lastSpeed - p.speed) / STEP > HARD_STOP_MPS2 + 3) this.quest?.onHardStop();

    for (const e of this.fuel.tick(STEP, p, intent, dist(this.town.nearestStation(p), p) / 1000)) this.emit(e);

    if (p.state !== this.lastState) { this.lastState = p.state; this.emit({ type: 'driveState', state: p.state }); }
    if (p.state === 'Parked' && dist(this.town.home.road, p) < HOME_ZONE) this.homeTopUp();
    this.stepQuest();
    this.stepNav();
  }

  private stepNav() {
    const { nav, player } = this;
    if (!nav) return;
    const cue = nav.step(player, Math.abs(player.speed));
    if (cue) this.emit({ type: 'cue', cue });
    this.offRoute = nav.off > OFF_ROUTE_M ? this.offRoute + STEP : 0;
    if (this.offRoute > OFF_ROUTE_S && this.time - this.lastReroute > REROUTE_COOLDOWN_S) {
      this.lastReroute = this.time;
      this.offRoute = 0;
      const q = this.quest;
      if (q?.phase === 'Active' && q.offer.type === 'trial') this.nav = new Navigator(routeVia(this.town, player, [...q.offer.gates.slice(q.gate), q.offer.end.road], player.dir));
      else this.setNav(nav.route.points.at(-1)!);
      this.emit({ type: 'recalculating' });
    }
    if (!this.quest && this.waypoint && nav.next() === null) { this.waypoint = null; this.nav = null; }
    else if (!this.quest && this.waypoint && dist(this.waypoint, player) < 15) { this.waypoint = null; this.nav = null; }
  }

  private stepQuest() {
    const q = this.quest, p = this.player;
    if (!q) return;
    const stopped = Math.abs(p.speed) < STOP_MPS;
    if (q.phase === 'HeadingToStart') {
      if (dist(q.offer.start.road, p) < STOP_ZONE && (stopped || q.offer.type === 'trial')) {
        q.phase = 'Active';
        q.elapsed = 0;
        this.nav = new Navigator(q.offer.route);
        this.emit({ type: 'questPhase', label: q.offer.type === 'trial' ? 'Go! Hit every checkpoint' : q.offer.type === 'passenger' ? 'Passenger on board' : 'Cargo loaded' });
      }
      return;
    }
    q.elapsed += STEP;
    if (q.offer.type === 'trial') {
      if (q.gate < q.offer.gates.length && dist(q.offer.gates[q.gate], p) < GATE_ZONE) {
        q.gate++;
        this.emit({ type: 'questPhase', label: `Checkpoint ${q.gate} of ${q.offer.gates.length}` });
      }
      if (q.overTime) return this.failQuest('Out of time');
    }
    const gatesDone = q.gate >= q.offer.gates.length;
    if (gatesDone && dist(q.offer.end.road, p) < STOP_ZONE && (stopped || q.offer.type === 'trial')) {
      const { pay, grade } = q.finish(p.car);
      if (pay > 0) { this.wallet.earn(pay); this.emit({ type: 'points', points: this.wallet.points() }); }
      this.emit({ type: 'questDone', offer: q.offer, pay, grade });
      this.gen.noteFinished(q.offer.end);
      this.endQuest();
    }
  }
}

export const breadcrumbs = (g: Game, spacing = 18, count = 16): Vec[] => {
  const nav = g.nav;
  if (!nav) return [];
  const out: Vec[] = [];
  let along = nav.travelled + 10;
  const pts = nav.route;
  for (let i = 0; i < count && along < pts.length; i++, along += spacing) {
    let k = 0;
    while (k < pts.points.length - 2 && pts.cum[k + 1] < along) k++;
    const t = (along - pts.cum[k]) / (pts.cum[k + 1] - pts.cum[k]);
    const a = pts.points[k], b = pts.points[k + 1];
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return out;
};
