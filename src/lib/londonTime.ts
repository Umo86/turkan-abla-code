/** London remains the platform billing clock. Venue slots use their own zone. */
const LONDON = "Europe/London";

const formats = new Map<string, Intl.DateTimeFormat>();
function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formats.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    formats.set(timeZone, formatter);
  }
  return formatter;
}

/** What A zone’s UTC offset is at the given instant, in millis. */
function zoneOffsetMillis(at: number, zone: string): number {
  const parts = zoneFormatter(zone).formatToParts(new Date(at));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  // hour can be "24" at midnight in some ICU versions; normalise to 0.
  const hour = get("hour") % 24;
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
  return asUtc - at;
}

export function londonSlotMillis(dateStr: string, time: string): number {
  return venueSlotMillis(dateStr, time, LONDON);
}

export function venueSlotMillis(dateStr: string, time: string, zone: string): number {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  // Interpret the wall-clock reading as UTC first, then subtract the offset
  // the venue reports. Two passes so a guess that lands on the wrong side of a
  // DST transition self-corrects (London shifts at 01:00/02:00 local).
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute);
  if (!Number.isFinite(utcGuess)) return NaN;
  const once = utcGuess - zoneOffsetMillis(utcGuess, zone);
  const result = utcGuess - zoneOffsetMillis(once, zone);
  // A skipped clock hour is not an appointment.
  return result + zoneOffsetMillis(result, zone) === utcGuess ? result : NaN;
}

export function venueDays(zone: string, count: number, now = new Date()): string[] {
  const parts = zoneFormatter(zone).formatToParts(now);
  const read = (type: string) => Number(parts.find(part => part.type === type)?.value);
  const start = Date.UTC(read("year"), read("month") - 1, read("day"));
  return Array.from({length: count}, (_, i) => new Date(start + i * 86400000).toISOString().slice(0, 10));
}
