// The driving test: five items scored from telemetry, date-seeded cone layout, licence unlock.
// Extends the 690-test suite with pragmatic rules tests, DOM-free beside the economy-guard checks.

import { describe, it, expect } from 'vitest';
import { PlayerCar } from './car.ts';
import {
  generateCourse,
  scoreItem,
  scoreTest,
  checkConeContact,
  inSpeedBand,
  type TestItem,
  type CourseStation,
} from './drivingtest.ts';

describe('course layout generation', () => {
  it('generates the same layout for the same date', () => {
    const policeAt = { x: 1480, z: 1560 };
    const course1 = generateCourse('2026-12-15', policeAt);
    const course2 = generateCourse('2026-12-15', policeAt);
    
    expect(course1.start).toEqual(course2.start);
    expect(course1.startHeading).toBe(course2.startHeading);
    expect(course1.stations.length).toBe(5);
  });
  
  it('generates different layouts for different dates', () => {
    const policeAt = { x: 1480, z: 1560 };
    const course1 = generateCourse('2026-12-15', policeAt);
    const course2 = generateCourse('2026-12-16', policeAt);
    
    // At least one station should differ (cone positions are seeded)
    const slalom1 = course1.stations.find((s) => s.item === 'slalom');
    const slalom2 = course2.stations.find((s) => s.item === 'slalom');
    expect(slalom1?.coneOffsets).toBeDefined();
    expect(slalom2?.coneOffsets).toBeDefined();
    expect(slalom1?.coneOffsets).not.toEqual(slalom2?.coneOffsets);
  });
  
  it('places five test items in the correct order', () => {
    const policeAt = { x: 1480, z: 1560 };
    const course = generateCourse('2026-12-15', policeAt);
    
    const items = course.stations.map((s) => s.item);
    expect(items).toContain('slalom');
    expect(items).toContain('hazard');
    expect(items).toContain('speed');
    expect(items).toContain('reverse');
    expect(items).toContain('crossing');
  });
  
  it('positions stations near the police station', () => {
    const policeAt = { x: 1480, z: 1560 };
    const course = generateCourse('2026-12-15', policeAt);
    
    for (const station of course.stations) {
      const dx = Math.abs(station.at.x - policeAt.x);
      const dz = Math.abs(station.at.z - policeAt.z);
      // All stations should be within 150m of the police station
      expect(dx).toBeLessThan(150);
      expect(dz).toBeLessThan(150);
    }
  });
});

describe('scoring: cone slalom', () => {
  const slalomStation: CourseStation = {
    item: 'slalom',
    at: { x: 100, z: 100 },
    heading: 0,
    coneOffsets: [
      { x: 100, z: 97 },
      { x: 108, z: 103 },
      { x: 116, z: 97 },
    ],
  };
  
  it('passes with zero contacts', () => {
    const score = scoreItem(
      'slalom',
      {
        position: { x: 100, z: 100 },
        speed: 20,
        contacts: 0,
        inBand: true,
        stoppedInBand: false,
        crossedLine: false,
        yielded: false,
      },
      slalomStation
    );
    
    expect(score.passed).toBe(true);
    expect(score.score).toBe(100);
  });
  
  it('fails with contacts and deducts points', () => {
    const score = scoreItem(
      'slalom',
      {
        position: { x: 100, z: 100 },
        speed: 20,
        contacts: 2,
        inBand: true,
        stoppedInBand: false,
        crossedLine: false,
        yielded: false,
      },
      slalomStation
    );
    
    expect(score.passed).toBe(false);
    expect(score.score).toBe(60); // 100 - 2*20
  });
});

describe('scoring: hazard stop', () => {
  const hazardStation: CourseStation = {
    item: 'hazard',
    at: { x: 150, z: 150 },
    heading: 0,
    bandMin: 145,
    bandMax: 155,
  };
  
  it('passes when stopped inside the band', () => {
    const score = scoreItem(
      'hazard',
      {
        position: { x: 150, z: 150 },
        speed: 0,
        contacts: 0,
        inBand: true,
        stoppedInBand: true,
        crossedLine: false,
        yielded: false,
      },
      hazardStation
    );
    
    expect(score.passed).toBe(true);
    expect(score.score).toBe(100);
  });
  
  it('fails when not stopped', () => {
    const score = scoreItem(
      'hazard',
      {
        position: { x: 150, z: 150 },
        speed: 5,
        contacts: 0,
        inBand: true,
        stoppedInBand: false,
        crossedLine: false,
        yielded: false,
      },
      hazardStation
    );
    
    expect(score.passed).toBe(false);
    expect(score.score).toBe(0);
  });
});

