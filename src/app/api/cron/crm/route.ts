import { NextResponse } from "next/server";
import { isLocalDevEnvironment } from "@/lib/localEnvironment";
import { safeEqual } from "@/lib/serverAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { runAllAutomations, runDueCampaigns } from "@/lib/crm/crmServer";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * CRM sweep, every 15 minutes (vercel.json; the project is on Vercel Pro, which
 * allows sub-daily crons):
 *   1. scheduled campaigns that are due, plus 'sending' ones a crash or SMS
 *      quiet hours left with queued messages - so a scheduled campaign goes
 *      out within about 15 minutes of the time the owner picked;
 *   2. the automations (birthday, we-miss-you, review request), in the first
 *      run of each hour only (they are daily occasions; loading every
 *      client of every business four times an hour buys nothing). Running
 *      them more than once a day is safe: each occasion has a unique
 *      idempotency key in crm_messages, so a second run sends nothing, and
 *      hourly runs let SMS automations go out once quiet hours end.
 *
 * Auth: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`; fails closed.
 */
function isAuthorized(request: Request): boolean {
  if (isLocalDevEnvironment()) return true;
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return safeEqual(request.headers.get("authorization") || "", `Bearer ${secret}`);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = getSupabaseAdmin();
  const campaigns = await runDueCampaigns(admin).catch((error) => {
    console.error("[cron/crm] campaigns failed:", error);
    return [];
  });
  const runAutomations = new Date().getUTCMinutes() < 15 || new URL(request.url).searchParams.get("automations") === "1";
  const automations = runAutomations
    ? await runAllAutomations(admin).catch((error) => {
        console.error("[cron/crm] automations failed:", error);
        return [];
      })
    : [];
  return NextResponse.json({ ok: true, campaigns: campaigns.length, automations: automations.length });
}
