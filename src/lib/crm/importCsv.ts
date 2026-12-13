/**
 * Client CSV import: parsing, column mapping, validation and de-duplication.
 * Runs in the browser (preview) AND again on the server (the truth). Pure and
 * dependency-free.
 *
 * CONSENT RULE: an imported contact is marketable on a channel ONLY when the
 * row's consent column for that channel says yes AND the owner ticked "I
 * confirm these clients agreed to receive marketing". Anything else imports
 * as NOT marketable - absence of a flag is not consent.
 */

import { normalizeEmail, normalizePhone } from "./core.ts";

export type ImportField = "name" | "firstName" | "lastName" | "email" | "phone" | "birthday" | "tags" | "emailConsent" | "smsConsent" | "notes" | "ignore";

export const IMPORT_FIELDS: ImportField[] = ["name", "firstName", "lastName", "email", "phone", "birthday", "tags", "emailConsent", "smsConsent", "notes", "ignore"];

export const IMPORT_MAX_ROWS = 5000;
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;

/** RFC 4180-style CSV: quoted fields, doubled quotes, CRLF/LF, ; or , delimiter. */
export function parseCsv(text: string): string[][] {
  const source = String(text ?? "").replace(/^﻿/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows.map((r) => r.map((cell) => cell.trim()));
}

const HEADER_HINTS: [ImportField, RegExp][] = [
  ["firstName", /^(first\s*_?name|given\s*name|forename|ad[ıi]?)$/i],
  ["lastName", /^(last\s*_?name|surname|family\s*name|soyad[ıi]?)$/i],
  ["name", /^(name|full\s*_?name|client|customer|ad\s*soyad|isim|müşteri)$/i],
  ["email", /e-?mail|e-?posta/i],
  ["phone", /phone|mobile|tel|cell|gsm|telefon/i],
  ["birthday", /birth|dob|doğum/i],
  ["tags", /^(tags?|labels?|etiket(ler)?)$/i],
  ["emailConsent", /(email|e-?posta).*(consent|opt|marketing|izin)|(consent|opt|marketing|izin).*(email|e-?posta)/i],
  ["smsConsent", /(sms|text).*(consent|opt|marketing|izin)|(consent|opt|marketing|izin).*(sms|text)/i],
  ["notes", /^(notes?|comments?|not(lar)?)$/i],
];

/** Best-guess field for each header; unknown columns are ignored. */
export function guessMapping(headers: string[]): ImportField[] {
  const used = new Set<ImportField>();
  return headers.map((header) => {
    const h = String(header ?? "").trim();
    // Consent columns first: "Email marketing consent" must not map to email.
    const order: ImportField[] = ["emailConsent", "smsConsent", "firstName", "lastName", "name", "email", "phone", "birthday", "tags", "notes"];
    for (const field of order) {
      const hint = HEADER_HINTS.find(([f]) => f === field)?.[1];
      if (hint && hint.test(h) && !used.has(field)) {
        used.add(field);
        return field;
      }
    }
    return "ignore";
  });
}

/** yes/true/1/y/x/opted in/evet... = true; anything else false. */
export function parseConsentFlag(value: unknown): boolean {
  return /^(y|yes|true|1|x|✓|opted\s*in|opt-?in|subscribed|granted|evet|e|var)$/i.test(String(value ?? "").trim());
}

/** Accepts yyyy-mm-dd, dd/mm/yyyy, dd.mm.yyyy and dd-mm-yyyy. Returns yyyy-mm-dd or "". */
export function parseBirthday(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(raw))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return "";
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return "";
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > days) return "";
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export interface ImportRowInput {
  name?: string;
  email?: string;
  phone?: string;
  birthday?: string;
  tags?: string;
  emailConsent?: boolean | string;
  smsConsent?: boolean | string;
  notes?: string;
}

export interface CleanImportRow {
  name: string;
  email: string;
  phone: string;
  birthday: string;
  tags: string[];
  emailConsent: boolean;
  smsConsent: boolean;
  notes: string;
}

export type ImportIssue = "no_contact" | "bad_email" | "bad_phone" | "bad_birthday" | "duplicate_in_file" | "duplicate_existing";

