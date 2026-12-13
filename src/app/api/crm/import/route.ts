import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit } from "@/lib/serverAuth";
import { CrmError, crmErrorResponse, crmT, requireCrmOwner } from "@/lib/crm/crmApi";
import { loadCrmBusiness, loadSuppressions } from "@/lib/crm/crmServer";
import { normalizeEmail, normalizePhone } from "@/lib/crm/core";
import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, importSummary, validateImport, type ImportRowInput } from "@/lib/crm/importCsv";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Client import. The browser parses the CSV and shows a preview; this route
 * validates EVERYTHING again (it never trusts the preview), de-duplicates
 * against existing clients by email and phone, creates new clients, fills
 * only EMPTY fields on existing ones (never overwrites the owner's edits) and
 * records consent:
 *   - only for rows whose consent column says yes, AND
 *   - only when the owner ticked "I confirm these clients agreed to receive
 *     marketing" (confirmConsent), AND
 *   - never for an address the client already opted out of.
 * Rows without a consent flag import as NOT marketable.
 */
export async function POST(request: Request) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    await enforceDurableRateLimit(`crm-import:${user.uid}`, 10, 60 * 60 * 1000);
    const length = Number(request.headers.get("content-length") || 0);
    if (length > IMPORT_MAX_BYTES * 2) throw new CrmError("err.importTooLarge", 413, { rows: IMPORT_MAX_ROWS });
    const body = (await request.json().catch(() => ({}))) as { rows?: unknown; confirmConsent?: unknown; dryRun?: unknown };
    if (!Array.isArray(body.rows) || body.rows.length === 0) throw new CrmError("err.importEmpty", 400);
    if (body.rows.length > IMPORT_MAX_ROWS) throw new CrmError("err.importTooLarge", 413, { rows: IMPORT_MAX_ROWS });
    const rows: ImportRowInput[] = body.rows.map((r) => {
      const raw = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
      const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string).slice(0, 1000) : typeof raw[k] === "boolean" ? String(raw[k]) : "");
      return { name: s("name"), email: s("email"), phone: s("phone"), birthday: s("birthday"), tags: s("tags"), emailConsent: s("emailConsent"), smsConsent: s("smsConsent"), notes: s("notes") };
    });
    const confirmConsent = body.confirmConsent === true;

    const admin = getSupabaseAdmin();
    const business = await loadCrmBusiness(user.uid, admin);
    const { data: existingRows, error } = await admin
      .from("clients")
      .select("id, name, email, phone, data")
      .eq("business_id", user.uid)
      .order("created_at", { ascending: true })
      .limit(20000);
    if (error) throw new Error(error.message);
    const existing = (existingRows ?? []) as Record<string, unknown>[];
    const validated = validateImport(
      rows,
      existing.map((c) => ({ id: String(c.id), email: String(c.email || ""), phone: String(c.phone || "") })),
      { confirmConsent, defaultCountry: business.country }
    );
    const summary = importSummary(validated);
    if (body.dryRun === true) return NextResponse.json({ summary, rows: validated.slice(0, 50) });

    const ok = validated.filter((v) => v.errors.length === 0);
    const today = new Date().toISOString().slice(0, 10);

    // 1. New clients, in batches, ids returned in order.
    const toCreate = ok.filter((v) => !v.existingId);
    // RETURNING order is not guaranteed, so new ids are matched back by the
    // (unique within the file) email or phone they were created with.
    const createdByKey = new Map<string, string>();
    const keyOf = (email: string, phone: string) => (email ? `e:${email}` : `p:${phone}`);
    for (let i = 0; i < toCreate.length; i += 500) {
      const chunk = toCreate.slice(i, i + 500);
      // Postgres refuses WITH ORDINALITY on jsonb_to_recordset with a column
      // definition list (the import 500ed on every run), so the array is
      // walked with jsonb_array_elements, which takes ordinality directly.
      const inserted = await admin.sql(
        `insert into public.clients (business_id, name, email, phone, status, data)
         select $1::uuid, r.elem->>'name', coalesce(r.elem->>'email', ''), coalesce(r.elem->>'phone', ''), 'Active',
                coalesce(r.elem->'data', '{}'::jsonb)
           from jsonb_array_elements($2::jsonb) with ordinality as r(elem, ord)
          order by r.ord
         returning id, coalesce(email, '') as email, coalesce(phone, '') as phone`,
        [
          user.uid,
          JSON.stringify(
            chunk.map((v) => ({
              name: v.row.name,
              email: v.row.email,
              phone: v.row.phone,
              data: { source: "Import", createdAt: today, tags: v.row.tags, ...(v.row.birthday ? { birthday: v.row.birthday } : {}), ...(v.row.notes ? { notes: v.row.notes } : {}) },
            }))
          ),
        ]
      );
      for (const r of inserted) createdByKey.set(keyOf(String(r.email), String(r.phone)), String(r.id));
    }

    // 2. Existing clients: fill only what is empty; tags are unioned.
    const byId = new Map(existing.map((c) => [String(c.id), c]));
    for (const v of ok.filter((x) => x.existingId)) {
      const current = byId.get(v.existingId as string);
      if (!current) continue;
      const data = (current.data && typeof current.data === "object" ? current.data : {}) as Record<string, unknown>;
      const tags = Array.isArray(data.tags) ? (data.tags as unknown[]).map(String) : [];
      const mergedTags = [...new Set([...tags, ...v.row.tags])];
      const patch: Record<string, unknown> = {};
      if (!current.name && v.row.name) patch.name = v.row.name;
      if (!current.email && v.row.email) patch.email = v.row.email;
      if (!current.phone && v.row.phone) patch.phone = v.row.phone;
      const nextData = { ...data, ...(mergedTags.length !== tags.length ? { tags: mergedTags } : {}), ...(!data.birthday && v.row.birthday ? { birthday: v.row.birthday } : {}) };
      if (JSON.stringify(nextData) !== JSON.stringify(data)) patch.data = nextData;
      if (Object.keys(patch).length) await admin.from("clients").update(patch).eq("id", v.existingId as string).eq("business_id", user.uid);
    }

    // 3. Consent, only where the row AND the owner's confirmation say so.
    const suppressions = await loadSuppressions(user.uid, admin);
    const consentRows: { client_id: string; channel: string; address: string }[] = [];
    let blockedByOptOut = 0;
    let addressMismatch = 0;
    for (const v of ok) {
      const clientId = v.existingId ?? createdByKey.get(keyOf(v.row.email, v.row.phone));
      if (!clientId) continue;
      // Consent is for an ADDRESS. A row merged into an existing client (matched
      // on the other channel) whose stored email/phone differs from the file's
      // keeps the stored one (we never overwrite) - so the file's "yes" says
      // nothing about the address we would actually message. Skip it.
      const current = v.existingId ? byId.get(v.existingId) : undefined;
      if (current) {
        const storedEmail = normalizeEmail(current.email);
        const storedPhone = normalizePhone(current.phone, business.country);
        if (v.row.emailConsent && storedEmail && storedEmail !== v.row.email) {
          addressMismatch += 1;
          v.row.emailConsent = false;
        }
        if (v.row.smsConsent && storedPhone && storedPhone !== v.row.phone) {
          addressMismatch += 1;
          v.row.smsConsent = false;
        }
      }
      if (v.row.emailConsent) {
        if (suppressions.has(`email:${v.row.email}`)) blockedByOptOut += 1;
        else consentRows.push({ client_id: clientId, channel: "email", address: v.row.email });
      }
      if (v.row.smsConsent) {
        if (suppressions.has(`sms:${v.row.phone}`)) blockedByOptOut += 1;
        else consentRows.push({ client_id: clientId, channel: "sms", address: v.row.phone });
      }
    }
    for (let i = 0; i < consentRows.length; i += 1000) {
      const chunk = JSON.stringify(consentRows.slice(i, i + 1000));
      await admin.sql(
        `insert into public.crm_consents (client_id, channel, business_id, status, source, granted_at, withdrawn_at, updated_at)
         select r.client_id, r.channel, $1::uuid, 'granted', 'import', now(), null, now()
           from jsonb_to_recordset($2::jsonb) as r(client_id uuid, channel text, address text)
         on conflict (client_id, channel) do update set status = 'granted', source = 'import', granted_at = now(), withdrawn_at = null, updated_at = now()`,
        [user.uid, chunk]
      );
      await admin.sql(
        `insert into public.crm_consent_events (business_id, client_id, channel, action, source, address, actor, detail)
         select $1::uuid, r.client_id, r.channel, 'granted', 'import', r.address, $3, jsonb_build_object('ownerConfirmed', true)
           from jsonb_to_recordset($2::jsonb) as r(client_id uuid, channel text, address text)`,
        [user.uid, chunk, `owner:${user.uid}`]
      );
    }

    return NextResponse.json({ ok: true, summary: { ...summary, consentsRecorded: consentRows.length, blockedByOptOut, addressMismatch } });
  } catch (error) {
    return crmErrorResponse(error, t, "err.importFailed");
  }
}
