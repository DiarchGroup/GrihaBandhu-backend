// ponytail: sites are all in India, so "today" is the IST calendar day.
// Store a per-project timezone if that stops being true.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function todayIst(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// A @db.Date column round-trips as UTC midnight.
export function toDbDate(isoDay: string): Date {
  return new Date(`${isoDay}T00:00:00.000Z`);
}