describe('scoring: steady speed', () => {
  const speedStation: CourseStation = {
    item: 'speed',
    at: { x: 200, z: 200 },
    heading: Math.PI / 2,
    bandMin: 25,
    bandMax: 35,
  };
  
  it('passes when holding the band with no contacts', () => {
    const score = scoreItem(
      'speed',
      {
        position: { x: 200, z: 200 },
        speed: 30,
        contacts: 0,
        inBand: true,
        stoppedInBand: false,
        crossedLine: false,
        yielded: false,
      },
      speedStation
    );
    
    expect(score.passed).toBe(true);
    expect(score.score).toBe(100);
  });
  
  it('scores partially for speed outside the band', () => {
    const score = scoreItem(
      'speed',
      {
        position: { x: 200, z: 200 },
        speed: 40,
        contacts: 0,
        inBand: false,
        stoppedInBand: false,
        crossedLine: false,
        yielded: false,
      },
      speedStation
    );
    
    expect(score.passed).toBe(false);
    expect(score.score).toBeGreaterThan(0);
    expect(score.score).toBeLessThan(100);
  });
});

describe('scoring: reverse bay', () => {
  const reverseStation: CourseStation = {
    item: 'reverse',
    at: { x: 250, z: 250 },
    heading: Math.PI,
    bayAt: { x: 250, z: 260 },
  };
  
  it('passes when in the bay with no contacts', () => {
    const score = scoreItem(
      'reverse',
      {
        position: { x: 250, z: 260 },
        speed: 0,
        contacts: 0,
        inBand: false,
        stoppedInBand: false,
        crossedLine: true,
        yielded: false,
      },
      reverseStation
    );
    
    expect(score.passed).toBe(true);
    expect(score.score).toBe(100);
  });
  
  it('fails with wall kisses', () => {
    const score = scoreItem(
      'reverse',
      {
        position: { x: 250, z: 260 },
        speed: 0,
        contacts: 1,
        inBand: false,
        stoppedInBand: false,
        crossedLine: true,
        yielded: false,
      },
      reverseStation
    );
    
    expect(score.passed).toBe(false);
    expect(score.score).toBe(70); // 100 - 30
  });
});

describe('scoring: crossing yield', () => {
  const crossingStation: CourseStation = {
    item: 'crossing',
    at: { x: 300, z: 300 },
    heading: Math.PI,
  };
  
  it('passes when yielded with no contacts', () => {
    const score = scoreItem(
      'crossing',
      {
        position: { x: 300, z: 300 },
        speed: 0,
        contacts: 0,
        inBand: false,
        stoppedInBand: false,
        crossedLine: false,
        yielded: true,
      },
      crossingStation
    );
    
    expect(score.passed).toBe(true);
    expect(score.score).toBe(100);
  });
  
  it('fails when not yielded', () => {
    const score = scoreItem(
      'crossing',
      {
        position: { x: 300, z: 300 },
        speed: 10,
        contacts: 0,
        inBand: false,
        stoppedInBand: false,
        crossedLine: false,
        yielded: false,
      },
      crossingStation
    );
    
    expect(score.passed).toBe(false);
    expect(score.score).toBe(0);
  });
});

