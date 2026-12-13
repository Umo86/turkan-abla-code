import { createClient } from "@/utils/supabase/client";

// Generic-looking helpers kept for call-site compatibility with the old
// Firestore subcollection API (fetchSubcollection(uid, "clients") etc.), but
// now only ever called with "clients" - which maps to the dedicated
// public.clients table (see supabase/migrations/0001_initial_schema.sql).
// Client-specific fields without a dedicated column live in clients.data (jsonb).

function rowToClient<T>(row: Record<string, unknown>): T {
  const data = (row.data && typeof row.data === "object" ? row.data : {}) as Record<string, unknown>;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    avatar: row.avatar,
    status: row.status,
    lastVisit: row.last_visit,
    // Exact to the penny when the minor-unit column is known (QA C4).
    totalSpent: row.total_spent_minor != null && Number.isFinite(Number(row.total_spent_minor))
      ? Number(row.total_spent_minor) / 100
      : Number(row.total_spent ?? 0),
    totalSpentMinor: row.total_spent_minor != null && Number.isFinite(Number(row.total_spent_minor)) ? Number(row.total_spent_minor) : null,
    visitCount: row.visit_count,
    cancelCount: row.cancel_count,
    noShowCount: row.no_show_count,
    ...data,
  } as T;
}

function clientToRow(uid: string, data: Record<string, unknown>): Record<string, unknown> {
  const known: Record<string, unknown> = { business_id: uid };
  const extra: Record<string, unknown> = {};
  const columnMap: Record<string, string> = {
    name: "name",
    email: "email",
    phone: "phone",
    avatar: "avatar",
    status: "status",
    lastVisit: "last_visit",
    totalSpent: "total_spent",
    visitCount: "visit_count",
    cancelCount: "cancel_count",
    noShowCount: "no_show_count",
  };
  for (const [key, value] of Object.entries(data)) {
    // totalSpentMinor is maintained server-side only (src/lib/clientsServer.ts).
    if (key === "id" || key === "totalSpentMinor") continue;
    const column = columnMap[key];
    if (column) known[column] = value;
    else extra[key] = value;
  }
  if (Object.keys(extra).length > 0) known.data = extra;
  return known;
}

export async function fetchSubcollection<T>(uid: string, name: string): Promise<T[]> {
  if (name !== "clients") return [];
  const supabase = createClient();
  const { data, error } = await supabase.from("clients").select("*").eq("business_id", uid);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => rowToClient<T>(row));
}

/**
 * Resolves to the row's real id after an INSERT (the table makes its own
 * uuid), so callers can swap out the temporary "new-" id. Keeping the
 * placeholder meant the next edit of that client INSERTED again and a delete
 * matched nothing.
 */
export async function saveInSubcollection(uid: string, name: string, docId: string, data: object): Promise<string | void> {
  if (name !== "clients") return;
  const supabase = createClient();
  const isNewId = docId.startsWith("new-");
  const row = clientToRow(uid, data as Record<string, unknown>);
  if (isNewId) {
    const { data: inserted, error } = await supabase.from("clients").insert(row).select("id").single();
    if (error) throw new Error(error.message);
    return String(inserted?.id ?? "") || undefined;
  } else {
    // A partial update whose payload includes ANY jsonb-mapped key used to
    // REPLACE the whole `data` blob - saving only {notes} wiped tags,
    // allergies, patch-test dates and vice versa. Merge over the stored copy.
    if (row.data) {
      const { data: existing, error: readError } = await supabase
        .from("clients").select("data").eq("id", docId).eq("business_id", uid).maybeSingle();
      if (readError) throw new Error(readError.message);
      row.data = mergeClientData(
        (existing?.data && typeof existing.data === "object" ? existing.data : {}) as Record<string, unknown>,
        row.data as Record<string, unknown>
      );
    }
    const { error } = await supabase.from("clients").update(row).eq("id", docId).eq("business_id", uid);
    if (error) throw new Error(error.message);
  }
}

/** Shallow merge for clients.data - explicit nulls still delete a key's value.
 * (The server-side CRM capture in src/lib/clientsServer.ts applies the same
 * rule; it can't import from here because this module pulls in the browser
 * Supabase client.) */
export function mergeClientData(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>
): Record<string, unknown> {
  return { ...existing, ...incoming };
}

export async function deleteFromSubcollection(uid: string, name: string, docId: string): Promise<void> {
  if (name !== "clients") return;
  const supabase = createClient();
  const { error } = await supabase.from("clients").delete().eq("id", docId).eq("business_id", uid);
  if (error) throw new Error(error.message);
}

/**
 * The clients table uses server-generated uuids, so there's no client-side
 * "new empty id" the way Firestore's doc() offered. Callers that need a
 * placeholder id before the row exists get one prefixed "new-"; saveInSubcollection
 * treats any id with that prefix as an insert rather than an update.
 */
export function newSubcollectionId(): string {
  return `new-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
