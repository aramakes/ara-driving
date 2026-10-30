import { describe, expect, it } from 'vitest';
import { catalogueErrors, placeErrors, questTextErrors, uniqueIds, voiceErrors, type CatalogueItem, type QuestText } from './content.ts';

describe('content validators', () => {
  it('accepts a good entry of each kind', () => {
    expect(placeErrors({ id: 'corner_bakery', name: 'Corner Bakery', kind: 'shop' })).toEqual([]);
    expect(questTextErrors({ id: 'q', type: 'delivery', title: 'Fresh bread', text: 'Rush this loaf to {dropoff}.' })).toEqual([]);
    expect(catalogueErrors({ id: 'red', kind: 'paint', style: 'solid', tier: 'common', name: 'Tomato', price: 50, colors: ['#dd2211'] })).toEqual([]);
    expect(voiceErrors({ key: 'left_ahead', text: 'Turn left ahead' })).toEqual([]);
  });
  it('rejects prices and bad slots in quest text', () => {
    const q: QuestText = { id: 'q', type: 'delivery', title: 'T', text: 'Earn 50 points at {dropoff}.' };
    expect(questTextErrors(q).join()).toContain('no numbers');
    expect(questTextErrors({ ...q, text: 'Go to {town}.' }).join()).toContain('{dropoff}');
    expect(questTextErrors({ ...q, text: `${'long '.repeat(10)}{dropoff}.` }).join()).toContain('limit is 60');
  });
  it('holds catalogue prices to the tier', () => {
    const c: CatalogueItem = { id: 'x', kind: 'pattern', style: 'flames', tier: 'epic', name: 'Hot', price: 399, colors: ['#111111', '#ff0000'] };
    expect(catalogueErrors(c).join()).toContain('price must be 400');
    expect(catalogueErrors({ ...c, price: 400, tier: 'rare' }).join()).toContain('tier epic');
    expect(catalogueErrors({ ...c, price: 400, colors: ['#111111'] }).join()).toContain('colors');
    expect(catalogueErrors({ ...c, style: 'spots' }).join()).toContain('not allowed');
    expect(catalogueErrors({ ...c, kind: 'decal', style: 'small', tier: 'common', price: 50, colors: ['#111111'] }).join()).toContain('shape');
  });
  it('holds voice lines to their meaning and length', () => {
    expect(voiceErrors({ key: 'left_now', text: 'Turn right now' }).join()).toContain('must say');
    expect(voiceErrors({ key: 'reached', text: 'You have now reached your destination safely' }).join()).toContain('1-6 words');
  });
  it('finds duplicate ids', () => expect(uniqueIds([{ id: 'a' }, { id: 'a' }])).toEqual(['a: used twice']));
});
