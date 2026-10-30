// Validators for everything the local model writes. errors(x) is empty when an entry is usable, and
// src/data/content.test.ts holds the shipped files to these same rules.
export type Tier = 'common' | 'rare' | 'epic' | 'legendary';
export const TIER_PRICE: Record<Tier, number> = { common: 50, rare: 150, epic: 400, legendary: 1000 };

export const PLACE_KINDS = ['shop', 'cafe', 'school', 'park', 'market', 'office', 'clinic', 'library', 'house', 'depot'] as const;
export type Place = { id: string; name: string; kind: (typeof PLACE_KINDS)[number] };

export const QUEST_TYPES = ['delivery', 'passenger', 'trial'] as const;
export type QuestType = (typeof QUEST_TYPES)[number];
export type QuestText = { id: string; type: QuestType; title: string; text: string };

export type CatalogueKind = 'paint' | 'pattern' | 'decal' | 'body' | 'outfit' | 'accessory';
export type CatalogueItem = { id: string; kind: CatalogueKind; style: string; tier: Tier; name: string; price: number; colors: string[]; shape?: string };

// style -> the tier the design document gives it and how many colours it reads.
export const STYLES: Record<CatalogueKind, Record<string, { tier: Tier; colors: number }>> = {
  paint: { solid: { tier: 'common', colors: 1 }, metallic: { tier: 'legendary', colors: 1 } },
  pattern: {
    two_tone: { tier: 'rare', colors: 2 }, stripes: { tier: 'epic', colors: 2 }, flames: { tier: 'epic', colors: 2 },
    checker: { tier: 'epic', colors: 2 }, waves: { tier: 'epic', colors: 2 },
  },
  decal: { small: { tier: 'common', colors: 1 }, large: { tier: 'rare', colors: 1 } },
  body: { spoiler: { tier: 'epic', colors: 1 }, sport_kit: { tier: 'epic', colors: 1 }, signature: { tier: 'legendary', colors: 2 } },
  outfit: { jacket: { tier: 'rare', colors: 2 }, themed: { tier: 'epic', colors: 2 }, costume: { tier: 'legendary', colors: 2 } },
  accessory: { cap: { tier: 'common', colors: 1 }, gloves: { tier: 'common', colors: 1 }, sunglasses: { tier: 'rare', colors: 1 } },
};
export const DECAL_SHAPES = ['star', 'bolt', 'heart', 'paw', 'crown', 'number'] as const;

export const VOICE_KEYS = ['left_ahead', 'left_now', 'right_ahead', 'right_now', 'uturn_ahead', 'uturn_now', 'reached', 'recalculating', 'fuel_low', 'fuel_critical'] as const;
export type VoiceKey = (typeof VOICE_KEYS)[number];
export type VoiceLine = { key: VoiceKey; text: string };
const VOICE_WORD: Record<VoiceKey, RegExp> = {
  left_ahead: /\bleft\b/i, left_now: /\bleft\b/i, right_ahead: /\bright\b/i, right_now: /\bright\b/i,
  uturn_ahead: /\bu-turn\b/i, uturn_now: /\bu-turn\b/i, reached: /\b(reached|arrived)\b/i,
  recalculating: /\b(recalculating|new route|rerouting)\b/i, fuel_low: /\b(fuel|petrol)\b/i, fuel_critical: /\b(fuel|petrol)\b/i,
};

