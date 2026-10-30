// The HUD and every panel. Reads the game, sends player choices back through Game's methods.
import type { CatalogueItem, CatalogueKind } from '../../schemas/content.ts';
import { credit, spend, unlock, type Player } from '../../schemas/profile.ts';
import { putGameSave, putPlayer } from '../../kit/profile.ts';
import { Dpad, FloatingJoystick, Keyboard, STICK_RADIUS, Tilt, type Held, type InputRouter, type InputScheme, type SchemeId } from '../input/schemes.ts';
import { GAME_ID, SAVE_KEY, type Design, type DriveSave, type Driver } from '../save.ts';
import { carById, CARS, WARN_CRITICAL_PCT, WARN_LOW_PCT } from '../sim/economy.ts';
import type { Game, GameEvent, Wallet } from '../sim/game.ts';
import { dist } from '../sim/town.ts';
import type { Sound } from './sound.ts';
import { CAMERA_NAMES, type View } from '../view/scene.ts';
import { drawMini, drawWorld, townImage } from './map.ts';
import { cueKey, type VoiceGuide } from './voice.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const HUB_URL = '../ara-games/';
const TIER_LABEL = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };

type Tab = 'cars' | 'paint' | 'pattern' | 'decal' | 'body' | 'outfit' | 'accessory';
const TABS: [Tab, string][] = [['cars', 'Cars'], ['paint', 'Paint'], ['pattern', 'Patterns'], ['decal', 'Decals'], ['body', 'Body'], ['outfit', 'Outfits'], ['accessory', 'Accessories']];

/** The shared player, kept in memory and written after every change. */
export class ProfileWallet implements Wallet {
  player: Player;
  constructor(player: Player) { this.player = player; }
  points() { return this.player.coins; }
  spend(n: number) {
    const next = spend(this.player, n);
    if (!next) return false;
    this.player = next;
    void putPlayer(next);
    return true;
  }
  earn(n: number) {
    this.player = credit(this.player, n);
    void putPlayer(this.player);
  }
  owns(id: string) { return this.player.games[GAME_ID]?.unlocked.includes(id) ?? false; }
  grant(id: string) {
    this.player = unlock(this.player, GAME_ID, [id], new Date().toISOString());
    void putPlayer(this.player);
  }
}

export class App {
  game: Game;
  view: View;
  wallet: ProfileWallet;
  save: DriveSave;
  router: InputRouter;
  voice: VoiceGuide;
  sound: Sound;
  catalogue: CatalogueItem[];
  held: Held = { left: false, right: false, go: false, brake: false };
  schemes: Record<SchemeId, InputScheme>;
  paused = false;
  private img: HTMLCanvasElement;
  private mini = $<HTMLCanvasElement>('mini');
  private tab: Tab = 'cars';
  private bannerClock = 0;
  private toastClock = 0;
  private miniClock = 0;
  private actionsKey = '';
  private trackerKey = '';
  private hintClock = 1;

  constructor(game: Game, view: View, wallet: ProfileWallet, save: DriveSave, router: InputRouter, voice: VoiceGuide, sound: Sound, catalogue: CatalogueItem[]) {
    this.game = game; this.view = view; this.wallet = wallet; this.save = save;
    this.router = router; this.voice = voice; this.sound = sound; this.catalogue = catalogue;
    this.schemes = { dpad: new Dpad(this.held), joystick: new FloatingJoystick(this.held), tilt: new Tilt(this.held), keyboard: new Keyboard() };
    router.fallback = this.schemes.joystick;
    this.img = townImage(game);
    game.on((e) => this.onEvent(e));
    this.wire();
    document.body.dataset.hand = save.hand;
    this.refreshPoints();
  }

  find = (id?: string) => this.catalogue.find((c) => c.id === id);
  design(): Design { return this.save.designs[this.save.car] ?? {}; }
  store() {
    this.save.fuel[this.save.car] = this.game.player.fuel;
    void putGameSave(SAVE_KEY, this.save);
  }

