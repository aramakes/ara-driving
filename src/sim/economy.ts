// Every number the design document fixes: quest pay, fuel, cars. Tests and the sim read these, so the
// document's tables have one home in code.
import type { QuestType } from '../../schemas/content.ts';

export const FUEL_PRICE = 1; // Points per litre
export const IDLE_L_PER_MIN = 0.5;
export const HOME_TOPUP_PCT = 0.25;
export const WARN_LOW_PCT = 0.25;
export const WARN_CRITICAL_PCT = 0.1;
export const TRIAL_KMH = 70; // the speed that sets a time trial's Gold time in the starter car
export const trialKmh = (car: Car) => TRIAL_KMH * Math.max(1, car.topKmh / 110); // Gold scales up, so a fast car still has to earn it

export const QUEST_PAY: Record<QuestType, { base: number; perKm: number }> = {
  delivery: { base: 20, perKm: 20 },
  passenger: { base: 25, perKm: 20 },
  trial: { base: 30, perKm: 25 },
};
export const CARGO_BONUS = 0.25;
export const TIP_BONUS = 0.3;
export const TRIAL_GRADES = [
  { name: 'Gold', within: 1, mult: 1.5 },
  { name: 'Silver', within: 1.25, mult: 1.2 },
  { name: 'Bronze', within: 1.5, mult: 1 },
] as const;

export const ROUTE_BANDS = [
  { min: 0.6, max: 1.2, weight: 5 },
  { min: 1.2, max: 2.5, weight: 4 },
  { min: 2.5, max: 4, weight: 1 },
] as const;

export type CarId = 'hatchback' | 'compact' | 'pickup' | 'taxi' | 'coupe' | 'supercar';
export type Car = {
  id: CarId; name: string; price: number;
  tank: number; burn: number; // litres, litres per km
  topKmh: number; accel: number; steer: number; // km/h, m/s^2 at rest, rad/s at full lock
  perk: string; perkMult: Partial<Record<QuestType, number>>;
  size: [number, number, number]; // length, height, width in metres
};

export const CARS: readonly Car[] = [
  { id: 'hatchback', name: 'Hatchback', price: 0, tank: 40, burn: 6, topKmh: 110, accel: 6.5, steer: 1.5, perk: 'Starter car', perkMult: {}, size: [3.8, 1.5, 1.8] },
  { id: 'compact', name: 'Compact', price: 500, tank: 36, burn: 4.5, topKmh: 110, accel: 6.5, steer: 1.6, perk: 'Lowest fuel bill', perkMult: {}, size: [3.5, 1.5, 1.7] },
  { id: 'pickup', name: 'Pickup', price: 1200, tank: 60, burn: 6, topKmh: 120, accel: 7, steer: 1.4, perk: 'Delivery pay +25%', perkMult: { delivery: 1.25 }, size: [4.8, 1.8, 1.95] },
  { id: 'taxi', name: 'Taxi', price: 1200, tank: 50, burn: 6, topKmh: 125, accel: 7, steer: 1.45, perk: 'Passenger pay +20%', perkMult: { passenger: 1.2 }, size: [4.4, 1.5, 1.85] },
  { id: 'coupe', name: 'Coupe', price: 3000, tank: 45, burn: 10, topKmh: 130, accel: 7.5, steer: 1.6, perk: 'Time trial pay +10%', perkMult: { trial: 1.1 }, size: [4.3, 1.3, 1.9] },
  { id: 'supercar', name: 'Supercar', price: 8000, tank: 55, burn: 11, topKmh: 165, accel: 9.5, steer: 1.7, perk: 'Fastest car', perkMult: {}, size: [4.5, 1.15, 2] },
];
export const carById = (id: string): Car => CARS.find((c) => c.id === id) ?? CARS[0];

export const payout = (type: QuestType, routeKm: number, grade: number, perk = 1): number =>
  Math.round((QUEST_PAY[type].base + QUEST_PAY[type].perKm * routeKm) * grade * perk);

// Point packs are priced in the design document and stay off until the game has a server to confirm payment.
export const POINT_PACKS_ENABLED = false;
