// The town's traffic and parked cars, as outlines Qwen draws and this checks: real sizes, a closed body, a cabin that
// stands on it. Sizes follow typical road cars of 3.6-5.4 m; src/view/streetlife.ts extrudes them into low-poly models.
export type TownCar = {
  id: string;
  name: string;
  body: [number, number][]; // the side outline tail to nose, [z, y] in metres, forward is +z, as a closed loop along the sill
  cabin: { rear: number; front: number; rearTop: number; frontTop: number; base: number; top: number };
  half: number; // half the width, metres
  van?: boolean; // no glass behind the front doors
};

const num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function townCarErrors(c: unknown): string[] {
  if (!c || typeof c !== 'object') return ['entry is not an object'];
  const q = c as TownCar, out: string[] = [];
  if (!/^[a-z][a-z0-9_]*$/.test(q.id ?? '')) out.push(`id "${q.id}": must be snake_case`);
  if (typeof q.name !== 'string' || q.name.length < 3 || q.name.length > 24) out.push('name: 3-24 characters');
  if (!num(q.half) || q.half < 0.8 || q.half > 1.05) out.push(`half ${q.half}: half the width, 0.8-1.05 m`);
  const b = q.body;
  if (!Array.isArray(b) || b.length < 6 || b.length > 10 || !b.every((p) => Array.isArray(p) && num(p[0]) && num(p[1]))) return [...out, 'body: 6-10 [z,y] points'];
  const zs = b.map((p) => p[0]), ys = b.map((p) => p[1]), tail = Math.min(...zs), nose = Math.max(...zs), length = nose - tail;
  if (length < 3.6 || length > 5.4) out.push(`body is ${length.toFixed(2)} m long: real cars here are 3.6-5.4 m`);
  if (Math.abs(tail + nose) > 0.3) out.push('body must be centred: tail and nose about equally far from z 0');
  if (Math.abs(b[0][1] - 0.3) > 0.06 || Math.abs(b[b.length - 1][1] - 0.3) > 0.06) out.push('the first and last points are the sill: y about 0.3');
  if (b[0][0] !== tail || b[b.length - 1][0] !== nose) out.push('the outline runs from the tail to the nose');
  for (let i = 1; i < b.length; i++) if (b[i][0] < b[i - 1][0] - 1e-6) out.push(`body[${i}]: z must never run backwards`);
  const peak = Math.max(...ys);
  if (peak < 0.75 || peak > 1.25) out.push(`body top ${peak}: the waist is 0.75-1.25 m up`);
  const noseTop = Math.max(...b.filter((p) => p[0] > nose - 0.5).map((p) => p[1]));
  if (noseTop >= peak) out.push('the bonnet must fall toward the nose');
  const c2 = q.cabin;
  if (!c2 || typeof c2 !== 'object' || !['rear', 'front', 'rearTop', 'frontTop', 'base', 'top'].every((k) => num(c2[k as keyof typeof c2]))) return [...out, 'cabin needs rear, front, rearTop, frontTop, base and top'];
  if (c2.rear < tail - 1e-6 || c2.front > nose - 0.7) out.push('the cabin must sit on the body, with a bonnet ahead of it of at least 0.7 m');
  if (c2.front - c2.rear < 1.8) out.push('the cabin is too short to seat anyone');
  if (c2.rearTop < c2.rear - 1e-6 || c2.frontTop > c2.front) out.push('the roof must sit inside the cabin base: the glass leans in');
  if (c2.frontTop - c2.rearTop < 0.8) out.push('the roof is too short');
  if (c2.front - c2.frontTop < 0.3) out.push('the windscreen must lean back at least 0.3 m');
  if (Math.abs(c2.base - peak) > 0.03) out.push(`cabin.base ${c2.base} must meet the top of the body, ${peak}`);
  if (c2.top - c2.base < 0.38) out.push('the cabin needs at least 0.38 m of glass height');
  if (c2.top < 1.35 || c2.top > 2.2) out.push(`top ${c2.top}: road cars stand 1.35-2.2 m tall`);
  if (length / c2.top > 3.6) out.push('too long and low for an everyday town car');
  return out;
}

/** What makes each body what it is: the proportions that tell one from another at a glance. */
export function townCarKindErrors(kind: string, q: TownCar): string[] {
  const zs = q.body.map((p) => p[0]), tail = Math.min(...zs), nose = Math.max(...zs), length = nose - tail, bonnet = nose - q.cabin.front, c = q.cabin, out: string[] = [];
  const waist = Math.max(...q.body.map((p) => p[1]));
  if (kind === 'saloon') {
    if (c.rear - tail < 0.65) out.push('a saloon needs a separate boot: cabin.rear at least 0.65 m ahead of the tail');
    if (c.top > 1.55) out.push('a saloon is low: top at most 1.55');
    if (bonnet < 1) out.push('a saloon has a proper bonnet, at least 1 m');
  }
  if (kind === 'hatchback') {
    if (c.rear - tail > 0.25) out.push('a hatchback has no boot: cabin.rear within 0.25 m of the tail');
    if (c.rearTop - c.rear > 0.55) out.push('a hatchback has a steep back: rearTop within 0.55 m of rear');
    if (length > 4.4) out.push('a hatchback is at most 4.4 m long');
    if (bonnet > 1.25) out.push('a hatchback has a short bonnet: at most 1.25 m');
  }
  if (kind === 'estate') {
    if (c.rearTop - tail > 0.45) out.push('an estate keeps its roof right back: rearTop within 0.45 m of the tail');
    if (bonnet > 1.4) out.push('an estate has a family bonnet: at most 1.4 m');
    if (length < 4.4) out.push('an estate is long: at least 4.4 m');
  }
  if (kind === 'mpv') {
    if (bonnet > 1) out.push('an MPV has a very short bonnet: at most 1 m ahead of the cabin');
    if (c.top < 1.72) out.push('an MPV is tall: top at least 1.72');
    if (c.rearTop - tail > 0.4) out.push('an MPV has an upright back: rearTop within 0.4 m of the tail');
  }
  if (kind === 'city_car') {
    if (length > 3.75) out.push('a city car is at most 3.75 m long');
    if (bonnet > 0.95) out.push('a city car has a short bonnet: at most 0.95 m');
    if (c.top < 1.5) out.push('a city car stands upright: top at least 1.5');
  }
  if (kind === 'suv') {
    if (waist < 1.02) out.push('an SUV sits high: a waist of at least 1.02');
    if (c.top < 1.66) out.push('an SUV is tall: top at least 1.66');
    if (c.rearTop - tail > 0.5) out.push('an SUV has a boxy back: rearTop within 0.5 m of the tail');
    if (bonnet > 1.3) out.push('an SUV has a short, high bonnet: at most 1.3 m');
  }
  if (kind === 'panel_van') {
    if (!q.van) out.push('a panel van needs van: true');
    if (c.rear - tail > 0.02 || c.rearTop - tail > 0.08) out.push('a van is a box: rear and rearTop at the tail, so the back is a flat wall');
    if (c.top < 1.95) out.push('a van is tall: top at least 1.95');
    if (bonnet > 1.1) out.push('a van has a short nose: at most 1.1 m');
  }
  return out;
}
