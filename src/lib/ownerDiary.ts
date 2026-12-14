export type Contact = { name: string; phone?: string; email?: string };

export function contactForName(name: string, clients: Contact[]) {
  const matches = clients.filter(c => c.name?.trim().toLowerCase() === name.trim().toLowerCase());
  const match = matches.length === 1 ? matches[0] : undefined;
  return { client: name, phone: match?.phone || "", email: match?.email || "" };
}

export function repeatDates(date: string, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 8 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const first = Date.parse(date + "T12:00:00Z");
  if (!Number.isFinite(first) || new Date(first).toISOString().slice(0, 10) !== date) return [];
  return Array.from({length: count}, (_, i) => new Date(first + i * 7 * 86400000).toISOString().slice(0, 10));
}

export function businessDate(zone: string, now = Date.now()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(now);
}
