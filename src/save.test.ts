import { describe, expect, it } from 'vitest';
import { emptySave, saveErrors } from './save.ts';

describe('the save', () => {
  it('starts valid, with the frame-rate readout off', () => {
    const s = emptySave(false);
    expect(saveErrors(s)).toEqual([]);
    expect(s.perf).toBe(false);
  });

  it('gives a save from before the readout setting the default, as main.ts merges it', () => {
    const { perf: _, ...old } = emptySave(true);
    const merged = { ...emptySave(true), ...old };
    expect(merged.perf).toBe(false);
    expect(saveErrors(merged)).toEqual([]);
  });

  it('refuses a readout setting that is not true or false', () => {
    expect(saveErrors({ ...emptySave(false), perf: 'yes' as unknown as boolean })).toContain('perf must be true or false');
  });
});
