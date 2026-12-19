// Test the driving test licence recording in the shared profile.
// Pragmatic tests for the profile round-trip, DOM-free.

import { beforeEach, describe, it, expect } from 'vitest';
import { putPlayer } from '../../kit/profile.ts';
import { emptyPlayer } from '../../schemas/profile.ts';
import { recordLicence, hasLicence, licenceUnlockId } from './drivingtestprofile.ts';
import type { TestResult } from './drivingtest.ts';

describe('driving test licence profile', () => {
  beforeEach(async () => {
    await putPlayer(emptyPlayer());
  });
  it('exports the licence unlock id', () => {
    expect(licenceUnlockId()).toBe('driving_test');
  });
  
  it('returns false when no licence is recorded', async () => {
    // In a test environment, the profile should start empty
    const has = await hasLicence();
    expect(has).toBe(false);
  });
  
  it('records a passed test and unlocks the licence', async () => {
    const result: TestResult = {
      passed: true,
      score: 95,
      stars: 3,
      items: [],
      date: '2026-12-15',
    };
    
    await recordLicence(result);
    const has = await hasLicence();
    expect(has).toBe(true);
  });
  
  it('does not record a failed test', async () => {
    const result: TestResult = {
      passed: false,
      score: 50,
      stars: 0,
      items: [],
      date: '2026-12-16',
    };
    
    await recordLicence(result);
    const has = await hasLicence();
    expect(has).toBe(false);
  });

  it('preserves an existing licence when a later test fails', async () => {
    await recordLicence({
      passed: true,
      score: 85,
      stars: 2,
      items: [],
      date: '2026-12-15',
    });
    await recordLicence({
      passed: false,
      score: 50,
      stars: 0,
      items: [],
      date: '2026-12-16',
    });

    expect(await hasLicence()).toBe(true);
  });

  it('is idempotent when recording multiple passes', async () => {
    const pass: TestResult = {
      passed: true,
      score: 90,
      stars: 2,
      items: [],
      date: '2026-12-15',
    };
    await recordLicence(pass);
    await recordLicence({ ...pass, score: 98, stars: 3 });

    expect(await hasLicence()).toBe(true);
  });
});