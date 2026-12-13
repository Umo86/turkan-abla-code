import type { Metadata } from "next";
import { serverT } from "@/utils/serverT";
import { businessAuthMessages } from "@/lib/i18n/messages/businessAuth";

/** The staff portal's tab title (the page is a client component, so its metadata lives here). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(businessAuthMessages);
  return {
    title: t("meta.staffTitle"),
    robots: { index: false, follow: false },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
