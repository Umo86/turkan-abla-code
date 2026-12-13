"use client";

/**
 * App Check was a Firebase-only anti-abuse signal. With Firebase removed this is
 * a no-op that returns no extra headers, kept so the many client call sites that
 * spread `...(await getAppCheckHeader())` into their fetch headers compile and
 * run unchanged. The server-side counterpart (requireAppCheck) is also a no-op.
 */
export async function getAppCheckHeader(): Promise<Record<string, string>> {
  return {};
}
