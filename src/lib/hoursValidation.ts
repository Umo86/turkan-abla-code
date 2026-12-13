/**
 * Opening hours / staff working hours must make sense before they are saved
 * (QA H2: Friday 18:00 to 09:00 was saved with a success message, and copied
 * into a new staff member's schedule).
 *
 * The booking engine (src/lib/availability.ts, lookupDay) reads a day whose
 * close is not after its open as CLOSED - it has no overnight ranges - so an
 * "overnight" day is refused here with a clear message rather than saved and
 * silently treated as shut. Import-free so node --test can load it.
 *
 * `workingFlag`: business hours mark a day shut with `isClosed: true`; staff
 * hours mark a working day with `isWorking: true`.
 */
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function minutes(value: unknown): number | null {
  const match = typeof value === "string" ? HHMM.exec(value.trim()) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export type HoursProblem = { day: string; reason: "format" | "order" };

export function hoursProblems(value: unknown, workingFlag: "isClosed" | "isWorking"): HoursProblem[] {
  if (!Array.isArray(value)) return [];
  const problems: HoursProblem[] = [];
  for (const raw of value.slice(0, 7)) {
    const day = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const open = workingFlag === "isClosed" ? day.isClosed !== true && day.closed !== true : day.isWorking === true;
    if (!open) continue;
    const from = minutes(day.open);
    const to = minutes(day.close);
    const name = String(day.day ?? "");
    if (from === null || to === null) problems.push({ day: name, reason: "format" });
    else if (to <= from) problems.push({ day: name, reason: "order" });
  }
  return problems;
}
