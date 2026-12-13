import type { Metadata } from "next";
import { serverT } from "@/utils/serverT";
import { businessAuthMessages } from "@/lib/i18n/messages/businessAuth";

/** Route-specific tab title (the page itself is a client component, so its metadata lives here). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(businessAuthMessages);
  return {
    title: t("meta.loginTitle"),
    description: t("meta.loginDescription"),
    alternates: { canonical: "/business/login" },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
