import { getServerLocale } from "./locale";
import type { Dict, Messages, TFunction } from "@/lib/i18n/t";
import { makeT } from "@/lib/i18n/t";

/**
 * The server-component counterpart of useT().
 *
 *   export default async function Page() {
 *     const t = await serverT(marketingMessages);
 *     return <h1>{t("about.title")}</h1>;
 *   }
 *
 * Client components must NOT use this - they take the locale from
 * LocaleContext, which is seeded from the same server value.
 */
export async function serverT<D extends Dict>(messages: Messages<D>): Promise<TFunction<D>> {
  return makeT(messages, await getServerLocale());
}
