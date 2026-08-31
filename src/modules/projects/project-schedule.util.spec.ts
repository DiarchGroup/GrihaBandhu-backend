import { computeProjectSchedule } from './project-schedule.util';

describe('computeProjectSchedule', () => {
  it('splits total duration between elapsed and remaining days', () => {
    const schedule = computeProjectSchedule(
      new Date('2026-01-01'),
      new Date('2026-01-31'),
      new Date('2026-01-11'),
    );

    expect(schedule.totalDurationDays).toBe(30);
    expect(schedule.daysOnSite).toBe(10);
    expect(schedule.daysRemaining).toBe(20);
  });

  it('clamps daysOnSite to 0 before the start date', () => {
    const schedule = computeProjectSchedule(
      new Date('2026-01-01'),
      new Date('2026-01-31'),
      new Date('2025-12-20'),
    );

    expect(schedule.daysOnSite).toBe(0);
    expect(schedule.daysRemaining).toBe(30);
  });

  it('clamps daysOnSite to totalDurationDays past the end date', () => {
    const schedule = computeProjectSchedule(
      new Date('2026-01-01'),
      new Date('2026-01-31'),
      new Date('2026-03-01'),
    );

    expect(schedule.daysOnSite).toBe(30);
    expect(schedule.daysRemaining).toBe(0);
  });
});
