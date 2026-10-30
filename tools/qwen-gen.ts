// Content generator: ask the local model, validate, repair with the validator's errors, merge only what passes.
//   node --env-file=.env.llm tools/qwen-gen.ts places quests catalogue voice
//   ... quests --replace a,b   redoes shipped ids on purpose; nothing is silently overwritten.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chat, parseJson } from './llm.ts';
import { catalogueErrors, placeErrors, questTextErrors, STYLES, TIER_PRICE, VOICE_KEYS, voiceErrors, type CatalogueKind } from '../schemas/content.ts';

type Entry = Record<string, unknown>;
type Batch = { ask: string; fits?: (e: Entry, i: number) => string[] };
type Kind = { file: string; prompt: string; errors: (e: never) => string[]; key: string; batches: () => Batch[] };

const slot = (kind: CatalogueKind, style: string, count: number, shapes: string[] = []) =>
  Array.from({ length: count }, (_, i) => ({
    kind, style, tier: STYLES[kind][style].tier, price: TIER_PRICE[STYLES[kind][style].tier], colors: STYLES[kind][style].colors, shape: shapes[i] as string | undefined,
  }));

const slotBatch = (slots: ReturnType<typeof slot>): Batch => ({
  ask: `Slots:\n${slots.map((s, i) => `${i + 1}. kind ${s.kind}, style ${s.style}, tier ${s.tier}, price ${s.price}, ${s.colors} colour(s)${s.shape ? `, shape ${s.shape}` : ''}`).join('\n')}`,
  fits: (e, i) => {
    const s = slots[i];
    if (!s) return ['more entries than slots'];
    return e.kind === s.kind && e.style === s.style && s.shape === e.shape ? [] : [`entry ${i + 1} must match slot ${i + 1}: kind ${s.kind}, style ${s.style}${s.shape ? `, shape ${s.shape}` : ''}`];
  },
});

const KINDS: Record<string, Kind> = {
  places: {
    file: 'src/data/places.json', prompt: 'prompts/places.txt', errors: placeErrors as Kind['errors'], key: 'id',
    batches: () => [
      { ask: 'Write 30 places: 6 shop, 4 cafe, 3 school, 3 park, 3 market, 3 office, 2 clinic, 2 library, 4 depot.' },
      { ask: 'Write 24 places: 12 house (named homes or streets of homes), 4 shop, 4 cafe, 2 park, 2 market. Avoid the most obvious names.' },
    ],
  },
  quests: {
    file: 'src/data/quests.json', prompt: 'prompts/quests.txt', errors: questTextErrors as Kind['errors'], key: 'id',
    batches: () => [{ ask: 'Write 14 job cards with type delivery.' }, { ask: 'Write 14 job cards with type passenger.' }, { ask: 'Write 12 job cards with type trial.' }],
  },
  catalogue: {
    file: 'src/data/catalogue.json', prompt: 'prompts/catalogue.txt', errors: catalogueErrors as Kind['errors'], key: 'id',
    batches: () => [
      slotBatch([...slot('paint', 'solid', 8), ...slot('paint', 'metallic', 3), ...slot('pattern', 'two_tone', 4)]),
      slotBatch([...slot('pattern', 'stripes', 2), ...slot('pattern', 'flames', 2), ...slot('pattern', 'checker', 2), ...slot('pattern', 'waves', 2), ...slot('decal', 'small', 4, ['star', 'heart', 'paw', 'number']), ...slot('decal', 'large', 4, ['bolt', 'crown', 'star', 'paw'])]),
      slotBatch([...slot('body', 'spoiler', 2), ...slot('body', 'sport_kit', 2), ...slot('body', 'signature', 2), ...slot('accessory', 'cap', 3), ...slot('accessory', 'gloves', 2), ...slot('accessory', 'sunglasses', 3), ...slot('outfit', 'jacket', 4), ...slot('outfit', 'themed', 3), ...slot('outfit', 'costume', 3)]),
    ],
  },
  voice: {
    file: 'src/data/voice.json', prompt: 'prompts/voice.txt', errors: voiceErrors as Kind['errors'], key: 'key',
    batches: () => [{ ask: `Write one line for each key: ${VOICE_KEYS.join(', ')}.` }],
  },
};

const args = process.argv.slice(2);
const rep = args.indexOf('--replace');
const replace = new Set(rep >= 0 ? args[rep + 1].split(',') : []);
const kinds = args.filter((a, i) => !a.startsWith('--') && (rep < 0 || i !== rep + 1));
mkdirSync('.qwen-runs', { recursive: true });

for (const name of kinds) {
  const k = KINDS[name];
  const shipped = (existsSync(k.file) ? JSON.parse(readFileSync(k.file, 'utf8')) : []) as Entry[];
  const out = new Map(shipped.map((e) => [String(e[k.key]), e]));
  const log: unknown[] = [];
  for (const batch of k.batches()) {
    let msgs: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: readFileSync(k.prompt, 'utf8') },
      { role: 'user', content: batch.ask },
    ];
    for (let tryNo = 1; tryNo <= 3; tryNo++) {
      const raw = await chat(msgs, { temperature: 0.8 });
      const list = (parseJson(raw) ?? []) as Entry[];
      const taken = new Set<string>(), errs: string[] = [], good: Entry[] = [];
      list.forEach((e, i) => {
        const id = String(e?.[k.key]);
        const es = [...k.errors(e as never), ...(batch.fits?.(e, i) ?? [])];
        if (taken.has(id) || (out.has(id) && !replace.has(id))) es.push(`${id}: id already used, choose another`);
        if (es.length) errs.push(...es); else { good.push(e); taken.add(id); }
      });
      if (!list.length) errs.push('no JSON array in the reply');
      log.push({ batch: batch.ask, tryNo, raw, errs });
      console.log(`${name} try ${tryNo}: ${good.length}/${list.length} pass${errs.length ? `; ${errs.slice(0, 3).join(' | ')}` : ''}`);
      if (!errs.length || tryNo === 3) {
        for (const e of good) out.set(String(e[k.key]), e);
        if (errs.length) console.error(`${name}: merged only the ${good.length} that passed`);
        break;
      }
      msgs = [...msgs, { role: 'assistant', content: raw }, { role: 'user', content: `Fix these and answer the whole JSON array again:\n${errs.join('\n')}` }];
    }
    writeFileSync(k.file, `${JSON.stringify([...out.values()], null, 2)}\n`);
  }
  writeFileSync(`.qwen-runs/${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, JSON.stringify(log, null, 2));
  console.log(`${name}: ${out.size} entries in ${k.file}`);
}