  async applyScheme(id: SchemeId) {
    const got = await this.router.setScheme(this.schemes[id]);
    this.save.input = got;
    document.body.dataset.scheme = got;
    document.body.classList.toggle('no-touch', got === 'keyboard');
    $('dpad').style.display = got === 'dpad' ? '' : 'none';
    $('steerzone').style.display = got === 'joystick' ? '' : 'none';
    $('tiltcentre').style.display = got === 'tilt' ? '' : 'none';
    this.store();
  }

  // ---- input wiring ----
  private wire() {
    const hold = (id: string, key: keyof Held) => {
      const el = $(id);
      const set = (on: boolean) => { this.held[key] = on; el.classList.toggle('on', on); };
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); set(true); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, () => set(false));
    };
    hold('pad-left', 'left'); hold('pad-right', 'right'); hold('pad-go', 'go'); hold('pad-brake', 'brake');

    const zone = $('steerzone'), stick = $('stick'), knob = $('knob'), js = this.schemes.joystick as FloatingJoystick;
    let id: number | null = null, ox = 0;
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId; ox = e.clientX;
      zone.setPointerCapture(id);
      const r = zone.getBoundingClientRect();
      stick.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;opacity:1`;
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = Math.max(-STICK_RADIUS, Math.min(STICK_RADIUS, e.clientX - ox));
      js.offsetX = dx;
      knob.style.transform = `translateX(${dx}px)`;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null; js.offsetX = 0;
      stick.style.cssText = '';
      knob.style.transform = '';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);

    $('btn-cam').onclick = () => {
      this.save.camera = this.view.nextCamera();
      this.toast(CAMERA_NAMES[this.save.camera]);
      this.store();
    };
    $('tiltcentre').onclick = () => (this.schemes.tilt as Tilt).recentre();
    $('btn-jobs').onclick = () => this.openJobs();
    $('btn-map').onclick = () => this.openMap();
    $('btn-pause').onclick = () => this.openPause();
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.key.toLowerCase() === 'c') $('btn-cam').click();
      if (e.key.toLowerCase() === 'm') this.openMap();
      if (e.key.toLowerCase() === 'j') this.openJobs();
    });
  }

  // ---- events ----
  private onEvent(e: GameEvent) {
    switch (e.type) {
      case 'cue': this.voice.say(cueKey(e.cue)); break;
      case 'recalculating': this.voice.say('recalculating'); break;
      case 'fuelLow':
        this.voice.say(e.level === 'red' ? 'fuel_critical' : 'fuel_low');
        break;
      case 'driveState':
        if (e.state === 'Stranded') this.openStranded();
        this.store();
        break;
      case 'questStarted': this.toast(`${e.offer.title}: head to ${e.offer.startName}`); break;
      case 'questPhase': this.toast(e.label); this.sound.chime(660); break;
      case 'questDone':
        this.sound.chime(990);
        this.toast(e.pay ? `${e.grade}! +${e.pay} Points` : `${e.grade}: no pay this time`);
        this.store();
        break;
      case 'questFailed': this.toast(`Job lost: ${e.reason}`); break;
      case 'points': this.refreshPoints(); break;
      case 'bump': this.sound.chime(140); break;
      case 'offers': break;
    }
  }

  banner(text: string, urgent = false) {
    const b = $('banner');
    b.textContent = text;
    b.className = urgent ? 'urgent' : '';
    b.style.display = 'block';
    this.bannerClock = 3;
  }

  toast(text: string) {
    const t = $('toast');
    t.textContent = text;
    t.style.display = 'block';
    this.toastClock = 2.6;
  }

  refreshPoints() { $('points').textContent = `${this.wallet.points().toLocaleString('en-GB')} Points`; }

  // ---- per-frame HUD ----
  frame(dt: number) {
    const g = this.game, p = g.player;
    if ((this.bannerClock -= dt) <= 0) $('banner').style.display = 'none';
    if ((this.toastClock -= dt) <= 0) $('toast').style.display = 'none';
    $('speed').textContent = `${Math.round(p.kmh)} km/h`;
    const pct = p.fuel / p.car.tank;
    $('fuelfill').style.width = `${pct * 100}%`;
    $('fueltext').textContent = `Fuel ${Math.round(p.fuel)} L`;
    $('fuelchip').className = pct < WARN_CRITICAL_PCT ? 'chip crit' : pct < WARN_LOW_PCT ? 'chip low' : 'chip';

    if ((this.miniClock -= dt) <= 0) { this.miniClock = 1 / 15; drawMini(this.mini, g, this.img); }
    this.compass();
    this.tracker();
    this.actions();
    this.sound.engine(Math.abs(p.speed) / p.vMax, p.state === 'Driving', p.throttle);
    if (p.state === 'Parked' && !g.quest && !g.nav && this.hintClock < 0) { this.hintClock = 9; this.banner(this.hint()); }
    this.hintClock -= dt;
  }

  private hint() {
    const g = this.game;
    return g.player.fuel < g.player.car.tank * WARN_LOW_PCT ? 'Low on fuel: pick a short job' : 'Tap Jobs to find work';
  }

  private compass() {
    const g = this.game, c = $('compass');
    const nav = g.nav;
    c.style.display = nav ? 'block' : 'none';
    if (!nav) return;
    const next = nav.next();
    const t = nav.route.points.find((_, i) => nav.route.cum[i] >= Math.min(nav.travelled + 40, nav.route.length)) ?? nav.route.points.at(-1)!;
    const rel = Math.atan2(t.x - g.player.x, t.z - g.player.z) - g.player.heading;
    c.style.transform = `rotate(${-rel}rad)`;
    if (next?.kind === 'arrive' && !g.quest) c.dataset.left = String(Math.round(next.at - nav.travelled));
  }

  private tracker() {
    const g = this.game, q = g.quest, el = $('tracker');
    let key = '', html = '';
    if (q) {
      const left = Math.max(0, Math.round(dist(q.target, g.player)));
      const sub = q.phase === 'HeadingToStart' ? `Go to ${q.offer.startName}` : q.offer.type === 'trial' ? `${q.gate}/${q.offer.gates.length} checkpoints, ${Math.round(q.elapsed)}s of ${Math.round(q.offer.goldSeconds)}s gold` : `Take it to ${q.offer.endName}`;
      key = `${q.offer.title}|${sub}|${Math.round(left / 10)}`;
      html = `${esc(q.offer.title)}<small>${esc(sub)}, ${left} m</small>`;
    } else if (g.nav) {
      const left = Math.round(g.nav.route.length - g.nav.travelled);
      key = `way|${Math.round(left / 10)}`;
      html = `Waypoint<small>${left} m to go</small>`;
    }
    if (key === this.trackerKey) return;
    this.trackerKey = key;
    el.innerHTML = html;
    el.style.display = key ? 'block' : 'none';
  }

  /** Buttons that only make sense where the car is right now. */
  private actions() {
    const g = this.game, p = g.player;
    const atHome = dist(g.town.home.road, p) < 20 && Math.abs(p.speed) < 3 && !g.quest;
    const pump = g.canRefuel;
    const low = p.fuel / p.car.tank < WARN_LOW_PCT && !pump;
    const key = [atHome, pump, low, p.state === 'Stranded'].join();
    if (key === this.actionsKey) return;
    this.actionsKey = key;
    const box = $('actions');
    box.innerHTML = '';
    const add = (label: string, fn: () => void, cls = '') => {
      const b = document.createElement('button');
      b.textContent = label;
      b.className = cls;
      b.onclick = fn;
      box.append(b);
    };
    if (atHome) add('Garage', () => this.openGarage(), 'primary');
    if (pump) add('Refuel', () => this.openFuel(), atHome ? '' : 'primary');
    if (low) add('Route to station', () => { g.routeToStation(); this.banner('Routing to the nearest station'); });
  }

  // ---- panels ----
  private sheet(id: string, html: string): HTMLElement {
    const s = $(id), card = s.querySelector('.card') as HTMLElement;
    card.innerHTML = html;
    s.classList.add('open');
    this.paused = true;
    return card;
  }
  close(id: string) {
    $(id).classList.remove('open');
    this.paused = [...document.querySelectorAll('.sheet.open')].length > 0;
  }

  openJobs() {
    const g = this.game;
    if (g.quest) {
      const q = g.quest;
      const c = this.sheet('jobs', `<h2>${esc(q.offer.title)}</h2><p>${esc(q.offer.text)}</p><div class="row end"><button class="ghost" id="abandon">Give up this job</button><button class="primary" id="x">Keep driving</button></div>`);
      c.querySelector<HTMLElement>('#x')!.onclick = () => this.close('jobs');
      c.querySelector<HTMLElement>('#abandon')!.onclick = () => { g.failQuest('You gave it up'); this.close('jobs'); };
      return;
    }
    const kinds = { delivery: 'Delivery', passenger: 'Passenger', trial: 'Time trial' };
    const reach = g.player.fuel;
    const rows = g.offers.map((o) => `<div class="offer"><div><b>${esc(o.title)} · ${kinds[o.type]}</b><span>${esc(o.text)}</span><span>${o.routeKm.toFixed(1)} km, ${o.basePay} to ${o.maxPay} Points, about ${Math.ceil(o.litres)} L${o.litres > reach ? ' · <em>refuel first</em>' : ''}</span></div><button class="primary" data-id="${o.id}">Take</button></div>`).join('');
    const c = this.sheet('jobs', `<h2>Jobs nearby</h2>${rows}<div class="row end"><button class="ghost" id="x">Close</button></div>`);
    c.querySelector<HTMLElement>('#x')!.onclick = () => this.close('jobs');
    for (const b of c.querySelectorAll<HTMLElement>('[data-id]')) b.onclick = () => { g.accept(Number(b.dataset.id)); this.close('jobs'); };
  }

  openMap() {
    const g = this.game;
    const c = this.sheet('mapsheet', `<div id="worldwrap"><canvas id="world" width="1000" height="1000"></canvas><div id="mapside">
      <h2>Map</h2>
      <p>Tap a road to set a waypoint. H is home, F is a petrol station.</p>
      <button class="ghost" id="ft-home">Fast travel home</button>
      <button class="ghost" id="ft-station">Fast travel to nearest station</button>
      <button class="ghost" id="clear">Clear waypoint</button>
      <button class="primary" id="x">Back to the road</button>
    </div></div>`);
    const w = c.querySelector<HTMLCanvasElement>('#world')!;
    const draw = () => drawWorld(w, g, this.img);
    draw();
    w.onpointerdown = (e) => {
      const r = w.getBoundingClientRect();
      g.setWaypoint({ x: ((e.clientX - r.left) / r.width) * 3000, z: ((e.clientY - r.top) / r.height) * 3000 });
      draw();
    };
    c.querySelector<HTMLElement>('#x')!.onclick = () => this.close('mapsheet');
    c.querySelector<HTMLElement>('#clear')!.onclick = () => { g.setWaypoint(null); draw(); };
    const travel = (to: 'home' | 'station') => this.confirmForfeit(() => { g.fastTravel(to); this.close('mapsheet'); this.store(); });
    c.querySelector<HTMLElement>('#ft-home')!.onclick = () => travel('home');
    c.querySelector<HTMLElement>('#ft-station')!.onclick = () => travel('station');
  }

  private confirmForfeit(go: () => void) {
    if (!this.game.quest) return go();
    const c = this.sheet('dialog', `<h2>Lose this job?</h2><p>Fast travel ends ${esc(this.game.quest.offer.title)} with no pay.</p><div class="row end"><button class="ghost" id="no">Keep the job</button><button class="primary" id="yes">Fast travel</button></div>`);
    c.querySelector<HTMLElement>('#no')!.onclick = () => this.close('dialog');
    c.querySelector<HTMLElement>('#yes')!.onclick = () => { this.close('dialog'); go(); };
  }

  openFuel() {
    const g = this.game;
    g.beginRefuel();
    const render = () => {
      const p = g.player, room = Math.ceil(p.car.tank - p.fuel), points = this.wallet.points();
      const c = this.sheet('fuelshop', `<h2>Fuel</h2><p>${Math.round(p.fuel)} of ${p.car.tank} L in the tank. Fuel is 1 Point a litre. You have ${points} Points.</p>
        <div class="row"><button data-l="10" class="ghost">+10 L</button><button data-l="${Math.ceil(p.car.tank / 2)}" class="ghost">Half tank</button><button data-l="${room}" class="primary">Fill up (${Math.min(room, points)} Points)</button></div>
        <div class="row end"><button class="ghost" id="x">Drive on</button></div>`);
      for (const b of c.querySelectorAll<HTMLButtonElement>('[data-l]')) {
        b.disabled = room <= 0 || points <= 0;
        b.onclick = () => { g.buyFuel(Number(b.dataset.l)); this.store(); render(); };
      }
      c.querySelector<HTMLElement>('#x')!.onclick = () => { g.endRefuel(); this.close('fuelshop'); };
    };
    render();
  }

  private openStranded() {
    const g = this.game;
    const pump = g.canRefuel;
    const c = this.sheet('dialog', `<h2>Out of fuel</h2><p>${g.quest ? 'A tow home is free, but it ends this job.' : 'A tow home is free.'} You get a free quarter tank when you arrive.</p><div class="row end">${pump ? '<button class="ghost" id="pump">Refuel here</button>' : ''}<button class="primary" id="tow">Tow me home</button></div>`);
    c.querySelector<HTMLElement>('#tow')!.onclick = () => { g.acceptTow(); this.close('dialog'); this.store(); };
    const b = c.querySelector<HTMLElement>('#pump');
    if (b) b.onclick = () => { this.close('dialog'); this.openFuel(); };
  }

  openPause() {
    const s = this.save;
    const opt = (id: string, label: string, on: boolean) => `<button class="ghost ${on ? 'on' : ''}" data-v="${id}">${label}</button>`;
    const c = this.sheet('pause', `<h2>Menu</h2>
      <p>Controls</p><div class="row">${opt('input:joystick', 'Joystick', s.input === 'joystick')}${opt('input:dpad', 'D-pad', s.input === 'dpad')}${opt('input:tilt', 'Tilt', s.input === 'tilt')}${opt('input:keyboard', 'Keyboard', s.input === 'keyboard')}</div>
      ${s.input === 'tilt' ? '<div class="row" style="margin-top:6px"><button class="ghost" id="centre-tilt">Re-centre tilt</button></div>' : ''}
      <p>Layout</p><div class="row">${opt('hand:right', 'Right-handed', s.hand === 'right')}${opt('hand:left', 'Left-handed', s.hand === 'left')}</div>
      <p>Voice and sound</p><div class="row">${opt('mute:0', 'On', !s.muted)}${opt('mute:1', 'Off', s.muted)}</div>
      <div class="row end"><a href="${HUB_URL}"><button class="ghost">Back to ARA Games</button></a><button class="primary" id="x">Keep driving</button></div>`);
    c.querySelector<HTMLElement>('#x')!.onclick = () => this.close('pause');
    const centre = c.querySelector<HTMLElement>('#centre-tilt');
    if (centre) centre.onclick = () => (this.schemes.tilt as Tilt).recentre();
    for (const b of c.querySelectorAll<HTMLElement>('[data-v]')) b.onclick = async () => {
      const [k, v] = b.dataset.v!.split(':');
      if (k === 'input') await this.applyScheme(v as SchemeId);
      if (k === 'hand') { s.hand = v as DriveSave['hand']; document.body.dataset.hand = v; }
      if (k === 'mute') { s.muted = v === '1'; this.voice.muted = s.muted; this.sound.muted = s.muted; }
      this.store();
      this.openPause();
    };
  }

  // ---- garage and shop ----
  openGarage() {
    this.renderGarage();
    document.body.classList.add('in-garage');
    const side = this.save.hand === 'left' ? -1 : 1;
    this.view.setGarage(true, side * ($('garage').querySelector('.card') as HTMLElement).offsetWidth);
  }

  private renderGarage() {
    const tabs = TABS.map(([id, label]) => `<button class="ghost ${this.tab === id ? 'on' : ''}" data-tab="${id}">${label}</button>`).join('');
    const body = this.tab === 'cars' ? this.carCards() : this.itemCards(this.tab);
    const c = this.sheet('garage', `<div class="row" style="justify-content:space-between"><h2>Garage</h2><div class="chip" style="background:#eef1f7">${this.wallet.points().toLocaleString('en-GB')} Points</div></div><div class="tabs">${tabs}</div><div class="items">${body}</div><div class="row end"><button class="primary" id="x">Back to the road</button></div>`);
    c.querySelector<HTMLElement>('#x')!.onclick = () => { this.view.setGarage(false); document.body.classList.remove('in-garage'); this.close('garage'); this.game.refreshOffers(); };
    for (const b of c.querySelectorAll<HTMLElement>('[data-tab]')) b.onclick = () => { this.tab = b.dataset.tab as Tab; this.renderGarage(); };
    for (const b of c.querySelectorAll<HTMLElement>('[data-car]')) b.onclick = () => this.pickCar(b.dataset.car!);
    for (const b of c.querySelectorAll<HTMLElement>('[data-item]')) b.onclick = () => this.pickItem(b.dataset.item!);
  }

  private carCards() {
    return CARS.map((car) => {
      const owned = car.price === 0 || this.wallet.owns(car.id);
      return `<button class="item ${this.save.car === car.id ? 'on' : ''}" data-car="${car.id}">${car.name}<small>${car.perk}</small><small>${car.tank} L, ${car.burn} L/km, ${car.topKmh} km/h</small><small>${this.save.car === car.id ? 'Driving' : owned ? 'Tap to drive' : `${car.price.toLocaleString('en-GB')} Points`}</small></button>`;
    }).join('');
  }

  private itemCards(kind: CatalogueKind) {
    return this.catalogue.filter((c) => c.kind === kind).map((c) => {
      const on = this.equipped(c);
      const owned = this.wallet.owns(c.id);
      return `<button class="item ${on ? 'on' : ''}" data-item="${c.id}">${c.colors.map((h) => `<i style="background:${h}"></i>`).join('')} ${esc(c.name)}<small>${TIER_LABEL[c.tier]} ${c.style.replace('_', ' ')}${c.shape ? ` ${c.shape}` : ''}</small><small>${on ? 'Equipped, tap to remove' : owned ? 'Tap to equip' : `${c.price} Points`}</small></button>`;
    }).join('') || '<p>Nothing here yet.</p>';
  }

  private slot(c: CatalogueItem): { on: Design | Driver; key: string } {
    if (c.kind === 'outfit') return { on: this.save.driver, key: 'outfit' };
    if (c.kind === 'accessory') return { on: this.save.driver, key: c.style };
    this.save.designs[this.save.car] ??= {};
    return { on: this.save.designs[this.save.car], key: c.kind };
  }

  private equipped(c: CatalogueItem) {
    const { on, key } = this.slot(c);
    return (on as Record<string, string | undefined>)[key] === c.id;
  }

  private pickItem(id: string) {
    const c = this.find(id)!;
    if (!this.wallet.owns(id)) {
      if (!this.wallet.spend(c.price)) return this.toast(`You need ${c.price - this.wallet.points()} more Points`);
      this.wallet.grant(id);
      this.refreshPoints();
    }
    const { on, key } = this.slot(c), slots = on as Record<string, string | undefined>;
    slots[key] = slots[key] === id ? undefined : id;
    this.view.setCar(this.design(), this.save.driver);
    this.store();
    this.renderGarage();
  }

  private pickCar(id: string) {
    const car = carById(id);
    if (car.price > 0 && !this.wallet.owns(id)) {
      if (!this.wallet.spend(car.price)) return this.toast(`You need ${car.price - this.wallet.points()} more Points`);
      this.wallet.grant(id);
      this.refreshPoints();
    }
    this.save.fuel[this.save.car] = this.game.player.fuel;
    this.save.car = id;
    this.game.setCar(id, this.save.fuel[id]);
    this.view.setCar(this.design(), this.save.driver);
    this.store();
    this.renderGarage();
  }
}
