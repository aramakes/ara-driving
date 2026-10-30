// Shipped content stays valid: the same rules the generator enforced.
import { describe, expect, it } from 'vitest';
import { catalogueErrors, placeErrors, questTextErrors, uniqueIds, VOICE_KEYS, voiceErrors, type CatalogueItem, type Place, type QuestText, type VoiceLine } from '../../schemas/content.ts';
import catalogue from './catalogue.json';
import places from './places.json';
import quests from './quests.json';
import voice from './voice.json';

describe('shipped content', () => {
  it('places', () => {
    expect((places as Place[]).flatMap(placeErrors)).toEqual([]);
    expect(uniqueIds(places)).toEqual([]);
  });
  it('quest text covers each type', () => {
    expect((quests as QuestText[]).flatMap(questTextErrors)).toEqual([]);
    expect(uniqueIds(quests)).toEqual([]);
    for (const t of ['delivery', 'passenger', 'trial']) expect(quests.filter((q) => q.type === t).length).toBeGreaterThan(8);
  });
  it('catalogue', () => {
    expect((catalogue as CatalogueItem[]).flatMap(catalogueErrors)).toEqual([]);
    expect(uniqueIds(catalogue)).toEqual([]);
  });
  it('voice has every key', () => {
    expect((voice as VoiceLine[]).flatMap(voiceErrors)).toEqual([]);
    expect(voice.map((v) => v.key).sort()).toEqual([...VOICE_KEYS].sort());
  });
});