export interface ValidatedRow {
  index: number;
  row: CleanImportRow;
  /** Fatal: the row is not imported. */
  errors: ImportIssue[];
  /** Kept, with the field dropped or the row merged. */
  warnings: ImportIssue[];
  /** Existing client this row merges into (fills empty fields, never overwrites). */
  existingId: string | null;
}

/** Applies a column mapping to raw CSV rows (header row excluded). */
export function mapRows(rows: string[][], mapping: ImportField[]): ImportRowInput[] {
  return rows.map((cells) => {
    const out: Record<string, string> = {};
    let first = "";
    let last = "";
    mapping.forEach((field, i) => {
      const value = String(cells[i] ?? "").trim();
      if (!value || field === "ignore") return;
      if (field === "firstName") first = value;
      else if (field === "lastName") last = value;
      else out[field] = out[field] ? `${out[field]}, ${value}` : value;
    });
    if (!out.name && (first || last)) out.name = `${first} ${last}`.trim();
    return out as ImportRowInput;
  });
}

export interface ExistingClientKey {
  id: string;
  email: string;
  phone: string;
}

/**
 * Validates and de-duplicates. `confirmConsent` is the owner's explicit
 * checkbox: without it, no row is marketable whatever its columns say.
 */
export function validateImport(
  rows: ImportRowInput[],
  existing: ExistingClientKey[],
  options: { confirmConsent: boolean; defaultCountry?: string }
): ValidatedRow[] {
  const byEmail = new Map<string, string>();
  const byPhone = new Map<string, string>();
  for (const client of existing) {
    const email = normalizeEmail(client.email);
    const phone = normalizePhone(client.phone, options.defaultCountry);
    if (email && !byEmail.has(email)) byEmail.set(email, client.id);
    if (phone && !byPhone.has(phone)) byPhone.set(phone, client.id);
  }
  const seenEmail = new Set<string>();
  const seenPhone = new Set<string>();

  return rows.slice(0, IMPORT_MAX_ROWS).map((input, index) => {
    const errors: ImportIssue[] = [];
    const warnings: ImportIssue[] = [];
    const rawEmail = String(input.email ?? "").trim();
    const rawPhone = String(input.phone ?? "").trim();
    const email = normalizeEmail(rawEmail);
    const phone = normalizePhone(rawPhone, options.defaultCountry);
    if (rawEmail && !email) warnings.push("bad_email");
    if (rawPhone && !phone) warnings.push("bad_phone");
    const birthday = parseBirthday(input.birthday);
    if (String(input.birthday ?? "").trim() && !birthday) warnings.push("bad_birthday");
    if (!email && !phone) errors.push("no_contact");

    if ((email && seenEmail.has(email)) || (phone && seenPhone.has(phone))) errors.push("duplicate_in_file");
    const existingId = (email && byEmail.get(email)) || (phone && byPhone.get(phone)) || null;
    if (existingId) warnings.push("duplicate_existing");
    if (errors.length === 0) {
      if (email) seenEmail.add(email);
      if (phone) seenPhone.add(phone);
    }

    const flag = (v: unknown) => (typeof v === "boolean" ? v : parseConsentFlag(v));
    const name = String(input.name ?? "").trim().slice(0, 120) || (email ? email.split("@")[0] : phone);
    return {
      index,
      row: {
        name,
        email,
        phone,
        birthday,
        tags: String(input.tags ?? "")
          .split(/[,;|]/)
          .map((t) => t.trim().slice(0, 40))
          .filter(Boolean)
          .slice(0, 10),
        emailConsent: options.confirmConsent && Boolean(email) && flag(input.emailConsent),
        smsConsent: options.confirmConsent && Boolean(phone) && flag(input.smsConsent),
        notes: String(input.notes ?? "").trim().slice(0, 1000),
      },
      errors,
      warnings,
      existingId,
    };
  });
}

export function importSummary(rows: ValidatedRow[]) {
  const ok = rows.filter((r) => r.errors.length === 0);
  return {
    total: rows.length,
    toCreate: ok.filter((r) => !r.existingId).length,
    toMerge: ok.filter((r) => r.existingId).length,
    skipped: rows.length - ok.length,
    emailMarketable: ok.filter((r) => r.row.emailConsent).length,
    smsMarketable: ok.filter((r) => r.row.smsConsent).length,
  };
}
