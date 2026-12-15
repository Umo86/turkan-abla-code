import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { pageFields, validCopy } from "@/lib/siteContent";
const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);
    const p = new URL(request.url).searchParams,
      page = p.get("page") || "",
      locale = p.get("locale") || "",
      base = pageFields(page, locale);
    if (!base) return reply({ error: "Invalid page" }, 400);
    const rows = await getSupabaseAdmin().sql(
      "select version,content,published_at from public.site_revisions where page=$1 and locale=$2 order by version desc limit 10",
      [page, locale],
    );
    const history = rows.map((r) => ({
      version: r.version,
      date: r.published_at,
      fields: Object.fromEntries(
        Object.entries(base).map(([k, v]) => [
          k,
          (r.content as Record<string, string>)[k] ?? v,
        ]),
      ),
    }));
    return reply({ history: [...history, { version: 0, fields: base }] });
  } catch (e) {
    return reply({ error: "Page unavailable" }, serverErrorStatus(e));
  }
}
export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);
    const { page, locale, version, fields, confirm } = await request.json(),
      base = pageFields(page, locale);
    if (
      !base ||
      confirm !== true ||
      !Number.isSafeInteger(version) ||
      version < 0 ||
      !validCopy(base, fields) ||
      JSON.stringify(fields).length > 200000
    )
      return reply({ error: "Check all fields and placeholders" }, 400);
    const [saved] = await getSupabaseAdmin().sql(
      `insert into public.site_revisions(page,locale,version,content,editor)
select $1,$2,$3::int+1,$4::jsonb,$5::uuid where $3::int=(select coalesce(max(version),0) from public.site_revisions where page=$1 and locale=$2)
on conflict do nothing returning version`,
      [page, locale, version, JSON.stringify(fields), admin.uid],
    );
    if (!saved) return reply({ error: "Page changed" }, 409);
    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "content.publish",
      targetPath: page + "/" + locale,
      diff: { version: saved.version },
    });
    return reply({ version: saved.version });
  } catch (e) {
    return reply({ error: "Publishing failed" }, serverErrorStatus(e));
  }
}
