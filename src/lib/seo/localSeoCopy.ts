import { makeT } from "@/lib/i18n/t";
import { localSeoMessages } from "@/lib/i18n/messages/localSeo";
import { copyVars, marketKey, type SeoPlace, type SeoLocale } from "./localSeo";

export const SITE_BASE = "https://www.turkanabla.com";

export function absoluteUrl(path: string): string {
  return `${SITE_BASE}${path}`;
}

/** The title, meta description, h1 and intro paragraph of one landing page. */
export function buildLocalSeoCopy(place: SeoPlace, count: number, locale: SeoLocale) {
  const t = makeT(localSeoMessages, locale);
  const vars = copyVars(place, locale);
  const market = marketKey(place.city);
  return {
    title: t(`localSeo.title.${market}`, vars),
    h1: t(`localSeo.h1.${market}`, vars),
    description: count > 0 ? t(`localSeo.desc.${market}`, { ...vars, count }) : t("localSeo.desc.empty", vars),
    intro: count > 0 ? t(`localSeo.intro.some.${market}`, { ...vars, count }) : t("localSeo.intro.empty", vars),
  };
}
