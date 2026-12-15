import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminApi";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { isUuid } from "@/lib/commerceRows";

// Fixed table and column lists keep payment credentials, gift codes and invitation tokens out of the response.
const sections = {
  services: [
    "services",
    "id,name,price_minor,currency,duration_minutes,active",
    "name",
  ],
  clients: ["clients", "id,name,status,visit_count,last_visit", "name"],
  products: [
    "products",
    "id,name,sku,stock,stock_reserved,price_minor,currency,active,kind",
    "name",
  ],
  orders: [
    "orders",
    "id,order_status,payment_status,quote,created_at",
    "created_at",
  ],
  reviews: ["reviews", "id,rating,comment,created_at", "created_at"],
  vouchers: [
    "vouchers",
    "id,offer_title,customer_name,status,sessions_remaining,purchased_at",
    "purchased_at",
  ],
  invitations: [
    "staff_invites",
    "id,email,role,status,expires_at",
    "expires_at",
  ],
  loyalty: [
    "loyalty_accounts",
    "id,points,reserved_points,status,customer_id",
    "points",
  ],
} as const;
export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);
    const params = new URL(request.url).searchParams;
    const id = params.get("businessId") || "";
    const section = params.get("section") || "overview";
    if (!isUuid(id))
      return NextResponse.json({ error: "Invalid business" }, { status: 400 });
    const db = getSupabaseAdmin();
    const headers = { "Cache-Control": "private, no-store" };
    if (section === "overview") {
      const [counts] = await db.sql(
        `select
      (select count(*)::int from public.bookings where business_id=$1::uuid and status in ('booked','confirmed') and start_ms >= $2::bigint) as upcoming,
      (select count(*)::int from public.clients where business_id=$1::uuid) as clients,
      (select count(*)::int from public.orders where business_id=$1::uuid) as orders,
      (select count(*)::int from public.gift_cards where business_id=$1::uuid and status='active' and (expires_at is null or expires_at>$2::bigint)) as cards,
      (select count(*)::int from public.promotions where business_id=$1::uuid and status='active' and (expires_at is null or expires_at>$2::bigint) and (maximum_uses is null or used_count+reserved_count<maximum_uses)) as discounts,
      (select count(*)::int from public.products where business_id=$1::uuid and active and kind='physical' and stock<=stock_reserved) as soldout`,
        [id, Date.now()],
      );
      const balances = await db.sql(
        `select currency, sum(balance_minor)::bigint as balance from public.gift_cards where business_id=$1::uuid and status='active' and (expires_at is null or expires_at>$2::bigint) group by currency`,
        [id, Date.now()],
      );
      return NextResponse.json({ counts, balances }, { headers });
    }
    if (!Object.hasOwn(sections, section))
      return NextResponse.json({ error: "Unknown section" }, { status: 400 });
    const [table, columns, sort] = sections[section as keyof typeof sections];
    const page = Number(params.get("page") || 0);
    if (!Number.isSafeInteger(page) || page < 0 || page > 100000)
      return NextResponse.json({ error: "Invalid page" }, { status: 400 });
    const rows = await db.sql(
      `select ${columns} from public.${table} where business_id=$1::uuid order by ${sort} ${sort === "name" ? "asc" : "desc"} nulls last,id limit 51 offset $2::int`,
      [id, page * 50],
    );
    const list = rows.slice(0, 50).map((row) => {
      if (section !== "orders") return row;
      const { quote, ...safe } = row;
      const q = quote as Record<string, unknown> | null;
      return { ...safe, total: q?.totalMinor, currency: q?.currency };
    });
    return NextResponse.json(
      { rows: list, more: rows.length > 50 },
      { headers },
    );
  } catch (error) {
    return NextResponse.json(
      { error: "Unable to load business records" },
      { status: serverErrorStatus(error) },
    );
  }
}
