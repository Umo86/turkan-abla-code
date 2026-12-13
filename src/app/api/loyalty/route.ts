import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { rowToLoyaltyAccount } from "@/lib/commerceRows";
import { requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    const user = await requireServerRole(request, ["customer", "business"]);
    const column = user.role === "business" ? "business_id" : "customer_id";
    const { data, error } = await getSupabaseAdmin().from("loyalty_accounts").select("*").eq(column, user.uid);
    if (error) throw new Error(error.message);
    return NextResponse.json({ loyaltyAccounts: (data ?? []).map((row) => rowToLoyaltyAccount(row as Record<string, unknown>)) });
  }
  catch (error) { return NextResponse.json({ error: publicErrorMessage(error, t("loyalty.loadFailed"), localeFromRequest(request)) }, { status: serverErrorStatus(error) }); }
}