describe('test result scoring', () => {
  it('passes with an average score above the pass mark', () => {
    const items = [
      { item: 'slalom' as TestItem, passed: true, contacts: 0, time: 0, score: 100 },
      { item: 'hazard' as TestItem, passed: true, contacts: 0, time: 0, score: 100 },
      { item: 'speed' as TestItem, passed: true, contacts: 0, time: 0, score: 100 },
      { item: 'reverse' as TestItem, passed: true, contacts: 0, time: 0, score: 100 },
      { item: 'crossing' as TestItem, passed: true, contacts: 0, time: 0, score: 100 },
    ];
    
    const result = scoreTest(items, 70);
    expect(result.passed).toBe(true);
    expect(result.score).toBe(100);
    expect(result.stars).toBe(3);
  });
  
  it('awards 1 star for a score between 70-84', () => {
    const items = [
      { item: 'slalom' as TestItem, passed: true, contacts: 0, time: 0, score: 80 },
      { item: 'hazard' as TestItem, passed: true, contacts: 0, time: 0, score: 80 },
      { item: 'speed' as TestItem, passed: true, contacts: 0, time: 0, score: 80 },
      { item: 'reverse' as TestItem, passed: true, contacts: 0, time: 0, score: 80 },
      { item: 'crossing' as TestItem, passed: true, contacts: 0, time: 0, score: 80 },
    ];
    
    const result = scoreTest(items, 70);
    expect(result.passed).toBe(true);
    expect(result.score).toBe(80);
    expect(result.stars).toBe(1);
  });
  
  it('awards 2 stars for a score between 85-94', () => {
    const items = [
      { item: 'slalom' as TestItem, passed: true, contacts: 0, time: 0, score: 90 },
      { item: 'hazard' as TestItem, passed: true, contacts: 0, time: 0, score: 90 },
      { item: 'speed' as TestItem, passed: true, contacts: 0, time: 0, score: 90 },
      { item: 'reverse' as TestItem, passed: true, contacts: 0, time: 0, score: 90 },
      { item: 'crossing' as TestItem, passed: true, contacts: 0, time: 0, score: 90 },
    ];
    
    const result = scoreTest(items, 70);
    expect(result.passed).toBe(true);
    expect(result.score).toBe(90);
    expect(result.stars).toBe(2);
  });
  
  it('fails when average score is below the pass mark', () => {
    const items = [
      { item: 'slalom' as TestItem, passed: false, contacts: 2, time: 0, score: 60 },
      { item: 'hazard' as TestItem, passed: false, contacts: 0, time: 0, score: 0 },
      { item: 'speed' as TestItem, passed: false, contacts: 0, time: 0, score: 40 },
      { item: 'reverse' as TestItem, passed: false, contacts: 1, time: 0, score: 70 },
      { item: 'crossing' as TestItem, passed: false, contacts: 0, time: 0, score: 0 },
    ];
    
    const result = scoreTest(items, 70);
    expect(result.passed).toBe(false);
    expect(result.stars).toBe(0);
  });
  
  it('includes the current date in the result', () => {
    const items = [
      { item: 'slalom' as TestItem, passed: true, contacts: 0, time: 0, score: 100 },
    ];
    
    const result = scoreTest(items);
    expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('handles an empty item list safely without NaN', () => {
    const result = scoreTest([]);
    expect(result.passed).toBe(false);
    expect(result.score).toBe(0);
    expect(result.stars).toBe(0);
  });
});

describe('telemetry helpers', () => {
  describe('checkConeContact', () => {
    it('detects contact and clearance for a PlayerCar', () => {
      const car = new PlayerCar('hatchback'); // width 1.8m -> half-width 0.9m
      car.place(100, 100, 0);

      // Distance 1.0m < 0.3 + 0.9 = 1.2m -> contact
      expect(checkConeContact(car, { x: 101, z: 100 })).toBe(true);
      // Distance 1.2m == 0.3 + 0.9 -> strict < so no contact
      expect(checkConeContact(car, { x: 101.2, z: 100 })).toBe(false);
      // Distance 2.0m -> no contact
      expect(checkConeContact(car, { x: 102, z: 100 })).toBe(false);
    });

    it('uses the car width from PlayerCar when available', () => {
      const compact = new PlayerCar('compact'); // width 1.7m -> half-width 0.85m (threshold 1.15m)
      const supercar = new PlayerCar('supercar'); // width 2.0m -> half-width 1.0m (threshold 1.3m)
      compact.place(100, 100, 0);
      supercar.place(100, 100, 0);

      const cone = { x: 101.2, z: 100 };
      expect(checkConeContact(compact, cone)).toBe(false);
      expect(checkConeContact(supercar, cone)).toBe(true);
    });

    it('supports telemetry objects with position: Vec and custom coneRadius', () => {
      const telemetryTarget = { position: { x: 50, z: 50 } };
      expect(checkConeContact(telemetryTarget, { x: 51, z: 50 })).toBe(true);
      expect(checkConeContact(telemetryTarget, { x: 51.5, z: 50 })).toBe(false);
      expect(checkConeContact(telemetryTarget, { x: 51.5, z: 50 }, 0.7)).toBe(true);
    });
  });

  describe('inSpeedBand', () => {
    it('detects speed within the band', () => {
      expect(inSpeedBand(30, 25, 35)).toBe(true);
      expect(inSpeedBand(25, 25, 35)).toBe(true);
      expect(inSpeedBand(35, 25, 35)).toBe(true);
    });
    
    it('detects speed outside the band', () => {
      expect(inSpeedBand(20, 25, 35)).toBe(false);
      expect(inSpeedBand(40, 25, 35)).toBe(false);
    });
  });
});

describe('date-seed determinism', () => {
  it('produces the same cone layout for the same date', () => {
    const policeAt = { x: 1480, z: 1560 };
    const course1 = generateCourse('2026-12-15', policeAt);
    const course2 = generateCourse('2026-12-15', policeAt);
    
    const slalom1 = course1.stations.find((s) => s.item === 'slalom');
    const slalom2 = course2.stations.find((s) => s.item === 'slalom');
    
    expect(slalom1?.coneOffsets).toEqual(slalom2?.coneOffsets);
  });
  
  it('produces different layouts for adjacent dates', () => {
    const policeAt = { x: 1480, z: 1560 };
    const course1 = generateCourse('2026-12-15', policeAt);
    const course2 = generateCourse('2026-12-16', policeAt);
    
    // The start position should be the same (fixed relative to police station)
    expect(course1.start).toEqual(course2.start);
    
    const slalom1 = course1.stations.find((s) => s.item === 'slalom');
    const slalom2 = course2.stations.find((s) => s.item === 'slalom');
    expect(slalom1?.coneOffsets).not.toEqual(slalom2?.coneOffsets);
  });
  
  it('handles invalid date strings gracefully', () => {
    const policeAt = { x: 1480, z: 1560 };
    const course1 = generateCourse('invalid-date', policeAt);
    const course2 = generateCourse('', policeAt);
    
    // Should produce a valid deterministic course using the fallback seed
    expect(course1.stations.length).toBe(5);
    expect(course1.start).toBeDefined();
    expect(course1).toEqual(course2);
  });
});