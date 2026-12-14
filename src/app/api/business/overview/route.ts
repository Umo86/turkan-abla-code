import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { publicErrorMessage } from "@/lib/publicError";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { resolveBusinessPlan } from "@/lib/subscriptionsServer";
import { canUseStore } from "@/lib/plans";
import { buildOverviewSummary, overviewBounds, periodWindows } from "@/lib/overviewMoney";
import { OVERVIEW_SQL, overviewSqlParams, parseOverviewRow } from "@/lib/overviewSql";

export const dynamic = "force-dynamic";

/**
 * The business Overview's money: today, this week (Mon-Sun), this month -
 * earned so far and still booked - plus the last six months and, when there
 * is enough data, this month against last month. One SQL statement
 * (src/lib/overviewSql.ts), scoped to the signed-in OWNER's business (the
 * business id is the owner's user id, as on every business route). Team
 * members are refused: they have their own dashboard and never see takings.
 * Rules: src/lib/overviewMoney.ts.
 */
export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(request, ["business"]);
    const now = Date.now();
    const bounds = overviewBounds(now);
    const admin = getSupabaseAdmin();
    const [plan, rows] = await Promise.all([
      resolveBusinessPlan(user.uid),
      admin.sql(OVERVIEW_SQL, overviewSqlParams(user.uid, bounds, periodWindows(bounds))),
    ]);
    // Shop orders count only on a plan that has the shop.
    const summary = buildOverviewSummary(parseOverviewRow(rows), bounds, canUseStore(plan), now);
    const waiting = await admin.sql(
      `select date_str as day, count(*)::int as total from public.waitlist
       where business_id = $1::uuid and status = 'waiting' and date_str >= $2
       group by date_str order by date_str limit 30`, [user.uid, summary.today]
    ).catch(() => undefined);
    return NextResponse.json({ ...summary, waiting }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: publicErrorMessage(error, t("common.unexpected"), locale) }, { status: serverErrorStatus(error) });
  }
}
