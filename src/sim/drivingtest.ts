// The driving test: five items beside the police station, scored from telemetry the economy guard already tracks.
// Pure logic, no rendering, so tests and headless runs use the same rules the player gets.

import { makeRng, type Vec } from './town.ts';
import type { PlayerCar } from './car.ts';

export type TestItem = 'slalom' | 'hazard' | 'speed' | 'reverse' | 'crossing';

export type TestScore = {
  item: TestItem;
  passed: boolean;
  contacts: number;
  time: number;
  score: number;
};

export type TestResult = {
  passed: boolean;
  score: number;
  stars: number;
  items: TestScore[];
  date: string;
};

// Course layout: five stations in a closed lot beside the police station.
// Cones are on open tarmac; no new map, no new buildings.
export type CourseStation = {
  item: TestItem;
  at: Vec;
  heading: number;
  coneOffsets?: Vec[];
  bandMin?: number;
  bandMax?: number;
  bayAt?: Vec;
};

export type CourseLayout = {
  start: Vec;
  startHeading: number;
  stations: CourseStation[];
};

const hashDate = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

/**
 * Generate a course layout from a date string (YYYY-MM-DD).
 * Same date produces same layout; different dates produce different cone placements.
 */
export function generateCourse(date: string, policeAt: Vec): CourseLayout {
  const seedKey = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'fallback';
  const rng = makeRng(hashDate(seedKey));

  const start = { x: policeAt.x + 40, z: policeAt.z - 30 };
  const startHeading = Math.PI / 4; // face northeast into the course
  
  const stations: CourseStation[] = [];
  
  // Station 1: Cone slalom (6 cones in a date-seeded zigzag)
  const slalomAt = { x: policeAt.x + 80, z: policeAt.z - 60 };
  const parity = rng() < 0.5 ? 1 : -1;
  const cones: Vec[] = [];
  for (let i = 0; i < 6; i++) {
    const side = (i % 2 === 0 ? 1 : -1) * parity;
    const lateral = 2.5 + rng() * 1.5;
    const jitterX = (rng() - 0.5) * 2;
    cones.push({ x: slalomAt.x + i * 8 + jitterX, z: slalomAt.z + side * lateral });
  }
  stations.push({
    item: 'slalom',
    at: slalomAt,
    heading: 0,
    coneOffsets: cones,
  });
  
  // Station 2: Hazard stop (halt at the sign inside the band)
  const hazardAt = { x: policeAt.x + 100, z: policeAt.z };
  stations.push({
    item: 'hazard',
    at: hazardAt,
    heading: 0,
    bandMin: hazardAt.x - 5,
    bandMax: hazardAt.x + 5,
  });
  
  // Station 3: Steady speed (hold the band for a stretch)
  const speedAt = { x: policeAt.x + 120, z: policeAt.z + 40 };
  stations.push({
    item: 'speed',
    at: speedAt,
    heading: Math.PI / 2,
    bandMin: 25, // km/h
    bandMax: 35,
  });
  
  // Station 4: Reverse bay (in the lines, no wall kisses)
  const reverseAt = { x: policeAt.x + 100, z: policeAt.z + 80 };
  const bayAt = { x: reverseAt.x, z: reverseAt.z + 10 };
  stations.push({
    item: 'reverse',
    at: reverseAt,
    heading: Math.PI,
    bayAt,
  });
  
  // Station 5: Crossing yield (stop for the school-crossing walk)
  const crossingAt = { x: policeAt.x + 60, z: policeAt.z + 60 };
  stations.push({
    item: 'crossing',
    at: crossingAt,
    heading: Math.PI,
  });
  
  return { start, startHeading, stations };
}

/**
 * Score a single test item based on telemetry.
 */
export function scoreItem(
  item: TestItem,
  telemetry: {
    position: Vec;
    speed: number; // km/h
    contacts: number;
    inBand: boolean;
    stoppedInBand: boolean;
    crossedLine: boolean;
    yielded: boolean;
  },
  station: CourseStation
): TestScore {
  let passed = false;
  let score = 0;
  const time = 0; // time is tracked externally
  
  switch (item) {
    case 'slalom':
      // No contacts with cones
      passed = telemetry.contacts === 0;
      score = passed ? 100 : Math.max(0, 100 - telemetry.contacts * 20);
      break;
      
    case 'hazard':
      // Halt at the sign inside the band
      passed = telemetry.stoppedInBand;
      score = passed ? 100 : 0;
      break;
      
    case 'speed': {
      // Hold the speed band for a stretch
      const bandMid = ((station.bandMin ?? 25) + (station.bandMax ?? 35)) / 2;
      passed = telemetry.inBand && telemetry.contacts === 0;
      score = passed ? 100 : Math.max(0, 50 - Math.abs(telemetry.speed - bandMid));
      break;
    }
      
    case 'reverse':
      // In the lines, no wall kisses
      passed = telemetry.crossedLine && telemetry.contacts === 0;
      score = passed ? 100 : Math.max(0, 100 - telemetry.contacts * 30);
      break;
      
    case 'crossing':
      // Stop for the school-crossing walk
      passed = telemetry.yielded && telemetry.contacts === 0;
      score = passed ? 100 : 0;
      break;
  }
  
  return { item, passed, contacts: telemetry.contacts, time, score };
}

/**
 * Score the entire test and determine pass/fail and stars.
 */
export function scoreTest(items: TestScore[], passMark: number = 70): TestResult {
  const totalScore = items.length === 0 ? 0 : items.reduce((sum, item) => sum + item.score, 0) / items.length;
  const passed = totalScore >= passMark;
  
  let stars = 0;
  if (passed) {
    if (totalScore >= 95) stars = 3;
    else if (totalScore >= 85) stars = 2;
    else stars = 1;
  }
  
  return {
    passed,
    score: Math.round(totalScore),
    stars,
    items,
    date: new Date().toISOString().split('T')[0],
  };
}

export type ConeTarget =
  | (Pick<PlayerCar, 'x' | 'z'> & { car?: Pick<PlayerCar['car'], 'size'> })
  | { position: Vec };

/**
 * Check if a player's car (or telemetry position) is in contact with a cone.
 */
export function checkConeContact(car: ConeTarget, cone: Vec, coneRadius: number = 0.3): boolean {
  const pos = 'position' in car ? car.position : car;
  const halfWidth = 'car' in car && car.car ? car.car.size[2] / 2 : 0.9;
  const distance = Math.hypot(pos.x - cone.x, pos.z - cone.z);
  return distance < coneRadius + halfWidth;
}

/**
 * Check if the car is within a speed band.
 */
export function inSpeedBand(speed: number, min: number, max: number): boolean {
  return speed >= min && speed <= max;
}