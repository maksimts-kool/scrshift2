/**
 * UK clock helpers. SCR runs on UK time, so all real-time clock arithmetic is
 * in Europe/London: log timestamps are converted to it, and estimates are
 * anchored to UK "now" so the two never disagree.
 */

/** minutes since UK midnight for "HH:MM" or "HH:MM:SS" (rounded to minutes) */
export function ukParse(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function ukFormat(min: number): string {
  const t = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** current minutes since midnight in Europe/London */
export function ukNow(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  return ukParse(parts);
}

/** shortest signed distance a→b on the 24h clock (handles midnight wrap) */
export function clockDelta(a: number, b: number): number {
  return ((b - a + 720 + 1440) % 1440) - 720;
}

const ukClockFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** ISO timestamp -> UK wall clock "HH:MM:SS" */
export function ukClockOf(iso: string): string {
  return ukClockFmt.format(new Date(iso));
}

/** "HH:MM[:SS]" -> fractional minutes since midnight (seconds kept) */
export function ukMinutesExact(t: string): number {
  const [h, m, sec = 0] = t.split(":").map(Number);
  return h * 60 + m + sec / 60;
}

/** like ukNow, but with the seconds as a fraction of a minute */
export function ukNowExact(now = new Date()): number {
  return ukMinutesExact(ukClockFmt.format(now));
}
