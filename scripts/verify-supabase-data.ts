import { readFileSync } from "fs";
import { join } from "path";
import { createClient } from "@supabase/supabase-js";

// Read .env.local directly
const envPath = join(process.cwd(), ".env.local");
const envContent = readFileSync(envPath, "utf8");
const envVars = Object.fromEntries(
  envContent
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => {
      const idx = line.indexOf("=");
      return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
    })
);

const supabaseUrl = envVars.NEXT_PUBLIC_SUPABASE_URL;
if (!supabaseUrl) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL to a test project.");
const supabaseServiceKey = envVars.SUPABASE_SERVICE_ROLE_KEY || envVars.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function verifyAllTables() {
  console.log("==========================================================================");
  console.log("SUPABASE DATABASE PERSISTENCE INSPECTION & VERIFICATION");
  console.log("==========================================================================");

  const tables = [
    "profiles",
    "businesses",
    "services",
    "products",
    "bookings",
    "orders",
    "gift_cards",
    "loyalty_accounts",
    "promotions",
    "vouchers",
    "reviews",
    "special_offers",
    "waitlist",
    "staff_invites",
    "rate_limits"
  ];

  let totalTablesFound = 0;

  for (const tableName of tables) {
    const { data, error, count } = await supabase
      .from(tableName)
      .select("*", { count: "exact" })
      .limit(5);

    if (error) {
      console.log(`[NOTICE] Table '${tableName}': ${error.message}`);
    } else {
      totalTablesFound++;
      console.log(`[PASS] Table '${tableName}' exists and is accessible. Rows count: ${data ? data.length : 0}`);
    }
  }

  console.log("==========================================================================");
  console.log(`SUMMARY: ${totalTablesFound}/${tables.length} Supabase tables verified.`);
  console.log("==========================================================================");
}

verifyAllTables().catch(console.error);
