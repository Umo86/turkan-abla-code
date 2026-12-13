/**
 * Resolves the Supabase project URL and browser-safe key from environment variables.
 *
 * Different setup paths name these differently: manually-added Vercel env vars in this
 * project use NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, while the official Vercel <-> Supabase
 * integration (and Supabase's own older docs) auto-injects NEXT_PUBLIC_SUPABASE_ANON_KEY
 * instead. Both refer to the same kind of value (the public, browser-safe API key - never
 * the secret/service-role key), so we accept either name rather than requiring an exact
 * match that's easy to get wrong across different setup flows.
 */
export function getSupabasePublicEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";
  return { url, key };
}

/**
 * Neon replacements for the values above (trial migration). Both are public
 * by design - the auth URL and Data API URL are endpoints, not secrets.
 */
export function getNeonPublicEnv(): { authUrl: string; dataApiUrl: string } {
  return {
    authUrl: process.env.NEXT_PUBLIC_NEON_AUTH_URL || "",
    dataApiUrl: process.env.NEXT_PUBLIC_NEON_DATA_API_URL || "",
  };
}
