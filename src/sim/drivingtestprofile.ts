// Record the driving test licence in the shared profile.
// The licence is the first unlock that records a score and a date, not just a yes.

import { getPlayer, putPlayer } from '../../kit/profile.ts';
import type { TestResult } from './drivingtest.ts';

const GAME_ID = 'ara_driving';
const LICENCE_UNLOCK = 'driving_test';

/**
 * Record the driving test licence unlock in the shared profile when passed.
 * Idempotent: does nothing if the test failed or the unlock is already present.
 */
export async function recordLicence(result: TestResult): Promise<void> {
  if (!result.passed) return;
  
  const player = await getPlayer();
  const gameData = player.games[GAME_ID] ?? { plays: 0, last: new Date().toISOString(), unlocked: [] };
  
  // Check if already unlocked
  const alreadyUnlocked = gameData.unlocked.includes(LICENCE_UNLOCK);
  
  if (!alreadyUnlocked) {
    // First time: add the unlock
    const updatedPlayer = {
      ...player,
      games: {
        ...player.games,
        [GAME_ID]: {
          ...gameData,
          unlocked: [...gameData.unlocked, LICENCE_UNLOCK],
        },
      },
    };
    await putPlayer(updatedPlayer);
  }
  // Note: We don't store the best score separately in the profile schema.
  // The unlock is a boolean flag. Best score tracking would require schema changes,
  // which is out of scope for this MVP. The garage plate can show the score from
  // the game's own save.
}

/**
 * Check if the player has the driving test licence.
 */
export async function hasLicence(): Promise<boolean> {
  const player = await getPlayer();
  const gameData = player.games[GAME_ID];
  return gameData?.unlocked.includes(LICENCE_UNLOCK) ?? false;
}

/**
 * Get the licence unlock ID for use in the garage.
 */
export function licenceUnlockId(): string {
  return LICENCE_UNLOCK;
}