// Headless playtest review: run sessions, write a plain digest of each, and have the local model flag what looks
// wrong. Findings are leads: replay each one with `node tools/review.ts --replay <session>` before acting on it.
//   node --env-file=.env.llm tools/review.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Place, QuestText } from '../schemas/content.ts';
import { CASUAL, drive, SKILLED } from '../src/sim/autopilot.ts';
import { CARS } from '../src/sim/economy.ts';
import { Game, type GameEvent } from '../src/sim/game.ts';
import { Town } from '../src/sim/town.ts';
import { chat, parseJson } from './llm.ts';

const read = <T,>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
const content = { places: read<Place[]>('src/data/places.json'), quests: read<QuestText[]>('src/data/quests.json') };
const town = new Town();
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function digest(session: number): string {
  const car = CARS[session % CARS.length];
  const style = session % 2 ? SKILLED : CASUAL;
  let points = 300;
  const wallet = { points: () => points, spend(n: number) { if (n > points) return false; points -= n; return true; }, earn(n: number) { points += n; } };
  const g = new Game(content, wallet, { carId: car.id, seed: session + 100, town });
  const lines: string[] = [`session ${session}: ${car.name}, ${style === CASUAL ? 'casual' : 'skilled'} driver, 300 Points, full tank`];
  const say = (s: string) => lines.push(`${clock(g.time)} ${s}`);
  let bumps = 0, stuck = 0;
  g.on((e: GameEvent) => {
    if (e.type === 'questStarted') say(`took ${e.offer.type} "${e.offer.title}": ${e.offer.text} ${e.offer.routeKm.toFixed(2)} km, drive to start ${e.offer.approachKm.toFixed(2)} km, pay ${e.offer.basePay}-${e.offer.maxPay}, quote ${Math.ceil(e.offer.litres)} L, fuel ${Math.round(g.player.fuel)} L`);
    if (e.type === 'questPhase') say(e.label);
    if (e.type === 'questDone') say(`DONE ${e.grade}, paid ${e.pay}, balance ${points}, fuel ${Math.round(g.player.fuel)} L`);
    if (e.type === 'questFailed') say(`FAILED: ${e.reason}`);
    if (e.type === 'fuelLow') say(`fuel warning ${e.level}, ${Math.round(g.player.fuel)} L`);
    if (e.type === 'tankEmpty') say('tank empty');
    if (e.type === 'recalculating') say(`route recalculated at ${Math.round(g.player.x)},${Math.round(g.player.z)}`);
    if (e.type === 'bump') bumps++;
    if (e.type === 'driveState' && e.state === 'Stranded') say('stranded');
  });
  for (let s = 0; s < 10 * 3600; s++) {
    // Plays as the job list advises: take a job the tank can cover, otherwise go and refuel first.
    if (!g.quest && !g.waypoint) {
      const fits = g.offers.find((o) => o.litres <= g.player.fuel);
      if (fits) g.accept(fits.id);
      else if (points > 0 && !g.atStation) { g.routeToStation(); say(`no job fits ${Math.round(g.player.fuel)} L, heading to a station`); }
      else if (points <= 0 && g.offers.length) g.accept(g.offers[0].id);
    }
    if (g.player.state === 'Stranded') { g.acceptTow(); say('towed home'); }
    if (g.canRefuel && !g.quest && g.player.fuel < g.player.car.tank * 0.5 && points > 0) {
      g.beginRefuel();
      const got = g.buyFuel(1000);
      g.endRefuel();
      g.setWaypoint(null);
      say(`refuelled ${Math.round(got)} L, balance ${points}`);
    }
    g.step(drive(g, style));
    stuck = g.player.speed === 0 && g.player.state !== 'Parked' ? stuck + 1 : Math.abs(g.player.speed) < 0.5 ? stuck + 1 : 0;
    if (stuck === 600) say(`not moving for 10 s at ${Math.round(g.player.x)},${Math.round(g.player.z)}, state ${g.player.state}`);
  }
  lines.push(`end: ${points} Points, ${Math.round(g.fuel.burnt)} L burnt, ${bumps} wall hits`);
  return lines.join('\n');
}

const PRIMER = `You review playtest logs from ARA Driving, a driving game with free roam, quests and fuel. A scripted driver played each 10-minute session.
Rules: a delivery or passenger job pays by distance and care, a time trial pays by time and can pay nothing. Fuel costs 1 Point a litre. A session should finish about 4 to 6 quests. Running out of fuel means a free tow home, which ends the job. A job's fuel quote is what hard full-throttle driving burns, so using nearly all of it is normal. Refuel costs round part litres up and the log rounds litres, so 1 Point of difference is normal. A job can finish on an empty tank if the car coasts in; only a tow ends a job. Jobs still running when the session ends at 10:00 are normal. A scripted driver repeating the same action is normal; it does not get bored.
Flag only things that look like real problems: a quest that cannot be finished, long stretches of nothing, a car stuck, odd pay, wrong fuel maths, a job text that does not fit its type.
Answer with ONLY a JSON array, empty if nothing is wrong: [{"session":3,"time":"4:12","problem":"one sentence","evidence":"the exact log line"}]`;

if (process.argv[2] === '--replay') {
  console.log(digest(Number(process.argv[3])));
} else {
  mkdirSync('.qwen-runs', { recursive: true });
  const findings: unknown[] = [];
  for (let s = 0; s < 40; s += 4) {
    const logs = [s, s + 1, s + 2, s + 3].map(digest);
    const reply = await chat([{ role: 'system', content: PRIMER }, { role: 'user', content: logs.join('\n\n') }], { temperature: 0.2 });
    const list = (parseJson(reply) ?? []) as { session?: number; problem?: string; evidence?: string }[];
    const good = list.filter((f) => typeof f.session === 'number' && typeof f.problem === 'string' && logs.some((l) => l.includes(String(f.evidence ?? '').slice(0, 30))));
    findings.push(...good);
    console.log(`sessions ${s}-${s + 3}: ${good.length} of ${list.length} findings cite the log`);
    writeFileSync('.qwen-runs/review.json', JSON.stringify(findings, null, 2));
  }
  console.log(JSON.stringify(findings, null, 1));
}
