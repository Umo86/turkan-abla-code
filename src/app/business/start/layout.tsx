import type { Metadata } from "next";
import { serverT } from "@/utils/serverT";
import { businessOnboardingMessages } from "@/lib/i18n/messages/businessOnboarding";

/** The page is a client component, so its tab title lives here. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT(businessOnboardingMessages);
  return {
    title: t("wiz.metaTitle"),
    description: t("wiz.metaDescription"),
    alternates: { canonical: "/business/start" },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
