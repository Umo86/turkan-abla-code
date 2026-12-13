import { createClient as createNeonClient, SupabaseAuthAdapter } from "@neondatabase/neon-js";
import { getNeonPublicEnv } from "./env";

/**
 * Browser database + auth client (Neon).
 *
 * Neon's SupabaseAuthAdapter exposes the supabase-js auth API (signUp,
 * signInWithPassword, getSession, onAuthStateChange, verifyOtp, ...) on top of
 * Neon Auth, and `.from()` / `.rpc()` go to the Neon Data API (PostgREST), so
 * existing browser code keeps working. `allowAnonymous` lets signed-out
 * visitors read the tables that grant SELECT to the anonymous role.
 *
 * One instance per page: the adapter owns the session cache and the
 * cross-tab broadcast channel, so creating a client per call would multiply
 * both.
 */
let browserClient: ReturnType<typeof build> | null = null;

function build() {
  const { authUrl, dataApiUrl } = getNeonPublicEnv();
  return createNeonClient({
    auth: { adapter: SupabaseAuthAdapter(), url: authUrl, allowAnonymous: true },
    dataApi: { url: dataApiUrl },
  });
}

export const createClient = () => {
  if (!browserClient) browserClient = build();
  return browserClient;
};

/** The signed-in user object the auth adapter returns (Supabase-compatible shape). */
export type User = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createClient>["auth"]["getUser"]>>["data"]["user"]
>;
