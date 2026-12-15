import "server-only";
import { cache } from "react";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { marketingMessages } from "@/lib/i18n/messages/marketing";
import { makeT } from "@/lib/i18n/t";
import { getServerLocale } from "@/utils/locale";
export function pageFields(page: string, locale: string) {
  if (
    !["terms", "privacy", "cookiePolicy", "about"].includes(page) ||
    !(locale === "tr" || locale === "en")
  )
    return null;
  return Object.fromEntries(
    Object.entries(marketingMessages[locale]).filter(([k]) =>
      k.startsWith(page + "."),
    ),
  ) as Record<string, string>;
}
export function validCopy(
  base: Record<string, string>,
  input: unknown,
): input is Record<string, string> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== Object.keys(base).length
  )
    return false;
  const tokens = (s: string) =>
    JSON.stringify((s.match(/\{[^{}]*\}/g) || []).sort());
  return Object.entries(base).every(([k, v]) => {
    const text = (input as Record<string, unknown>)[k];
    return (
      typeof text === "string" &&
      !!text.trim() &&
      text.length <= 12000 &&
      tokens(text) === tokens(v) &&
      !/<\/?[a-z][^>]*>/i.test(text)
    );
  });
}
export const publishedPage = cache(async (page: string) => {
  const locale = await getServerLocale();
  const base = pageFields(page, locale)!;
  let row;
  try {
    [row] = await getSupabaseAdmin().sql(
      "select content,published_at from public.site_revisions where page=$1 and locale=$2 order by version desc limit 1",
      [page, locale],
    );
  } catch {
    console.warn("Page revisions unavailable", page);
  }
  const fields = { ...marketingMessages[locale] };
  for (const [k, v] of Object.entries(base)) {
    const value = (row?.content as Record<string, string>)?.[k];
    if (validCopy({ [k]: v }, { [k]: value }))
      Object.assign(fields, { [k]: value });
  }
  return {
    t: makeT<typeof marketingMessages.en>(
      { ...marketingMessages, [locale]: fields },
      locale,
    ),
    date: row ? new Date(String(row.published_at)) : undefined,
  };
});
