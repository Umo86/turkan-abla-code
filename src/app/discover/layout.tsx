import type { Metadata } from "next";
import { serverT } from "@/utils/serverT";
import { homeMessages } from "@/lib/i18n/messages/home";

// /discover is a client component, so its metadata lives in this layout.
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(homeMessages);
  return {
    title: `${t("discover.hero.title")} | Turkan Abla`,
    description: t("discover.hero.subtitle"),
    alternates: { canonical: "/discover" },
  };
}

export default function DiscoverLayout({ children }: { children: React.ReactNode }) {
  return children;
}