const ID = /^[a-z][a-z0-9_]*$/;
const HEX = /^#[0-9a-f]{6}$/;
const EMOJI = /\p{Extended_Pictographic}/u;
const PRICEY = /\d|£|\$|€|\bpoints?\b|\bcoins?\b|\bpay\b/i;
const PLAIN_NAME = /^[A-Za-z][A-Za-z' &-]*$/;
export const PLACE_NAME_MAX = 18; // longest name that fits a map label and a {dropoff} in quest text

const text = (v: unknown): v is string => typeof v === 'string' && v.trim() === v && v.length > 0;

export function placeErrors(p: Place): string[] {
  if (!p || typeof p !== 'object') return ['place is not an object'];
  const out: string[] = [];
  if (!ID.test(p.id ?? '')) out.push(`id "${p.id}": snake_case`);
  if (!text(p.name) || p.name.length > PLACE_NAME_MAX || !PLAIN_NAME.test(p.name)) out.push(`${p.id}: name must be 1-${PLACE_NAME_MAX} characters, letters and spaces only`);
  if (!PLACE_KINDS.includes(p.kind)) out.push(`${p.id}: kind must be one of ${PLACE_KINDS.join(', ')}`);
  return out;
}

export function questTextErrors(q: QuestText): string[] {
  if (!q || typeof q !== 'object') return ['quest text is not an object'];
  const out: string[] = [];
  if (!ID.test(q.id ?? '')) out.push(`id "${q.id}": snake_case`);
  if (!QUEST_TYPES.includes(q.type)) out.push(`${q.id}: type must be one of ${QUEST_TYPES.join(', ')}`);
  if (!text(q.title) || q.title.length > 24) out.push(`${q.id}: title must be 1-24 characters`);
  if (!text(q.text)) return [...out, `${q.id}: text is missing`];
  const slots = q.text.match(/\{[^}]*\}/g) ?? [];
  if (slots.length !== 1 || slots[0] !== '{dropoff}') out.push(`${q.id}: text must use {dropoff} exactly once and no other {slot}`);
  const shown = q.text.replace('{dropoff}', 'x'.repeat(PLACE_NAME_MAX));
  if (shown.length > 60) out.push(`${q.id}: text is ${shown.length} characters once {dropoff} counts as ${PLACE_NAME_MAX}; the limit is 60`);
  if (PRICEY.test(q.text) || PRICEY.test(q.title)) out.push(`${q.id}: no numbers, prices or the words points, coins or pay`);
  if (EMOJI.test(q.text + q.title)) out.push(`${q.id}: no emoji`);
  if (!/[.!]$/.test(q.text)) out.push(`${q.id}: text must end in . or !`);
  return out;
}

export function catalogueErrors(c: CatalogueItem): string[] {
  if (!c || typeof c !== 'object') return ['item is not an object'];
  const out: string[] = [];
  if (!ID.test(c.id ?? '')) out.push(`id "${c.id}": snake_case`);
  if (!text(c.name) || c.name.length > 20 || !PLAIN_NAME.test(c.name)) out.push(`${c.id}: name must be 1-20 characters, letters and spaces only`);
  const rule = STYLES[c.kind]?.[c.style];
  if (!rule) return [...out, `${c.id}: style "${c.style}" is not allowed for kind "${c.kind}"`];
  if (c.tier !== rule.tier) out.push(`${c.id}: ${c.kind} ${c.style} must be tier ${rule.tier}`);
  if (c.price !== TIER_PRICE[rule.tier]) out.push(`${c.id}: price must be ${TIER_PRICE[rule.tier]} for tier ${rule.tier}`);
  if (!Array.isArray(c.colors) || c.colors.length !== rule.colors || c.colors.some((h) => !HEX.test(h))) out.push(`${c.id}: colors must be exactly ${rule.colors} lowercase #rrggbb value(s)`);
  if (c.kind === 'decal' ? !DECAL_SHAPES.includes(c.shape as (typeof DECAL_SHAPES)[number]) : c.shape !== undefined) out.push(`${c.id}: shape is required on decals (one of ${DECAL_SHAPES.join(', ')}) and banned elsewhere`);
  return out;
}

export function voiceErrors(v: VoiceLine): string[] {
  if (!v || typeof v !== 'object') return ['voice line is not an object'];
  const out: string[] = [];
  if (!VOICE_KEYS.includes(v.key)) return [`key "${v.key}" is not a phrase key`];
  if (!text(v.text) || v.text.split(/\s+/).length > 6) out.push(`${v.key}: text must be 1-6 words`);
  else if (!VOICE_WORD[v.key].test(v.text)) out.push(`${v.key}: must say ${VOICE_WORD[v.key].source}`);
  if (/\d/.test(v.text ?? '') || EMOJI.test(v.text ?? '')) out.push(`${v.key}: no digits or emoji, it is read aloud`);
  return out;
}

export function uniqueIds(items: { id?: string; key?: string }[]): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const i of items) { const k = i.id ?? i.key ?? ''; if (seen.has(k)) out.push(`${k}: used twice`); seen.add(k); }
  return out;
}
