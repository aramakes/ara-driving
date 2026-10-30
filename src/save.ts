// This game's own save, beside the shared profile: what only ARA Driving cares about.
import type { SchemeId } from './input/schemes.ts';
import { CARS } from './sim/economy.ts';

export const GAME_ID = 'ara_driving';
export const SAVE_KEY = 'ara_driving';

export type Design = { paint?: string; pattern?: string; decal?: string; body?: string };
export type Driver = { outfit?: string; cap?: string; gloves?: string; sunglasses?: string };
export type Hand = 'right' | 'left';

export type DriveSave = {
  v: 1;
  car: string;
  fuel: Record<string, number>; // litres left per car
  designs: Record<string, Design>;
  driver: Driver;
  input: SchemeId;
  hand: Hand;
  camera: number;
  muted: boolean;
};

export const emptySave = (touch: boolean): DriveSave => ({
  v: 1, car: 'hatchback', fuel: {}, designs: {}, driver: {}, input: touch ? 'joystick' : 'keyboard', hand: 'right', camera: 0, muted: false,
});

export function saveErrors(s: DriveSave): string[] {
  if (!s || typeof s !== 'object') return ['save is not an object'];
  const out: string[] = [];
  if (s.v !== 1) out.push('v must be 1');
  if (!CARS.some((c) => c.id === s.car)) out.push(`car "${s.car}" does not exist`);
  if (!s.fuel || Object.values(s.fuel).some((f) => typeof f !== 'number' || !(f >= 0))) out.push('fuel must be litres >= 0');
  if (!s.designs || typeof s.designs !== 'object') out.push('designs must be an object');
  if (!s.driver || typeof s.driver !== 'object') out.push('driver must be an object');
  if (!['dpad', 'joystick', 'tilt', 'keyboard'].includes(s.input)) out.push('input is not a scheme');
  if (s.hand !== 'left' && s.hand !== 'right') out.push('hand must be left or right');
  if (!Number.isInteger(s.camera) || s.camera < 0 || s.camera > 3) out.push('camera must be 0-3');
  return out;
}
