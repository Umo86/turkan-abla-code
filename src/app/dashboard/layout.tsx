import type { Metadata } from "next";
import { serverT } from "@/utils/serverT";
import { dashboardMessages } from "@/lib/i18n/messages/dashboard";

/** The business dashboard's tab title (the page is a client component, so its metadata lives here). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(dashboardMessages);
  return {
    title: t("meta.dashboardTitle"),
    robots: { index: false, follow: false },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
