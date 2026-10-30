// Traffic lights on a two-stage plan, one stage for each road through the junction. Timings are the UK's: amber 3 s and
// red-and-amber 2 s are set in law (TSRGD 2016 Schedule 14), which together make the standard 5 s intergreen (DfT TAL 1/06).
// A full stage must run at least 7 s, and a cycle at most 90-120 s (traffic-signal-design.com and a TfL timing
// specification; the "typical" green below is an example inside those limits, not a published figure).
import type { Town } from './town.ts';

export const AMBER_S = 3, RED_AMBER_S = 2, GREEN_S = 24, MIN_GREEN_S = 7, MAX_CYCLE_S = 90;
const STAGE_S = GREEN_S + AMBER_S + RED_AMBER_S;
export const CYCLE_S = STAGE_S * 2;

export type Aspect = 'green' | 'amber' | 'red' | 'redAmber';

/** What one stage shows at this moment, from the plan's start. */
export function aspectAt(t: number, stage: 0 | 1): Aspect {
  const s = (((t + (stage ? STAGE_S : 0)) % CYCLE_S) + CYCLE_S) % CYCLE_S;
  if (s < GREEN_S) return 'green';
  if (s < GREEN_S + AMBER_S) return 'amber';
  return s < CYCLE_S - RED_AMBER_S ? 'red' : 'redAmber';
}

/** Which stage a road belongs to at a junction: running more east-west, or more north-south. */
export function stageOf(town: Town, edge: number): 0 | 1 {
  const e = town.edges[edge], a = town.nodes[e.a], b = town.nodes[e.b];
  return Math.abs(b.x - a.x) > Math.abs(b.z - a.z) ? 0 : 1;
}

/** What a driver on this road sees at this junction, or null where there are no signals. */
export function signalFor(town: Town, node: number, edge: number, time: number): Aspect | null {
  const offset = town.signals.get(node);
  return offset === undefined ? null : aspectAt(time + offset * CYCLE_S, stageOf(town, edge));
}
