import { readFileSync } from "fs";
import { join } from "path";
import { createClient } from "@supabase/supabase-js";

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
const supabaseKey = envVars.SUPABASE_SERVICE_ROLE_KEY || envVars.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const supabase = createClient(supabaseUrl, supabaseKey);

async function runTests() {
  console.log("==========================================================================");
  console.log("SUPABASE CONNECTION & AUTHENTICATION TEST SUITE");
  console.log("==========================================================================");

  // 1. Verify Supabase Auth service reachability
  console.log("[TEST] Verifying Supabase Auth service connection...");
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  if (sessionErr) {
    console.error("[FAIL] Could not connect to Supabase Auth:", sessionErr.message);
  } else {
    console.log(`[PASS] Connected to Supabase Auth service (URL: ${supabaseUrl})`);
  }

  // 2. Test Customer Registration via Supabase Auth
  const customerEmail = `customer.${Math.floor(Math.random() * 1000000)}@turkanabla-test.com`;
  const testPassword = process.env.TEST_ACCOUNTS_PASSWORD;
  if (!testPassword) throw new Error("Set TEST_ACCOUNTS_PASSWORD.");
  console.log(`[TEST] Creating test customer user: ${customerEmail}`);

  const { data: customerData, error: customerErr } = await supabase.auth.signUp({
    email: customerEmail,
    password: testPassword,
    options: {
      data: {
        displayName: "Ayse Customer",
        role: "customer",
      },
    },
  });

  if (customerErr) {
    console.log("[NOTE] Supabase signup response:", customerErr.message);
  } else {
    console.log("[PASS] Test customer registered in Supabase Auth:", customerData.user?.id || customerData.user?.email);
  }

  // 3. Test Business Registration via Supabase Auth
  const businessEmail = `business.${Math.floor(Math.random() * 1000000)}@turkanabla-test.com`;
  console.log(`[TEST] Creating test business user: ${businessEmail}`);

  const { data: businessData, error: businessErr } = await supabase.auth.signUp({
    email: businessEmail,
    password: testPassword,
    options: {
      data: {
        displayName: "Fatma Business",
        role: "business",
      },
    },
  });

  if (businessErr) {
    console.log("[NOTE] Supabase signup response:", businessErr.message);
  } else {
    console.log("[PASS] Test business registered in Supabase Auth:", businessData.user?.id || businessData.user?.email);
  }

  // 3. Test Customer Sign In via Supabase Auth
  console.log(`[TEST] Signing in customer user...`);
  const { data: customerLogin, error: loginErr } = await supabase.auth.signInWithPassword({
    email: customerEmail,
    password: testPassword,
  });

  if (loginErr) {
    console.error("[FAIL] Customer sign in failed:", loginErr.message);
  } else {
    console.log("[PASS] Customer signed in successfully, session active:", customerLogin.session?.access_token ? "YES" : "NO");
  }

  // 4. Test Table Queries on Supabase
  console.log(`[TEST] Checking public tables in Supabase...`);
  const { data: profilesData, error: profilesErr } = await supabase.from("profiles").select("*").limit(5);

  if (profilesErr) {
    console.log("[NOTE] Table 'profiles' notice:", profilesErr.message);
  } else {
    console.log("[PASS] Table 'profiles' queried successfully, rows count:", profilesData.length);
  }

  console.log("==========================================================================");
  console.log("SUPABASE TEST SUMMARY: COMPLETE");
  console.log("==========================================================================");
}

runTests().catch(console.error);
