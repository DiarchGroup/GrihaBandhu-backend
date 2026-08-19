const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface ProjectSchedule {
  totalDurationDays: number;
  daysOnSite: number;
  daysRemaining: number;
}

// daysOnSite is clamped to [0, totalDurationDays] so daysOnSite +
// daysRemaining always equals totalDurationDays, even before the start date
// or past the end date.
export function computeProjectSchedule(
  startDate: Date,
  endDate: Date,
  now: Date,
): ProjectSchedule {
  const totalDurationDays = Math.max(
    0,
    Math.round((endDate.getTime() - startDate.getTime()) / MS_PER_DAY),
  );
  const elapsedDays = Math.round(
    (now.getTime() - startDate.getTime()) / MS_PER_DAY,
  );
  const daysOnSite = Math.min(Math.max(elapsedDays, 0), totalDurationDays);

  return {
    totalDurationDays,
    daysOnSite,
    daysRemaining: totalDurationDays - daysOnSite,
  };
}
